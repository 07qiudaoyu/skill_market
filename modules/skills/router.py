from typing import Annotated

from fastapi import APIRouter, Depends, Query, UploadFile

from app.core.middleware import header_token
from .dependencies import get_reviewer, get_skill_recommend_service, get_skill_service
from .recommend_service import SkillRecommendService
from .schemas import (
    SkillDetailResponse,
    SkillRecommendRequest,
    SkillRecommendResponse,
    SkillRecommendUsageResponse,
    SkillSearchResponse,
    SkillVersionsResponse,
    UploadResponse,
)
from .service import SkillsService

router = APIRouter(prefix="/skills", tags=["Skills"])
Service = Annotated[SkillsService, Depends(get_skill_service)]
Recommendations = Annotated[SkillRecommendService, Depends(get_skill_recommend_service)]
User = Annotated[dict, Depends(header_token)]


@router.get("/search", response_model=SkillSearchResponse)
def search_skills(
    service: Service,
    q: Annotated[str | None, Query(max_length=200)] = None,
    sort: str = "relevance",
    page: int = 1,
    size: int = 10,
):
    return service.search_skills(q, sort, page, size)


@router.get("/find_versions", response_model=SkillVersionsResponse)
def find_versions(public_id: str, service: Service):
    return service.find_skill_versions(public_id)


@router.get("/detail", response_model=SkillDetailResponse)
def skill_detail(public_id: str, service: Service):
    return service.detail(public_id)


@router.get("/files")
def published_files(public_id: str, service: Service):
    return service.published_files(public_id)


@router.get("/file")
def published_file(public_id: str, path: str, service: Service):
    return service.published_files(public_id, path)


@router.get("/Download_file")
def download_zip(id: int, payload: User, service: Service):
    return service.download(id, payload["id"])


@router.post("/upload_zip", response_model=UploadResponse)
async def upload_zip(upload_zip: UploadFile, payload: User, service: Service):
    return await service.SE_Upload_Zip(upload_zip, payload)


# 兼容旧客户端，分类和标签不再参与搜索。
@router.get("/All_Tags", deprecated=True)
@router.get("/All_categories", deprecated=True)
def retired_filters():
    return []


@router.post("/GitHub_post")
async def import_github(url1: str, payload: User, service: Service):
    return await service.SE_GitHub_post(url1, payload)


@router.get("/Cli_downloadzip")
def cli_download(slug: str, payload: User, service: Service, versions: str | None = None):
    return service.download_by_slug(slug, versions, payload["id"])


@router.get("/Move_zip", dependencies=[Depends(get_reviewer)])
def move_packages(service: Service):
    return service.move_packages()


@router.get("/Read_look_allfiles", dependencies=[Depends(get_reviewer)])
def review_files(folder: str, service: Service):
    return service.review_files(folder)


@router.get("/Get_all_files", dependencies=[Depends(get_reviewer)])
def review_folders(service: Service):
    return service.review_folders()


@router.get("/Read_one_file", dependencies=[Depends(get_reviewer)])
def review_file(folder: str, path: str, service: Service):
    return service.review_file(folder, path)


@router.get("/After_look_files", dependencies=[Depends(get_reviewer)])
def decide_review(folder: str, after: bool, service: Service, summary: str | None = None):
    return service.decide_review(folder, after, summary)


@router.post("/Rating")
def rate(skill_id: int, rate: float, payload: User, service: Service):
    return service.rate(payload["id"], skill_id, rate)


@router.get("/get_user_can_rate")
def rateable_skills(payload: User, service: Service):
    return service.rateable_skills(payload["id"])


@router.get("/my_rate_list")
def user_ratings(payload: User, service: Service):
    return service.user_ratings(payload["id"])


@router.get("/my_download_list")
def user_downloads(payload: User, service: Service):
    return service.user_downloads(payload["id"])


@router.post("/recommend", response_model=SkillRecommendResponse)
def recommend_skills(item: SkillRecommendRequest, payload: User, service: Recommendations):
    return service.recommend(user_id=payload["id"], question=item.question)


@router.get("/recommend_usage", response_model=SkillRecommendUsageResponse)
def recommend_usage(payload: User, service: Recommendations):
    return service.get_usage(user_id=payload["id"])


@router.get("/get_all_users_count")
def get_all_users_count(service: Service):
    return service.user_count()
