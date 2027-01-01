from fastapi import Depends, HTTPException

from app.core.middleware import header_token
from db.dependencies import get_db
from .recommend_repository import SkillRecommendRepository
from .recommend_service import SkillRecommendService
from .repository import SkillsRepository
from .service import SkillsService


def get_skill_service(conn=Depends(get_db)):
    return SkillsService(SkillsRepository(conn))


def get_skill_recommend_service(conn=Depends(get_db)):
    return SkillRecommendService(SkillRecommendRepository(conn))


def get_reviewer(payload: dict = Depends(header_token)):
    if payload.get("developer") != 1:
        raise HTTPException(401, "权限不足，仅管理员可以审核技能")
    return payload
