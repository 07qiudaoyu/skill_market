from fastapi import Depends

from db.dependencies import get_db
from .repository import SkillsRepository
from .service import SkillsService
from .recommend_repository import SkillRecommendRepository
from .recommend_service import SkillRecommendService


def get_skill_service(
    conn=Depends(get_db)
):
    repository = SkillsRepository(conn)
    return SkillsService(repository)


def get_skill_recommend_service(
    conn=Depends(get_db)
):
    repository = SkillRecommendRepository(conn)
    return SkillRecommendService(repository)
