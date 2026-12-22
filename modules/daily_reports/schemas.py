from datetime import date
from typing import Optional

from pydantic import BaseModel, Field, field_validator


def _strip_content(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("content 不能为空")
    return v


class DailyReportCreateRequest(BaseModel):
    report_date: date
    title: str = Field(min_length=1, max_length=100)
    content: str

    @field_validator("content")
    @classmethod
    def check_content(cls, v: str) -> str:
        return _strip_content(v)


class DailyReportContentUpdateRequest(BaseModel):
    content: str

    @field_validator("content")
    @classmethod
    def check_content(cls, v: str) -> str:
        return _strip_content(v)


class DailyReportListItem(BaseModel):
    id: int
    report_date: date
    title: str
    like_count: int
    top_likers: list[str]


class DailyReportListResponse(BaseModel):
    message: str
    items: list[DailyReportListItem]


class DailyReportPreviewItem(BaseModel):
    id: int
    report_date: date
    title: str
    excerpt: str


class DailyReportPreviewResponse(BaseModel):
    message: str
    item: Optional[DailyReportPreviewItem] = None


class DailyReportDetailResponse(BaseModel):
    message: str
    id: int
    report_date: date
    title: str
    content: str
    like_count: int
    likers: list[str]
    liked: bool


class DailyReportCreateResponse(BaseModel):
    message: str
    id: int
    report_date: date
    title: str


class DailyReportContentUpdateResponse(BaseModel):
    message: str


class DailyReportLikeResponse(BaseModel):
    message: str
    liked: bool
    like_count: int
