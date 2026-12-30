from fastapi import APIRouter, Depends, status

from .schemas import SkillSearchResponse,Find_ZIP_Response,Sc_Upload_Zip_response,Skill_Detail_Response
from .schemas import SkillRecommendRequest, SkillRecommendResponse, SkillRecommendUsageResponse
from .service import SkillsService
from .dependencies import get_skill_service, get_skill_recommend_service
from .recommend_service import SkillRecommendService
from fastapi import File, UploadFile
from app.core.middleware import header_token

router = APIRouter(
    prefix="/skills",
    tags={"Skills"}
)

@router.get(
    "/search",
    response_model=SkillSearchResponse,
    status_code=status.HTTP_200_OK
)
def search_skills(
    q: str | None = None,
    category: str | None = None,
    tags: str | None = None,
    sort: str = "newest",
    page: int = 1,
    size: int = 10,
    service: SkillsService = Depends(get_skill_service)
):
    return service.search_skills(
        q=q,
        category=category,
        tags=tags,
        sort=sort,
        page=page,
        size=size
    )
@router.get(
        "/find_versions",
        response_model=Find_ZIP_Response,
        status_code=status.HTTP_200_OK
)
def FIND_SKILL_VERSIONS(
        public_id:str,
        service: SkillsService=Depends(get_skill_service)
):
    return service.find_skill_versions(
        public_id=public_id
    )
#--------------------------------------------
@router.get(
        "/detail",
        response_model=Skill_Detail_Response,
        status_code=status.HTTP_200_OK
)
def SKILL_DETAIL(
        public_id:str,
        service: SkillsService=Depends(get_skill_service)
):
    return service.Se_skill_detail(public_id=public_id)
#--------------------------------------------
@router.get(
    
    "/Download_file",
    status_code=status.HTTP_200_OK
)
def DOWNLOAD_ZIP(
    id:int,
    payload:dict =Depends(header_token),
    service:SkillsService=Depends(get_skill_service)
):
    return service.Se_Download_Zip(
        skill_versions_id=id,
        payload=payload
    )
#------------------------------------------
@router.post(
    "/upload_zip",
    response_model=Sc_Upload_Zip_response,
    status_code=status.HTTP_200_OK
)
async def Ro_Upload_Zip(
    payload:dict =Depends(header_token),
    upload_zip: UploadFile = File(...),
    service:SkillsService=Depends(get_skill_service)
):
    return await service.SE_Upload_Zip(
        payload=payload,
        upload_zip=upload_zip
    )
#=========================================
@router.get(#用于前端
    "/All_Tags",
    status_code=status.HTTP_200_OK
)
def Ro_All_Tags(service:SkillsService=Depends(get_skill_service)):
    result=service.Se_All_tags()
    return result

@router.get(#用于前端
    "/All_categories",
    status_code=status.HTTP_200_OK
)
def Ro_All_Categries(service:SkillsService=Depends(get_skill_service)):
    result=service.Se_All_categories()
    return result
#===============================================
@router.post(
    "/GitHub_post",
    status_code=status.HTTP_200_OK
)
async def Re_GitHub_post(
    url1:str,
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service) 
):
    return await service.SE_GitHub_post(url1=url1,payload=payload)
@router.get(
    "/Cli_downloadzip",
    status_code=status.HTTP_200_OK
)
def Re_Cli_downloadzip(
    slug:str,
    versions:str|None=None,
    payload:dict=Depends(header_token),
    
    service:SkillsService=Depends(get_skill_service) 

):
    skill_versions_id=service.Se_f_versions_id(slug=slug,version=versions)
    return service.Se_Download_Zip(
            skill_versions_id=skill_versions_id,
            payload=payload
        )
@router.get(
    "/Move_zip",
    status_code=status.HTTP_200_OK
)
def Re_move_zip(
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service) 
):
    return service.Se_move_zip(
       payload=payload
        )
    
@router.get(
    "/Read_look_allfiles",
    status_code=status.HTTP_200_OK
)  
def Re_look_allfiles(
    
    folder:str,
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service) 
):
   return service.Se_look_allfiles(
        payload=payload,
        folder=folder
        )
@router.get(
"/Get_all_files",

 status_code=status.HTTP_200_OK
)  
def Re_get_all_files(
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service) 

):
    return service.Se_get_all_files(
     payload=payload
    )
@router.get(
    "/Read_one_file",
    status_code=status.HTTP_200_OK
)
def RE_Read_one_file(
    
    folder:str,
    path:str,
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service)

):
    return service.Se_read_one_file(payload=payload,
        folder=folder,path=path)
@router.get(
       "/After_look_files",
       status_code=status.HTTP_200_OK 
)
def Re_after_look_files(
        
        folder:str,
        after:bool,
        payload:dict=Depends(header_token),
        service:SkillsService=Depends(get_skill_service)
):
    return service.Se_after_look_files(
        payload=payload,
        folder=folder,after=after)
@router.post(
    "/Rating",
    status_code=status.HTTP_200_OK 
)
def Re_rating(
    
    skill_id:int,
    rate:float,
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service)
):
    return service.Se_rating(payload=payload,skill_id=skill_id,rate=rate)
@router.get(
    "/get_user_can_rate",
    status_code=status.HTTP_200_OK 

)  
def Re_get_user_can_rate(
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service)
):
    return service.Se_get_user_can_rate(payload=payload)
@router.get(
    "/my_rate_list",
    status_code=status.HTTP_200_OK 

)  
def Re_my_rate_list(
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service)
):
    return service.Se_get_user_rate_list(payload=payload)
@router.get(
    "/my_download_list",
    status_code=status.HTTP_200_OK 

)  
def Re_my_download_list(
    payload:dict=Depends(header_token),
    service:SkillsService=Depends(get_skill_service)
):
    return service.Se_get_user_download_list(payload=payload)


@router.post(
    "/recommend",
    response_model=SkillRecommendResponse,
    status_code=status.HTTP_200_OK
)
def recommend_skills(
    item: SkillRecommendRequest,
    payload: dict = Depends(header_token),
    service: SkillRecommendService = Depends(get_skill_recommend_service)
):
    return service.recommend(
        user_id=payload["id"],
        question=item.question,
    )


@router.get(
    "/recommend_usage",
    response_model=SkillRecommendUsageResponse,
    status_code=status.HTTP_200_OK
)
def recommend_usage(
    payload: dict = Depends(header_token),
    service: SkillRecommendService = Depends(get_skill_recommend_service)
):
    return service.get_usage(user_id=payload["id"])

#=============用户注册数量返回=============
@router.get(
    "/get_all_users_count",
    status_code=status.HTTP_200_OK
    
)
def get_all_users_count(
    service: SkillsService=Depends(get_skill_service)
):
    return service.Se_get_all_users_count()
