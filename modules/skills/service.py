from .repository import SkillsRepository
from fastapi import HTTPException
import os
from fastapi.responses import StreamingResponse
from app.core.security import check_token
from pathlib import Path
from fastapi import UploadFile
from app.core.security import check_token
import requests
import json
from GitHub_validator import check_GitHub_file
from validator import check_file_zip
import re
import markdown
import zipfile
import io
from starlette.datastructures import UploadFile as StarletteUploadFile
import db.minio_content
from minio.error import S3Error
from urllib3.exceptions import HTTPError as Urllib3HTTPError
import app.core.exceptions



class SkillsService:
    def __init__(self, repository: SkillsRepository):
        self.repository = repository

    def search_skills(self, q=None, category=None, tags=None, sort="newest", page=1, size=10):
        items = self.repository.select_skills_re(
            q=q, category=category, tags=tags,
            sort=sort, page=page, size=size
        )
        return {
              
            "message": "搜索成功",
            "total":items["result1"],
            "items": items["result"],
            "page": page,
            "size": size
           
        }
    def Se_skill_detail(self,public_id:str):#技能详情页：未发布按不存在处理
        result = self.repository.Re_skill_detail(public_id=public_id)
        if not result:
            raise HTTPException(
                status_code=404,
                detail="该技能不存在或尚未发布"
            )
        return result
    def find_skill_versions(self,public_id:str):
        result = self.repository.Find_skill_versions(
            public_id=public_id
        )
        if not result:
          raise HTTPException(
            status_code=404,
            detail="该技能不存在或未发布版本"
        )
        return {
"message":"该技能所有版本及发表用户",   
"versions":result
        }
    #----------------------------------------------------
    def Se_Download_Zip(self,skill_versions_id:int,
                        payload:dict
                        ):#本地的
        
        
        if payload is None:
                   raise HTTPException(
                      status_code=401,
                       detail="token错误!游客现不支持下载skill,请登入"
                   )
        user_id=payload["id"]
      
        result=self.repository.Re_Find_Zip(skill_versions_id=skill_versions_id)
        if not result:
            raise HTTPException(status_code=404,detail="未找到版本信息")
        uuid=self.repository.Re_f_skill_versions_g_uuid(skill_versions_id=skill_versions_id)
        if not uuid:
             raise HTTPException(status_code=404,detail="未找到对应uuid版本信息")
        file_path=result["storage_key"]

        try:
            minio_response=db.minio_content.client.get_object(
                  "skill-market",
                  file_path
            )
        except S3Error as e:
            if e.code in ("NoSuchKey","NoSuchObject"):
                raise HTTPException(status_code=404,detail="未找到对应的zip文件")
            app.core.exceptions.Ex_upload_file.Ex_storage_unavailable(f"对象存储读取失败（{e.code}）：{e.message}")
        except Urllib3HTTPError as e:
            app.core.exceptions.Ex_upload_file.Ex_storage_unavailable(f"对象存储服务不可用，MinIO 读取失败：{e}")

        def file_download(chunk_size=8192
                          ):
            try:
                 while True:
                  chunk = minio_response.read(chunk_size)
                  if not chunk:
                    break
                  yield chunk

                 try:
                      ak=self.repository.Re_Uerts_download(user_id,skill_versions_id)#
                      if ak==1:
                           print("第一次下载")
                      else:
                           print("非第一次下载")
                 except Exception as e:
                      print("下载完成，下载记账失败:",e)
            except (S3Error, Urllib3HTTPError) as e:
                 print("传输中断，MinIO 读取失败:",e)
            finally:
                 minio_response.close()
                 minio_response.release_conn()

        return StreamingResponse(
            file_download(),
            media_type="application/zip",
            headers={
               "Content-Disposition": f'attachment; filename="{os.path.basename(file_path)}";uuid="{uuid}"'
            }
        )
    #==========================================================
    async def SE_Upload_Zip(self,
                    upload_zip: UploadFile,
                    name: str,
                    version: str,
                    payload:dict,
                    category: str,
                    tags: list[str],
                    readme_html: str,
                    summary: str,
                    slug: str
        ):
        #解码
        result1=payload
        if result1 is None:
                    raise HTTPException(
                        status_code=401,
                        detail="token错误!"
                    )
        user_id=result1["id"]
        #将str变为list
    
        #读取上传文件内容，计算大小
        
        result=await self.repository.Re_Upload_Zip(upload_zip=upload_zip,
                                             name=name,
                                             version=version,
                                             owner_id=user_id,
                                             category=category,
                                             readme_html=readme_html,
                                             summary=summary,
                                             slug=slug,
                                             tags=tags
                                             )
        return {
        "message": "文件上传成功",
        "file_name": result["file_name"],
        "storage_key": result["storage_key"]
    }
    #===========================================






         
    def Se_All_tags(self):#按步骤来最好，现在返回所有的tags
         return self.repository.Re_All_Tags()
    def Se_All_categories(self):
         return self.repository.Re_All_categories()
    
    #=========================================GitHub的sdk
    async def SE_GitHub_post(self,url1:str,payload:dict
                       ):
         #1.先审核jwt:
         if payload is None:
            raise HTTPException(
            status_code=401,
           detail="token错误!游客现不支持上传skill,请登入"
                   )
         
         #白名单https://github.com/{owner}/{repo}
         def url_extract(url1):
              result=r"https?://github\.com/([^/]+)/([^/]+?)(?:\.git)?/?"
              result1 = re.fullmatch(result, url1)
              if not result1:
                   raise HTTPException(
                        status_code=401,
                        detail="用户上传url不符合要求https://github.com/{owner}/{repo}"
                   )
              owner=result1.group(1)
              repo=result1.group(2).removesuffix(".git")#取除末尾的后缀
              main_url=f"https://api.github.com/repos/{owner}/{repo}/zipball"
              return {"main_url":main_url,
                      "owner":owner,
                      "repo":repo}
         url_datas=url_extract(url1)
         main_url=url_datas["main_url"]
         owner=url_datas["owner"]
         repo=url_datas["repo"]

         #2.带有文件要求和文件数量要
         GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN")
         headers = {"Authorization": f"Bearer {GITHUB_TOKEN}"}
         r=requests.get(main_url,headers=headers,timeout=30)
         check_GitHub_file.Ex_GitHUb_main.Ex_GitHub_status_code(r.status_code)#请求

         #-------------- 去目录               --------------------
         raw = zipfile.ZipFile(io.BytesIO(r.content))#将zip打开，放在临时内存
         prefix = raw.namelist()[0].split("/")[0] + "/"
         buf = io.BytesIO()
         with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as out:
              for item in raw.infolist():
                   entry = item.filename[len(prefix):]
                   if not entry or entry.endswith("/"):
                        continue
                   out.writestr(entry, raw.read(item))
         zip_bytes = buf.getvalue()
         #审核：根目录三件套必须在
         check_up=StarletteUploadFile(filename="check.zip",file=io.BytesIO(zip_bytes))
         await check_file_zip.Check_file_zip(check_up)
         #从skill.json拿元数据
         src=zipfile.ZipFile(io.BytesIO(zip_bytes))
         data=json.loads(src.read("skill.json"))
         result1=payload
         if result1 is None:
                             raise HTTPException(
                                 status_code=401,
                                 detail="token错误!"
                             )
         user_id=result1["id"]
         slug=data["name"]
         version =data["version"]
         category= data["category"]
         tags= data["tags"]
         summary=data["description"]
         readme_html=markdown.markdown(src.read("README.md").decode("utf-8"))

         upload=StarletteUploadFile(
              filename=f"{slug}.zip",
              file=io.BytesIO(zip_bytes)
         )
         name=data.get("displayName") or slug
         result=await self.repository.Re_Upload_Zip(upload_zip=upload,
                                                      name=name,
                                                      version=version,
                                                      owner_id=user_id,
                                                      category=category,
                                                      readme_html=readme_html,
                                                      summary=summary,
                                                      slug=slug,
                                                      tags=tags
                                                      )
         ak=r.headers.get("x-ratelimit-remaining")
         
         return {
              "message":"ok",
              "limit":ak 
         }
    #==============================================
    def Se_f_versions_id(self,slug:str,version:str|None=None):
          
          result1=self.repository.Re_f_newest_versions(slug=slug,version=version)
          if not result1:
               raise HTTPException(
                    status_code=404,
                    detail="未找到对应slug信息"
               )
          return result1
    #=========================从MinIO取待审zip，解压到MinIO审核区 review/{review_id}/ ==============================
    def Se_move_zip(self,
        payload:dict
        ):
         developer=payload["developer"]
         if developer!=1:
          raise HTTPException(
              status_code=401,
                   detail="权限不足，非管理员不可拉取待审文件"
                                       )
         result1=self.repository.Re_move_zip_1()

         moved, skipped, failed = [], [], []
         if not result1:
             return {"moved":0,"moved_ids":moved,"skipped":skipped,"failed":failed}
         for item in result1:
          review_id = f"{item['skill_id']}AS{item['version_id']}"
          prefix = f"review/{review_id}/"
          uploaded = []
          try:
           existing = next(db.minio_content.client.list_objects(
                 "skill-market",
                 prefix,
                 recursive=True
           ), None)
           if existing is not None:
                 skipped.append(review_id)
                 continue

           response = db.minio_content.client.get_object(
                 "skill-market",
                 item["storage_key"]
           )
           try:
                zip_bytes = response.read()
           finally:
                response.close()
                response.release_conn()

           with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as z:
              for info in z.infolist():
                if info.is_dir():
                     continue
                name = info.filename
                if name.startswith("/") or "\\" in name or ".." in Path(name).parts:
                     raise ValueError(f"压缩包内路径非法: {name}")
                data = z.read(info)
                key = prefix + name
                db.minio_content.client.put_object(
                     "skill-market",
                     key,
                     io.BytesIO(data),
                     length=len(data)
                )
                uploaded.append(key)

           self.repository.Re_move_zip_2(
            folder=review_id,
            owner_id=item["owner_id"],
        )
           moved.append(review_id)
          except Exception as e:
            for key in uploaded:
                 try:
                      db.minio_content.client.remove_object("skill-market", key)
                 except Exception:
                      pass
            print(f"处理 {review_id} 失败: {e}")
            failed.append({"review_id":review_id,"reason":str(e)})
         return {
             "moved":len(moved),
             "moved_ids":moved,
             "skipped":skipped,
             "failed":failed,
         }
        

          
    #===============================
    def Se_look_allfiles(self,
        payload:dict,
        folder:str
                      ):
         developer=payload["developer"]
         if developer!=1:
                       raise HTTPException(
                           status_code=401,
                          detail="权限不足，非管理员不读取待审文件"
                       )              
         prefix = f"review/{folder}/"
         try:
          objects = list(db.minio_content.client.list_objects(
                 "skill-market",
                 prefix,
                 recursive=True
          ))
         except (S3Error, Urllib3HTTPError) as e:
          app.core.exceptions.Ex_upload_file.Ex_storage_unavailable(
               f"对象存储服务不可用，MinIO 列出审核文件失败：{e}")
         names = [obj.object_name[len(prefix):] for obj in objects]
         if not names:
              raise HTTPException(
                   status_code=404,
                    detail="没有文件移动，可能是没有待审核文件"
              )
         nodes = {}
         for rel in names:
              parts = rel.split("/")
              for i in range(len(parts)-1):
                   d = "/".join(parts[:i+1])
                   nodes.setdefault(d, {
                        "name": parts[i],
                        "path": d,
                        "type": "directory"
                   })
              nodes[rel] = {
                   "name": parts[-1],
                   "path": rel,
                   "type": "file"
              }
         return [nodes[k] for k in sorted(nodes)]
    #=============================================
    def Se_get_all_files(self,
                         payload:dict
                         ):
                      developer=payload["developer"]
                      if developer!=1:
                         raise HTTPException(
                          status_code=401,
                         detail="权限不足，非管理员不可读取待审文件表")
                      result=self.repository.Re_get_all_files()
                      if not result:
                           return {"没有待审核文件，请进行拉取新的待审核文件"} 
                      return result
    #=============================给管理者看文本===================
    def Se_read_one_file(self,
                         payload:dict,
                         folder:str,
                         path:str
                         ):
         developer=payload["developer"]
         if developer!=1:
                     raise HTTPException(
                                              status_code=401,
                                            detail="权限不足，非管理员不可审核文件")
         if not path or path.startswith("/") or "\\" in path or ".." in Path(path).parts:
           raise HTTPException(403, "非法路径")
         key = f"review/{folder}/{path}"
         try:
          response = db.minio_content.client.get_object("skill-market", key)
         except S3Error as e:
          if e.code in ("NoSuchKey","NoSuchObject"):
                raise HTTPException(404, "文件不存在")
          app.core.exceptions.Ex_upload_file.Ex_storage_unavailable(
                f"对象存储读取失败（{e.code}）：{e.message}")
         except Urllib3HTTPError as e:
          app.core.exceptions.Ex_upload_file.Ex_storage_unavailable(
                f"对象存储服务不可用，MinIO 读取失败：{e}")
         try:
           raw = response.read()
         finally:
           response.close()
           response.release_conn()
         try:
           content = raw.decode("utf-8")
         except UnicodeDecodeError:
          raise HTTPException(415, "不支持读取该文件格式")
         return {
        "filename": Path(path).name,
        "content": content
    }
   #===========================给结果
    def Se_after_look_files(self,
                            payload:dict,
                            folder:str,
                            after:bool
                            ):
        developer=payload["developer"]
        if developer!=1:
                               raise HTTPException(
                                     status_code=401,
                                   detail="权限不足，非管理员不可审核文件")
        return self.repository.Re_after_look_files(folder=folder,after=after)
    #===========================评分
    def Se_rating(self,
                  payload:dict,
                  skill_id:int,
                  rate:float):
          if payload is None:
                     raise HTTPException(
                     status_code=401,
                    detail="token错误!游客不支持评分"
                            )
          user_id=payload["id"]
          return self.repository.Re_rate(user_id=user_id,skill_id=skill_id,rate=rate)
    #========================能评分的=============
    def Se_get_user_can_rate(
              self,
              payload:dict
    ):
         if payload is None:
                              raise HTTPException(
                              status_code=401,
                             detail="token错误!游客不支持评分"
                                     )
         user_id=payload["id"]
         return self.repository.Re_get_user_can_rate(user_id=user_id)
    #========================我评过分/可评分列表=============
    def Se_get_user_rate_list(self,
                              payload:dict):
         if payload is None:
                              raise HTTPException(
                              status_code=401,
                             detail="token错误!请先登录"
                                     )
         return {"message":"我的评分列表",
                 "items":self.repository.Re_get_user_rate_list(user_id=payload["id"])}
    #========================我下载过的skill及版本=============
    def Se_get_user_download_list(self,
                                  payload:dict):
         if payload is None:
                              raise HTTPException(
                              status_code=401,
                             detail="token错误!请先登录"
                                     )
         return {"message":"我的下载列表",
                 "items":self.repository.Re_get_user_download_list(user_id=payload["id"])}
         
         
    
    


                  
         

         
         

              