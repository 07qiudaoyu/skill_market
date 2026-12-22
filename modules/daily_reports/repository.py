import pymysql
from fastapi import HTTPException


class DailyReportRepository:
    def __init__(self, conn):
        self.conn = conn

    def report_exists_by_date(self, report_date) -> bool:
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select id from daily_reports where report_date=%s limit 1",
                (report_date,)
            )
            return cursor.fetchone() is not None
        finally:
            cursor.close()

    def insert_report(self, report_date, title, object_key) -> int:
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "insert into daily_reports(report_date,title,object_key) values(%s,%s,%s)",
                (report_date, title, object_key)
            )
            self.conn.commit()
            return cursor.lastrowid
        except pymysql.err.IntegrityError as e:
            self.conn.rollback()
            raise HTTPException(status_code=409, detail=f"该日期的日报已存在：{e}")
        except pymysql.MySQLError as e:
            self.conn.rollback()
            raise HTTPException(status_code=500, detail=f"数据库写入失败：{e}")
        finally:
            cursor.close()

    def delete_report(self, report_id: int):
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "delete from daily_reports where id=%s",
                (report_id,)
            )
            self.conn.commit()
        except pymysql.MySQLError as e:
            self.conn.rollback()
            raise HTTPException(status_code=500, detail=f"数据库操作失败：{e}")
        finally:
            cursor.close()

    def get_report(self, report_id: int):
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select id, report_date, title, object_key from daily_reports where id=%s limit 1",
                (report_id,)
            )
            return cursor.fetchone()
        finally:
            cursor.close()

    def get_latest_report(self):
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select id, report_date, title, object_key from daily_reports "
                "order by report_date desc, id desc limit 1"
            )
            return cursor.fetchone()
        finally:
            cursor.close()

    def list_reports(self):
        cursor = self.conn.cursor()
        try:
            cursor.execute("""
                select r.id, r.report_date, r.title,
                    (select count(*) from daily_report_likes l where l.report_id = r.id) as like_count
                from daily_reports r
                order by r.report_date desc, r.id desc
            """)
            return cursor.fetchall()
        finally:
            cursor.close()

    def get_first_likers(self, report_ids: list[int]) -> dict[int, list[str]]:
        if not report_ids:
            return {}
        placeholders = ",".join(["%s"] * len(report_ids))
        cursor = self.conn.cursor()
        try:
            cursor.execute(f"""
                select l.report_id, u.name
                from daily_report_likes l
                join join_and_enter u on u.id = l.user_id
                where l.report_id in ({placeholders})
                order by l.report_id, l.id
            """, tuple(report_ids))
            result = {}
            for row in cursor.fetchall():
                names = result.setdefault(row["report_id"], [])
                if len(names) < 3:
                    names.append(row["name"])
            return result
        finally:
            cursor.close()

    def get_likers(self, report_id: int) -> list[str]:
        cursor = self.conn.cursor()
        try:
            cursor.execute("""
                select u.name
                from daily_report_likes l
                join join_and_enter u on u.id = l.user_id
                where l.report_id = %s
                order by l.id
            """, (report_id,))
            return [row["name"] for row in cursor.fetchall()]
        finally:
            cursor.close()

    def get_like_count(self, report_id: int) -> int:
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select count(*) as cnt from daily_report_likes where report_id=%s",
                (report_id,)
            )
            return cursor.fetchone()["cnt"]
        finally:
            cursor.close()

    def user_liked(self, report_id: int, user_id: int) -> bool:
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select id from daily_report_likes where report_id=%s and user_id=%s limit 1",
                (report_id, user_id)
            )
            return cursor.fetchone() is not None
        finally:
            cursor.close()

    def toggle_like(self, report_id: int, user_id: int):
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "delete from daily_report_likes where report_id=%s and user_id=%s",
                (report_id, user_id)
            )
            liked = cursor.rowcount == 0
            if liked:
                cursor.execute(
                    "insert ignore into daily_report_likes(report_id,user_id) values(%s,%s)",
                    (report_id, user_id)
                )
            cursor.execute(
                "select count(*) as cnt from daily_report_likes where report_id=%s",
                (report_id,)
            )
            like_count = cursor.fetchone()["cnt"]
            self.conn.commit()
            return liked, like_count
        except pymysql.MySQLError as e:
            self.conn.rollback()
            raise HTTPException(status_code=500, detail=f"数据库操作失败：{e}")
        finally:
            cursor.close()
