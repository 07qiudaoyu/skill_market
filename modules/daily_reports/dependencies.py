from fastapi import Depends

from db.dependencies import get_db
from .repository import DailyReportRepository
from .service import DailyReportService


def get_daily_report_service(
    conn=Depends(get_db)
):
    repository = DailyReportRepository(conn)
    return DailyReportService(repository)
