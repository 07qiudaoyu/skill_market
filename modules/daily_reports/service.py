import os
import re
import tempfile
from datetime import datetime

from fastapi import HTTPException
from minio.commonconfig import CopySource
from minio.error import S3Error
from urllib3.exceptions import HTTPError as Urllib3HTTPError

import db.minio_content
from .repository import DailyReportRepository


def _markdown_excerpt(content: str, title: str = "", limit: int = 120) -> str:
    text = content.replace("\r\n", "\n").replace("\r", "\n")
    if text.startswith("---\n"):
        end = text.find("\n---", 4)
        if end != -1:
            text = text[end + 4:]
    raw_lines = text.split("\n")
    if title:
        for idx, line in enumerate(raw_lines):
            stripped = line.strip()
            if not stripped:
                continue
            heading = re.match(r"^#{1,6}\s+(.*)$", stripped)
            if heading and heading.group(1).strip() == title.strip():
                raw_lines.pop(idx)
            break
    text = re.sub(r"```.*?```", " ", "\n".join(raw_lines), flags=re.S)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)
    lines = []
    for line in text.split("\n"):
        line = line.strip()
        if not line or re.fullmatch(r"[-*_]{3,}", line):
            continue
        if "-" in line and re.fullmatch(r"\|?[\s:\-|]+\|?", line):
            continue
        line = re.sub(r"^#{1,6}\s*", "", line)
        line = re.sub(r"^>\s*", "", line)
        line = re.sub(r"^([-*+]|\d+\.)\s+", "", line)
        line = re.sub(r"\[[ xX]\]\s*", "", line)
        lines.append(line.replace("|", " "))
    plain = re.sub(r"\*\*|__|\*|_|~~", "", " ".join(lines))
    plain = re.sub(r"\s+", " ", plain).strip()
    if len(plain) > limit:
        plain = plain[:limit].rstrip() + "…"
    return plain


class DailyReportService:
    def __init__(self, repository: DailyReportRepository):
        self.repository = repository

    def _require_developer(self, payload: dict):
        if not payload or payload.get("developer") != 1:
            raise HTTPException(status_code=403, detail="权限不足，只有开发者可以操作")

    def _upload_markdown(self, object_key: str, content: str):
        path = None
        try:
            fd, path = tempfile.mkstemp(prefix="daily_report_", suffix=".md")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(content)
            try:
                with open(path, "rb") as f:
                    db.minio_content.client.put_object(
                        db.minio_content.BUCKET_DAILY,
                        object_key,
                        f,
                        length=os.path.getsize(path),
                        content_type="text/markdown; charset=utf-8",
                    )
            except (S3Error, Urllib3HTTPError) as e:
                raise HTTPException(status_code=503, detail=f"对象存储服务不可用，写入失败：{e}")
        finally:
            if path and os.path.exists(path):
                os.remove(path)

    def _download_markdown(self, object_key: str) -> str:
        try:
            response = db.minio_content.client.get_object(
                db.minio_content.BUCKET_DAILY, object_key
            )
        except S3Error as e:
            if e.code == "NoSuchKey":
                raise HTTPException(status_code=404, detail="日报文件不存在")
            raise HTTPException(status_code=503, detail=f"对象存储服务不可用：{e}")
        except Urllib3HTTPError as e:
            raise HTTPException(status_code=503, detail=f"对象存储服务不可用：{e}")
        try:
            return response.read().decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(status_code=500, detail="日报文件不是 UTF-8 编码")
        finally:
            response.close()
            response.release_conn()

    def _backup_markdown_quietly(self, object_key: str):
        backup_key = f"backups/{object_key}.{datetime.now().strftime('%Y%m%d%H%M%S')}"
        try:
            db.minio_content.client.copy_object(
                db.minio_content.BUCKET_DAILY,
                backup_key,
                CopySource(db.minio_content.BUCKET_DAILY, object_key),
            )
        except Exception as e:
            print(f"备份日报对象失败，{object_key}: {e}")

    def _delete_report_quietly(self, report_id: int):
        try:
            self.repository.delete_report(report_id)
        except Exception as e:
            print(f"清理日报记录失败，{report_id}: {e}")

    def list_reports(self):
        reports = self.repository.list_reports()
        first_likers = self.repository.get_first_likers([r["id"] for r in reports])
        items = []
        for r in reports:
            items.append({
                "id": r["id"],
                "report_date": r["report_date"],
                "title": r["title"],
                "like_count": r["like_count"],
                "top_likers": first_likers.get(r["id"], []),
            })
        return {"message": "日报列表查询成功", "items": items}

    def latest_preview(self):
        report = self.repository.get_latest_report()
        if not report:
            return {"message": "暂无日报", "item": None}
        content = self._download_markdown(report["object_key"])
        return {
            "message": "最新日报预览查询成功",
            "item": {
                "id": report["id"],
                "report_date": report["report_date"],
                "title": report["title"],
                "excerpt": _markdown_excerpt(content, title=report["title"]),
            },
        }

    def get_detail(self, report_id: int, payload: dict):
        report = self.repository.get_report(report_id)
        if not report:
            raise HTTPException(status_code=404, detail="日报不存在")
        content = self._download_markdown(report["object_key"])
        return {
            "message": "日报详情查询成功",
            "id": report["id"],
            "report_date": report["report_date"],
            "title": report["title"],
            "content": content,
            "like_count": self.repository.get_like_count(report_id),
            "likers": self.repository.get_likers(report_id),
            "liked": self.repository.user_liked(report_id, payload["id"]),
        }

    def create_report(self, report_date, title: str, content: str, payload: dict):
        self._require_developer(payload)
        if self.repository.report_exists_by_date(report_date):
            raise HTTPException(status_code=409, detail="该日期的日报已存在")
        object_key = f"{report_date.isoformat()}.md"
        report_id = self.repository.insert_report(report_date, title, object_key)
        try:
            self._upload_markdown(object_key, content)
        except Exception:
            self._delete_report_quietly(report_id)
            raise
        return {
            "message": "日报创建成功",
            "id": report_id,
            "report_date": report_date,
            "title": title,
        }

    def update_content(self, report_id: int, content: str, payload: dict):
        self._require_developer(payload)
        report = self.repository.get_report(report_id)
        if not report:
            raise HTTPException(status_code=404, detail="日报不存在")
        self._backup_markdown_quietly(report["object_key"])
        self._upload_markdown(report["object_key"], content)
        return {"message": "日报内容修改成功"}

    def toggle_like(self, report_id: int, payload: dict):
        report = self.repository.get_report(report_id)
        if not report:
            raise HTTPException(status_code=404, detail="日报不存在")
        liked, like_count = self.repository.toggle_like(report_id, payload["id"])
        return {
            "message": "点赞成功" if liked else "已取消点赞",
            "liked": liked,
            "like_count": like_count,
        }
