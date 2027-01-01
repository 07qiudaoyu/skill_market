from collections.abc import Callable
from datetime import date

import pymysql
from fastapi import HTTPException


class SkillRecommendRepository:
    def __init__(self, conn):
        self.conn = conn

    def list_published_skills(self):
        cursor = self.conn.cursor()
        try:
            cursor.execute("""
                select public_id, slug, display_name, coalesce(summary, '') as summary
                from skills
                where status = 1 and deleted_at is null
                order by id asc
            """)
            return cursor.fetchall()
        except pymysql.MySQLError as e:
            self.conn.rollback()
            print(f"读取推荐候选技能失败: {e}")
            raise HTTPException(status_code=500, detail="读取技能列表失败，稍后再试")
        finally:
            cursor.close()

    # 只读本月已用次数；跨月或没记录都按 0 算
    def get_used_count(self, user_id: int, period: str) -> int:
        cursor = self.conn.cursor()
        try:
            cursor.execute(
                "select used_count, period from assistant_usage where user_id=%s",
                (user_id,),
            )
            row = cursor.fetchone()
            if not row or row["period"] != period:
                return 0
            return row["used_count"]
        except pymysql.MySQLError as e:
            print(f"读取推荐次数失败: {e}")
            raise HTTPException(status_code=500, detail="读取次数失败，稍后再试")
        finally:
            cursor.close()

    # 检查并扣一次次数；跨月自动归零。事务和行锁只在查+改这一段持有
    def consume_usage(self, user_id: int, limit: int, quota_day: Callable[[], date]) -> dict:
        cursor = self.conn.cursor()
        try:
            # 先单独提交建行。不要让 INSERT IGNORE 和 SELECT ... FOR UPDATE
            # 待在同一个事务里，高并发时共享锁升级会死锁。
            cursor.execute(
                "insert ignore into assistant_usage(user_id, used_count, status, period) "
                "values(%s, 0, 1, %s)",
                (user_id, quota_day().strftime("%Y-%m")),
            )
            self.conn.commit()
            cursor.execute(
                "select used_count, status, period from assistant_usage where user_id=%s for update",
                (user_id,),
            )
            row = cursor.fetchone()
            if not row:
                self.conn.rollback()
                raise HTTPException(status_code=500, detail="次数记录异常，稍后再试")
            # 以获得行锁后的月份为准，避免排队中的旧请求覆盖新月份计数。
            day = quota_day()
            period = day.strftime("%Y-%m")
            used = row["used_count"] if row["period"] == period else 0
            if used >= limit:
                if row["period"] != period or row["status"] != 0:
                    cursor.execute(
                        "update assistant_usage set used_count=%s, status=0, period=%s where user_id=%s",
                        (used, period, user_id),
                    )
                self.conn.commit()
                return {"allowed": False, "used_count": used}
            new_count = used + 1
            new_status = 0 if new_count >= limit else 1
            cursor.execute(
                "update assistant_usage set used_count=%s, status=%s, period=%s where user_id=%s",
                (new_count, new_status, period, user_id),
            )
            self.conn.commit()
            return {"allowed": True, "used_count": new_count, "day": day}
        except HTTPException:
            self.conn.rollback()
            raise
        except pymysql.MySQLError as e:
            self.conn.rollback()
            print(f"扣减推荐次数失败: {e}")
            raise HTTPException(status_code=500, detail="扣减次数失败，稍后再试")
        finally:
            cursor.close()
