from datetime import date, datetime

from pydantic import BaseModel, Field


class SkillListItem(BaseModel):
    public_id: str
    slug: str
    display_name: str
    summary: str | None = None
    download_count: int
    rating_avg: float
    created_at: datetime


class SkillDetailResponse(SkillListItem):
    rating_count: int = 0
    owner_name: str | None = None


class SkillSearchResponse(BaseModel):
    message: str
    total: int
    items: list[SkillListItem]
    page: int
    size: int


class SkillVersion(BaseModel):
    id: int
    skill_name: str
    version: str
    size_bytes: int
    extract_file_bytes: int | None = None
    file_name: str
    created_at: datetime
    founder_name: str


class SkillVersionsResponse(BaseModel):
    message: str
    versions: list[SkillVersion]


class UploadResponse(BaseModel):
    message: str
    file_name: str
    storage_key: str


class SkillRecommendRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)


class SkillRecommendItem(BaseModel):
    public_id: str
    slug: str
    display_name: str
    summary: str
    reason: str


class SkillRecommendUsage(BaseModel):
    limit: int
    used: int
    remaining: int
    reset_date: date


class SkillRecommendResponse(BaseModel):
    message: str
    items: list[SkillRecommendItem]
    usage: SkillRecommendUsage


class SkillRecommendUsageResponse(BaseModel):
    message: str
    usage: SkillRecommendUsage
