#异常代码的文件处理
from fastapi import HTTPException
#用户上传skills，slug已被使用处理
class Ex_upload_file:
   def Ex_Upload_slug_repeat():
       raise HTTPException(
                status_code=404,
                detail="该slug已被建立,请重新换一个"
            )
   def Ex_Upload_size_fileNO():
       raise HTTPException(
           status_code=413,
           detail="上传zip文件过大"
       )
   def Ex_lack_json():
       raise HTTPException(
                  status_code=400,
                  detail="上传zip文件，缺少skill.json"
              )
   def Ex_lack_md():
       raise HTTPException(
                         status_code=400,
                         detail="上传zip文件，缺少SKILL.md"
                     )
   def Ex_lack_read():
       raise HTTPException(
                         status_code=400,
                         detail="上传zip文件，缺少README.md"
                     )
   def Ex_invalid_zip():
       raise HTTPException(
                         status_code=400,
                         detail="上传文件不是有效的zip压缩包"
                     )
   def Ex_invalid_json():
       raise HTTPException(
                         status_code=400,
                         detail="上传zip文件，skill.json不是合法JSON或缺少必要字段"
                     )
   def Ex_really_zip():
       raise HTTPException(
                                status_code=413,
                                detail="上传zip文件，zip解压内存过大"
                            )
   def Ex_really_json():
       raise HTTPException(
           status_code=400,
         detail="上传zip文件，skill.json数据与上传审核不通过"
       )
   def Ex_invalid_encoding():
       raise HTTPException(
                  status_code=400,
                detail="上传zip文件，SKILL.md文件要可转化为utf-8"
              )
   def Ex_invalid_skill():
       raise HTTPException(
                         status_code=400,
                       detail="上传zip文件，SKILL.md的name/description必须与skill.json完全一致"
                     )
   def Ex_really_skill():
       raise HTTPException(
                                       status_code=413,
                                       detail="上传zip文件,description或name过长"
                                   )
   def Ex_user_ids():
       raise HTTPException(
           status_code=400,
           detail="该slug已被其他用户使用"
       )
   def Ex_insert_zip(detail="数据库写入失败"):
       raise HTTPException(
                  status_code=500,
                  detail=detail
              )
   def Ex_db_conflict(detail="数据冲突，该版本可能已存在"):
       raise HTTPException(
                  status_code=409,
                  detail=detail
              )
   def Ex_storage_unavailable(detail="对象存储服务不可用"):
       raise HTTPException(
                  status_code=503,
                  detail=detail
              )
class Ex_GitHUb_main:
   def Ex_GitHub_status_code(code:int):
       if code==404:
                     raise HTTPException(
                          status_code=404,
                          detail="地址错误，没找到"
                     )
       if code==403:
                     raise HTTPException(
                          status_code=403,
                          detail="请求过多，已被限流"
                     )
       if code!=200:
                     raise HTTPException(
                          status_code=500,
                          detail="请求失败"
                     )
   def EX_GitHub_main_error_1():
       raise HTTPException(
           status_code=400,
           detail="文件目录中skill.json,SKILL.md,README.md,有缺失"
       )
   