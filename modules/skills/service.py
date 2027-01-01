import io
import logging
import re
import shutil
from os.path import basename
from pathlib import Path
from tempfile import TemporaryDirectory

import pymysql
from fastapi import HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from minio.error import S3Error
from starlette.concurrency import run_in_threadpool
from urllib3.exceptions import HTTPError as Urllib3HTTPError

from db import minio_content
from .archive import MAX_ZIP_BYTES, SkillPackage, github_package, open_package, parse_package
from .repository import SkillsRepository
from .search import parse_query

logger = logging.getLogger(__name__)
BUCKET = minio_content.BUCKET or "skill-market"
REVIEW_ROOT = Path("look")
MAX_PREVIEW_BYTES = 1024 * 1024


def _get_object(key: str):
    try:
        return minio_content.client.get_object(BUCKET, key)
    except (S3Error, Urllib3HTTPError) as exc:
        if getattr(exc, "code", None) in {"NoSuchKey", "NoSuchObject"}:
            raise HTTPException(404, "未找到对应的 ZIP 文件") from exc
        raise HTTPException(503, "对象存储读取失败") from exc


def _read_package(key: str) -> bytes:
    response = _get_object(key)
    try:
        return response.read(MAX_ZIP_BYTES + 1)
    except Urllib3HTTPError as exc:
        raise HTTPException(503, "读取技能包失败") from exc
    finally:
        response.close()
        response.release_conn()


def _review_dir(folder: str) -> Path:
    if not re.fullmatch(r"[1-9][0-9]*AS[1-9][0-9]*", folder):
        raise HTTPException(400, "审核目录编号无效")
    directory = REVIEW_ROOT / folder
    if directory.is_symlink():
        raise HTTPException(403, "审核目录无效")
    return directory


def _preview(content: bytes) -> str:
    if len(content) > MAX_PREVIEW_BYTES:
        raise HTTPException(413, "在线预览仅支持 1 MiB 以内的文本文件")
    if b"\x00" not in content:
        try:
            return content.decode("utf-8")
        except UnicodeDecodeError:
            pass
    raise HTTPException(415, "仅支持预览 UTF-8 文本文件")


class SkillsService:
    def __init__(self, repository: SkillsRepository):
        self.repository = repository

    def search_skills(self, q=None, sort="relevance", page=1, size=10):
        query = parse_query(q)
        if query is not None and not query.core:
            items, total = [], 0
        else:
            items, total = self.repository.search(query, sort, page, size)
        return {"message": "搜索成功", "total": total, "items": items, "page": page, "size": size}

    def detail(self, public_id):
        skill = self.repository.detail(public_id)
        if not skill:
            raise HTTPException(404, "该技能不存在或尚未发布")
        return skill

    def find_skill_versions(self, public_id):
        versions = self.repository.versions(public_id)
        if not versions:
            raise HTTPException(404, "该技能不存在或未发布版本")
        return {"message": "该技能所有版本及发表用户", "versions": versions}

    def _save_package(self, package: SkillPackage, owner_id: int):
        try:
            with self.repository.transaction():
                result = self.repository.create_version(package, owner_id)
                minio_content.client.put_object(
                    BUCKET, result["storage_key"], io.BytesIO(package.content), len(package.content)
                )
            return {"message": "文件上传成功", **result}
        except pymysql.err.IntegrityError as exc:
            raise HTTPException(409, "技能名或版本冲突，发布新版本请更新 SKILL.md 的 version") from exc
        except pymysql.MySQLError as exc:
            raise HTTPException(500, "技能登记失败") from exc
        except (S3Error, Urllib3HTTPError) as exc:
            raise HTTPException(503, "对象存储写入失败") from exc

    async def SE_Upload_Zip(self, upload_zip: UploadFile, payload: dict):
        content = await upload_zip.read(MAX_ZIP_BYTES + 1)
        package = await run_in_threadpool(parse_package, content)
        return await run_in_threadpool(self._save_package, package, payload["id"])

    async def SE_GitHub_post(self, url1: str, payload: dict):
        package, remaining = await run_in_threadpool(github_package, url1)
        await run_in_threadpool(self._save_package, package, payload["id"])
        return {"message": "ok", "limit": remaining}

    def published_files(self, public_id: str, path: str | None = None):
        version = self.repository.published_package(public_id)
        if not version:
            raise HTTPException(404, "未找到已发布的技能包")
        with open_package(_read_package(version["storage_key"])) as (archive, files):
            if path is None:
                return {"version": version["version"], "files": [
                    {"path": name, "size_bytes": info.file_size} for name, info in sorted(files.items())
                ]}
            if path not in files:
                raise HTTPException(404, "文件不存在")
            with archive.open(files[path]) as stream:
                content = _preview(stream.read(MAX_PREVIEW_BYTES + 1))
            return {"version": version["version"], "path": path, "content": content}

    def download_by_slug(self, slug, version, user_id):
        version_id = self.repository.version_id(slug, version)
        if not version_id:
            raise HTTPException(404, "未找到对应的技能版本")
        return self.download(version_id, user_id)

    def download(self, version_id, user_id):
        info = self.repository.download_info(version_id)
        if not info:
            raise HTTPException(404, "未找到版本信息")
        key = info["storage_key"]
        response = _get_object(key)

        def stream():
            try:
                while chunk := response.read(8192):
                    yield chunk
                # 仅在文件流正常读完后记账。记账失败不能破坏已发送的响应。
                try:
                    self.repository.record_download(user_id, version_id)
                except Exception:
                    logger.exception("版本 %s 下载记账失败", version_id)
            finally:
                response.close()
                response.release_conn()

        return StreamingResponse(stream(), media_type="application/zip", headers={
            "Content-Disposition": f'attachment; filename="{basename(key)}";uuid="{info["public_id"]}"'
        })

    def move_packages(self):
        moved, skipped, failed = [], [], []
        for item in self.repository.pending_packages():
            folder = f"{item['skill_id']}AS{item['version_id']}"
            directory = _review_dir(folder)
            if directory.is_dir():
                skipped.append(folder)
                continue
            try:
                REVIEW_ROOT.mkdir(exist_ok=True)
                with TemporaryDirectory(dir=REVIEW_ROOT) as staging:
                    with open_package(_read_package(item["storage_key"])) as (archive, files):
                        for name, info in files.items():
                            target = Path(staging) / name
                            target.parent.mkdir(parents=True, exist_ok=True)
                            with archive.open(info) as src, target.open("xb") as dest:
                                shutil.copyfileobj(src, dest)
                    Path(staging).rename(directory)
                try:
                    self.repository.add_review(folder, item["owner_id"])
                except Exception:
                    shutil.rmtree(directory, ignore_errors=True)
                    raise
                moved.append(folder)
            except Exception:
                logger.exception("准备审核目录 %s 失败", folder)
                failed.append({"review_id": folder, "reason": "准备审核文件失败"})
        return {"moved": len(moved), "moved_ids": moved, "skipped": skipped, "failed": failed}

    def review_folders(self):
        return self.repository.review_folders() or ["没有待审核文件，请进行拉取新的待审核文件"]

    def review_files(self, folder):
        directory = _review_dir(folder)
        if not directory.is_dir():
            raise HTTPException(404, "审核目录不存在")
        return [
            {"name": p.name, "path": p.relative_to(directory).as_posix(),
             "type": "directory" if p.is_dir() else "file"}
            for p in directory.rglob("*")
        ]

    def review_file(self, folder, path):
        root = _review_dir(folder).resolve()
        target = (root / path).resolve()
        if not target.is_relative_to(root):
            raise HTTPException(403, "非法路径")
        if not target.is_file():
            raise HTTPException(404, "文件不存在")
        try:
            content = target.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(415, "不支持读取该文件格式") from exc
        return {"filename": target.name, "path": target.relative_to(root).as_posix(), "content": content}

    def decide_review(self, folder: str, after: bool, summary: str | None = None):
        _review_dir(folder)
        summary = (summary or "").strip() or None
        if after and summary and len(summary) > 200:
            raise HTTPException(422, "手写摘要最多 200 个字符")
        storage_key = self.repository.decide_review(folder, after, summary)
        # 数据提交后再清理存储，清理失败不改变审核结果。
        try:
            if not after:
                minio_content.client.remove_object(BUCKET, storage_key)
            for obj in minio_content.client.list_objects(BUCKET, f"review/{folder}/", recursive=True):
                minio_content.client.remove_object(BUCKET, obj.object_name)
        except (S3Error, Urllib3HTTPError):
            logger.exception("清理审核文件 %s 失败", folder)
        return ["更新数据库成功"]

    def rate(self, user_id, skill_id, rate):
        if rate != round(rate, 1):
            raise HTTPException(400, "评分最多保留一位小数")
        return self.repository.rate(user_id, skill_id, rate)

    def rateable_skills(self, user_id):
        return self.repository.rateable_skills(user_id)

    def user_ratings(self, user_id):
        return {"message": "我的评分列表", "items": self.repository.user_ratings(user_id)}

    def user_downloads(self, user_id):
        return {"message": "我的下载列表", "items": self.repository.user_downloads(user_id)}

    def user_count(self):
        return {"message": "目前用户量返回成功", "count": self.repository.user_count()}
