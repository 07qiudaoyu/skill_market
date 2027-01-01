import sqlite3
from datetime import date, datetime, timezone
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from modules.skills.recommend_repository import SkillRecommendRepository
from modules.skills.recommend_service import SkillRecommendService


class QuotaCursor(sqlite3.Cursor):
    def execute(self, sql, params=()):
        sql = sql.replace("insert ignore", "insert or ignore").replace(" for update", "")
        return super().execute(sql.replace("%s", "?"), params)


class QuotaDB(sqlite3.Connection):
    def cursor(self):
        return super().cursor(factory=QuotaCursor)


@pytest.mark.parametrize("month_end, next_reset", [
    ("2026-12-31", date(2027, 2, 1)),
    ("2028-02-29", date(2028, 4, 1)),
])
def test_monthly_quota(monkeypatch, month_end, next_reset):
    monkeypatch.setenv("AI_RECOMMEND_MONTHLY_LIMIT", "20")
    db = sqlite3.connect(":memory:", factory=QuotaDB)
    db.row_factory = sqlite3.Row
    db.execute("create table assistant_usage(user_id integer primary key, used_count int, status int, period text)")
    repo = SkillRecommendRepository(db)
    service = SkillRecommendService(repo)
    with patch("modules.skills.recommend_service.datetime") as clock, \
         patch("modules.skills.recommend_service.ensure_configured"), \
         patch.object(repo, "list_published_skills", return_value=[]):
        def utc_time(time):
            instant = datetime.fromisoformat(f"{month_end}T{time}+00:00")
            clock.now.side_effect = lambda tz=None: instant.astimezone(tz or timezone.utc)

        utc_time("15:59:59")
        for user in (1, 2):
            for _ in range(20):
                service.recommend(user, "PDF")
            with pytest.raises(HTTPException) as exc:
                service.recommend(user, "PDF")
            assert exc.value.status_code == 429
        utc_time("16:00:00")
        for user in (1, 2):
            assert service.get_usage(user)["usage"] == {
                "limit": 20, "used": 0, "remaining": 20, "reset_date": next_reset,
            }
            assert service.recommend(user, "PDF")["usage"]["remaining"] == 19
    db.close()
