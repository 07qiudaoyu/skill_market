from fastapi import APIRouter, Depends, status

from app.core.middleware import header_token
from .dependencies import get_daily_report_service
from .schemas import (
    DailyReportCreateRequest,
    DailyReportCreateResponse,
    DailyReportContentUpdateRequest,
    DailyReportContentUpdateResponse,
    DailyReportDetailResponse,
    DailyReportLikeResponse,
    DailyReportListResponse,
    DailyReportPreviewResponse,
)
from .service import DailyReportService

router = APIRouter(
    prefix="/daily_reports",
    tags={"DailyReports"}
)


@router.get(
    "/list",
    response_model=DailyReportListResponse,
    status_code=status.HTTP_200_OK
)
def list_daily_reports(
    payload: dict = Depends(header_token),
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.list_reports()


@router.get(
    "/preview_latest",
    response_model=DailyReportPreviewResponse,
    status_code=status.HTTP_200_OK
)
def preview_latest_daily_report(
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.latest_preview()


@router.get(
    "/detail",
    response_model=DailyReportDetailResponse,
    status_code=status.HTTP_200_OK
)
def daily_report_detail(
    id: int,
    payload: dict = Depends(header_token),
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.get_detail(report_id=id, payload=payload)


@router.post(
    "/create",
    response_model=DailyReportCreateResponse,
    status_code=status.HTTP_201_CREATED
)
def create_daily_report(
    item: DailyReportCreateRequest,
    payload: dict = Depends(header_token),
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.create_report(
        report_date=item.report_date,
        title=item.title,
        content=item.content,
        payload=payload,
    )


@router.put(
    "/content",
    response_model=DailyReportContentUpdateResponse,
    status_code=status.HTTP_200_OK
)
def update_daily_report_content(
    id: int,
    item: DailyReportContentUpdateRequest,
    payload: dict = Depends(header_token),
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.update_content(
        report_id=id,
        content=item.content,
        payload=payload,
    )


@router.post(
    "/like",
    response_model=DailyReportLikeResponse,
    status_code=status.HTTP_200_OK
)
def like_daily_report(
    id: int,
    payload: dict = Depends(header_token),
    service: DailyReportService = Depends(get_daily_report_service)
):
    return service.toggle_like(report_id=id, payload=payload)
