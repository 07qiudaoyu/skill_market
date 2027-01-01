from contextlib import closing, contextmanager
from decimal import Decimal, ROUND_HALF_UP

import pymysql
from fastapi import HTTPException

from .archive import SkillPackage
from .search import SearchQuery


def _contains(terms, fields=("slug", "display_name", "summary")):
    clauses, params = [], []
    for term in terms:
        escaped = term.replace("!", "!!").replace("%", "!%").replace("_", "!_")
        for field in fields:
            clauses.append(f"LOWER({field}) LIKE %s ESCAPE '!'")
            params.append(f"%{escaped}%")
    return "(" + " OR ".join(clauses) + ")", params


def _relevance(query):
    phrase, params = _contains((query.phrase,), ("slug", "display_name"))
    cases = ["WHEN LOWER(slug) = %s OR LOWER(display_name) = %s THEN 0",
             f"WHEN {phrase} THEN 1"]
    params = [query.phrase, query.phrase, *params]
    # The WHERE clause already requires the main subject.
    if query.modifiers:
        conditions = []
        for group in query.modifiers:
            condition, values = _contains(group)
            conditions.append(condition)
            params.extend(values)
        cases.append("WHEN " + " AND ".join(conditions) + " THEN 2")
    return "CASE " + " ".join(cases) + " ELSE 3 END, ", params


class SkillsRepository:
    def __init__(self, conn):
        self.conn = conn

    @contextmanager
    def transaction(self):
        try:
            yield
            self.conn.commit()
        except Exception:
            self.conn.rollback()
            raise

    def _one(self, sql, params=()):
        with closing(self.conn.cursor()) as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()

    def _all(self, sql, params=()):
        with closing(self.conn.cursor()) as cursor:
            cursor.execute(sql, params)
            return cursor.fetchall()

    def _execute(self, sql, params):
        with closing(self.conn.cursor()) as cursor:
            cursor.execute(sql, params)
            return cursor.rowcount

    def search(self, query: SearchQuery | None, sort, page, size):
        where = "status=1 AND deleted_at IS NULL"
        params, rank_params = [], []
        rank = ""
        if query:
            match, params = _contains(query.core)
            where += " AND " + match
            if sort == "relevance":
                rank, rank_params = _relevance(query)
        order = {"downloads": "download_count", "rating": "rating_avg"}.get(sort, "created_at")
        rows = self._all(f"""
            SELECT public_id, slug, display_name, summary, download_count, rating_avg, created_at
            FROM skills WHERE {where} ORDER BY {rank}{order} DESC, id DESC LIMIT %s OFFSET %s
        """, (*params, *rank_params, size, (page - 1) * size))
        total = self._one(f"SELECT COUNT(*) AS total FROM skills WHERE {where}", params)
        return rows, total["total"]

    def detail(self, public_id):
        return self._one("""
            SELECT s.public_id, s.slug, s.display_name, s.summary, s.download_count,
                   s.rating_avg, s.rating_count, s.created_at, u.name AS owner_name
            FROM skills s LEFT JOIN join_and_enter u ON u.id=s.owner_id
            WHERE s.public_id=%s AND s.status=1 AND s.deleted_at IS NULL
        """, (public_id,))

    def versions(self, public_id):
        return self._all("""
            SELECT s.display_name AS skill_name, u.name AS founder_name,
                   v.id, v.skill_id, v.version, v.size_bytes, v.extract_file_bytes, v.file_name, v.created_at
            FROM skills s JOIN skill_versions v ON v.skill_id=s.id
            LEFT JOIN join_and_enter u ON u.id=s.owner_id
            WHERE s.public_id=%s AND v.status=1 AND s.status=1 ORDER BY v.created_at DESC
        """, (public_id,))

    def create_version(self, package: SkillPackage, owner_id: int):
        # 同一事务中登记版本，文件成功写入对象存储后由调用方结束事务。
        with closing(self.conn.cursor()) as cursor:
            cursor.execute("SELECT id, public_id, owner_id FROM skills WHERE slug=%s", (package.slug,))
            skill = cursor.fetchone()
            if skill:
                if skill["owner_id"] != owner_id:
                    raise HTTPException(400, "该 slug 已被其他用户使用")
                skill_id, public_id = skill["id"], skill["public_id"]
            else:
                cursor.execute("""
                    INSERT INTO skills (slug, public_id, display_name, owner_id)
                    VALUES (%s, UUID(), %s, %s)
                """, (package.slug, package.slug, owner_id))
                skill_id = cursor.lastrowid
                public_id = f"uuid-{skill_id}"
                cursor.execute("UPDATE skills SET public_id=%s WHERE id=%s", (public_id, skill_id))

            file_name = f"{package.slug}_v{package.version}.zip"
            storage_key = f"skills/{public_id}/{package.version}/{file_name}"
            cursor.execute("""
                INSERT INTO skill_versions
                    (skill_id, version, size_bytes, extract_file_bytes, file_name, storage_key)
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (skill_id, package.version, len(package.content), package.extracted_size, file_name, storage_key))
            return {"file_name": file_name, "storage_key": storage_key}

    def published_package(self, public_id):
        return self._one("""
            SELECT v.storage_key, v.version FROM skills s
            JOIN skill_versions v ON v.id=s.latest_version_id AND v.skill_id=s.id
            WHERE s.public_id=%s AND s.status=1 AND s.deleted_at IS NULL AND v.status=1
        """, (public_id,))

    def download_info(self, version_id):
        return self._one("""
            SELECT v.storage_key, s.public_id FROM skill_versions v JOIN skills s ON s.id=v.skill_id
            WHERE v.id=%s AND v.status=1 AND s.status=1
        """, (version_id,))

    def version_id(self, slug, version):
        if version is None:
            row = self._one("SELECT latest_version_id AS id FROM skills WHERE slug=%s", (slug,))
        else:
            row = self._one("""
                SELECT v.id FROM skill_versions v JOIN skills s ON s.id=v.skill_id
                WHERE s.slug=%s AND v.version=%s
            """, (slug, version))
        return row["id"] if row else None

    def record_download(self, user_id, version_id):
        with self.transaction():
            row = self._one("SELECT skill_id FROM skill_versions WHERE id=%s AND status=1", (version_id,))
            if not row:
                raise HTTPException(404, "版本不存在或未发布")
            skill_id = row["skill_id"]
            # 由 (version_id, user_id) 唯一键去重，只对新增记录记账。
            inserted = self._execute("""
                INSERT IGNORE INTO users_download (user_id, version_id, skill_id) VALUES (%s, %s, %s)
            """, (user_id, version_id, skill_id))
            if inserted == 1:
                self._execute("UPDATE skills SET download_count=download_count+1 WHERE id=%s", (skill_id,))
                self._execute("INSERT IGNORE INTO rating (user_id, skill_id) VALUES (%s, %s)", (user_id, skill_id))

    def pending_packages(self):
        return self._all("""
            SELECT v.skill_id, v.id AS version_id, s.owner_id, v.storage_key
            FROM skill_versions v JOIN skills s ON s.id=v.skill_id WHERE v.status=0
        """)

    def add_review(self, folder, owner_id):
        with self.transaction():
            self._execute("INSERT IGNORE INTO look_all_files (folder, owner_id) VALUES (%s, %s)", (folder, owner_id))

    def review_folders(self):
        return self._all("SELECT folder FROM look_all_files WHERE status=0")

    def decide_review(self, folder, approved, summary):
        skill_id, version_id = folder.split("AS")
        with self.transaction():
            pending = self._one("""
                SELECT v.storage_key, s.status FROM skill_versions v JOIN skills s ON s.id=v.skill_id
                WHERE s.id=%s AND v.id=%s AND v.status=0 FOR UPDATE
            """, (skill_id, version_id))
            if not pending:
                raise HTTPException(404, "找不到对应的待审核版本")
            if approved:
                self._execute("UPDATE skill_versions SET status=1 WHERE id=%s", (version_id,))
                # 只有通过审核才切换线上版本。审核员未填写摘要时沿用原值。
                self._execute("""
                    UPDATE skills SET status=1, latest_version_id=%s, summary=COALESCE(%s, summary)
                    WHERE id=%s
                """, (version_id, summary, skill_id))
            else:
                self._execute("DELETE FROM skill_versions WHERE id=%s", (version_id,))
                if pending["status"] == 0:
                    self._execute("""
                        DELETE FROM skills WHERE id=%s AND status=0
                        AND NOT EXISTS (SELECT 1 FROM skill_versions WHERE skill_id=%s)
                    """, (skill_id, skill_id))
            self._execute("DELETE FROM look_all_files WHERE folder=%s", (folder,))
            return pending["storage_key"]

    def rate(self, user_id, skill_id, rate):
        rate = Decimal(str(rate))
        if not rate.is_finite() or not 0 <= rate <= Decimal("9.9"):
            raise HTTPException(400, "评分必须在 0.0 到 9.9 之间")
        try:
            with self.transaction():
                skill = self._one("""
                    SELECT rating_count, rate_sum FROM skills WHERE id=%s AND status=1 FOR UPDATE
                """, (skill_id,))
                if not skill:
                    raise HTTPException(404, "该技能不存在或尚未发布")
                if not self._one("SELECT 1 FROM users_download WHERE user_id=%s AND skill_id=%s LIMIT 1",
                                 (user_id, skill_id)):
                    raise HTTPException(403, "请先下载这个技能，再评分")
                self._execute("INSERT IGNORE INTO rating (user_id, skill_id) VALUES (%s, %s)", (user_id, skill_id))
                rating = self._one("SELECT status, rate FROM rating WHERE user_id=%s AND skill_id=%s",
                                   (user_id, skill_id))
                count = int(skill["rating_count"])
                total = Decimal(skill["rate_sum"]) + rate
                if rating["status"] == 1 and count > 0:
                    total -= Decimal(rating["rate"])
                else:
                    count += 1
                average = (total / count).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
                self._execute("UPDATE rating SET status=1, rate=%s WHERE user_id=%s AND skill_id=%s",
                              (rate, user_id, skill_id))
                self._execute("UPDATE skills SET rating_count=%s, rating_avg=%s, rate_sum=%s WHERE id=%s",
                              (count, average, total, skill_id))
                return {"message": "评分成功", "rating_avg": average, "rating_count": count}
        except pymysql.MySQLError as exc:
            raise HTTPException(500, "评分更新错误") from exc

    def rateable_skills(self, user_id):
        return self._all("""
            SELECT r.skill_id, s.display_name AS skill_name, r.rate, r.status
            FROM rating r JOIN skills s ON s.id=r.skill_id AND s.status=1
            WHERE r.user_id=%s ORDER BY r.id DESC
        """, (user_id,))

    def user_ratings(self, user_id):
        return self._all("""
            SELECT s.id AS skill_id, s.public_id, s.slug, s.display_name, s.summary,
                   r.rate AS my_rate, s.rating_avg, s.rating_count
            FROM rating r JOIN skills s ON s.id=r.skill_id AND s.status=1
            WHERE r.user_id=%s AND r.status=1 ORDER BY r.id DESC
        """, (user_id,))

    def user_downloads(self, user_id):
        return self._all("""
            SELECT s.id AS skill_id, s.public_id, s.slug, s.display_name, s.summary,
                   COUNT(DISTINCT ud.version_id) AS version_count,
                   SUBSTRING_INDEX(GROUP_CONCAT(v.version ORDER BY ud.id DESC), ',', 1) AS last_version,
                   COALESCE(MAX(r.status), 0) AS rating_status,
                   MAX(CASE WHEN r.status=1 THEN r.rate END) AS my_rate, s.rating_avg, s.rating_count
            FROM users_download ud
            JOIN skills s ON s.id=ud.skill_id AND s.status=1
            JOIN skill_versions v ON v.id=ud.version_id
            LEFT JOIN rating r ON r.user_id=%s AND r.skill_id=s.id
            WHERE ud.user_id=%s GROUP BY s.id ORDER BY MAX(ud.id) DESC
        """, (user_id, user_id))

    def user_count(self):
        return self._one("SELECT COUNT(*) AS total FROM join_and_enter")["total"]
