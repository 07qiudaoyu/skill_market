
from app.core.exceptions import Ex_upload_file
from validator import check_file_zip,check_files,update_skill
from fastapi import UploadFile
from zipfile import ZipFile
from fastapi import HTTPException
import pymysql
from decimal import Decimal,ROUND_HALF_UP
import db.minio_content
from minio.error import S3Error
from urllib3.exceptions import HTTPError as Urllib3HTTPError
from pathlib import Path
MAX_file_zip=52428800#也就是50MB的内存大小，这个是为解压的文件
class SkillsRepository:
    def __init__(self, conn):
        self.conn = conn

    def select_skills_re(self, q: str | None = None,
                     category: str | None = None,
                     tags: str | None = None,
                     sort: str = "newest",
                     page: int = 1,
                     size: int = 10):
        cursor = self.conn.cursor()
        condition=[]
        params=[]
        tags=tags.split(",") if tags else []#"a,b,c"-->"a","b","c"
        if q:    #用户输入自己想要找到的东西
                    condition.append("(s.display_name like %s or s.summary like %s)")
                    params.extend([f"%{q}%",f"%{q}%"])#一次行放多个
        if category:
                    condition.append("c.slug =%s")
                    params.append(category)#一次行放一个
        if tags:
                    ak=",".join(["%s"]*len(tags))#"%s","%s","%s"-->"%s,%s,%s"
                    #我的tags时str形式的输入，不是list，不要与schemas文本规范作用混淆了
                    condition.append(f"""
        s.id in(select skill_id from skill_tags st
        join tags t on st.tag_id=t.id
        where t.slug in ({ak})
        group by skill_id
        having count(distinct t.slug)=%s
        )
        """)#ak时先确保slug找到，而后的having是确保数量，也就是都找到
                    params.extend(tags)
                    params.append(len(tags))
        condition.append("s.status=1")
        where_sql=" where " + " and ".join(condition)
        sort_map={
                        "newest":"s.created_at desc",
                        "downloads":"s.download_count desc",
                        "rating":"s.rating_avg desc"
                    }
        order_by = sort_map.get(sort, "s.created_at DESC")
        offset = (page - 1) * size
        params.append(size)
        params.append(offset)
        
                
        sql = f"""
        SELECT
        
            s.public_id, s.slug, s.display_name, s.summary,
            s.download_count, s.rating_avg, s.created_at,
            c.name AS category_name,
            GROUP_CONCAT(t.name) AS tag_names
        FROM skills s
        LEFT JOIN categories c ON s.category_id = c.id
        LEFT JOIN skill_tags st ON s.id = st.skill_id
        LEFT JOIN tags t ON st.tag_id = t.id
        
        {where_sql}
        
        GROUP BY s.id
        order by {order_by}
        LIMIT %s offset %s
        """
        cursor.execute(sql, tuple(params))
        result=cursor.fetchall()
        sql1=f"""
SELECT
        
           COUNT(DISTINCT s.id)
        FROM skills s
        LEFT JOIN categories c ON s.category_id = c.id
        LEFT JOIN skill_tags st ON s.id = st.skill_id
        LEFT JOIN tags t ON st.tag_id = t.id
        
        {where_sql}
       

"""
        cursor.execute(sql1,tuple(params[:-2]))
        result1=cursor.fetchone()
        
        # 把 tag_names 字符串转成列表,也就是我们这个tags
        
        for row in result:
            if row["tag_names"]:
                row["tags"] = row["tag_names"].split(",")
            else:
                row["tags"] = []
            del row["tag_names"]
        
        return {"result":result,"result1":result1["COUNT(DISTINCT s.id)"]}
    #===========================================
    def Find_skill_versions(self,public_id:str):
            cursor=self.conn.cursor()
            try:
                sql="""
select
            skills.display_name AS skill_name,
            jne.name AS founder_name,
            sv.id,
            sv.skill_id,
            sv.version,
            sv.size_bytes,
            sv.extract_file_bytes,
            sv.file_name,
            sv.created_at
 from skills
left join join_and_enter jne on jne.id=skills.owner_id
inner join skill_versions sv on sv.skill_id=skills.id
where skills.public_id=%s
and sv.status=1
and skills.status=1
order by sv.created_at desc
"""
                cursor.execute(sql,(public_id,))
                result=cursor.fetchall()
                return result
            finally:
                   cursor.close()
#================================================================
    def Re_Find_Zip(self,skill_versions_id:int):
           cursor=self.conn.cursor()
           try:
                  sql="""
select storage_key from skill_versions where id=%s and status =1
"""                
                  cursor.execute(sql,(skill_versions_id))
                  result=cursor.fetchone()
                  return result
           finally:
                  cursor.close()
#=================================================================
    def Re_Uerts_download(self,
                          user_id:int,
                          skill_versions_id:int)->int:
           cursor=self.conn.cursor()
           try:
                 sql_3="""
select skill_id from skill_versions where id=%s and status=1
"""
                 cursor.execute(sql_3,(skill_versions_id,))
                 result1=cursor.fetchone()
                 if not result1:
                        raise HTTPException(status_code=404,detail="版本不存在或未发布")
                 skill_id=result1["skill_id"]
                 #先锁住这个skill的行:同一skill的并发下载在这里排队,
                 #后面的"是否首次下载"才不会两个事务同时读到没有
                 cursor.execute("select id from skills where id=%s for update",(skill_id,))
                 #判断这个用户有没有下载过这个skill的任何版本,必须在插入明细之前查
                 cursor.execute("""
select 1 from users_download where user_id=%s and skill_id=%s limit 1
""",(user_id,skill_id))
                 first_skill=cursor.fetchone() is None
                 #版本明细每次都记:唯一键是(version_id,user_id),重复下同一版本不会多行
                 sql="""
                 insert ignore into users_download(user_id,version_id,skill_id)
                 values(%s,%s,%s)
                 """
                 cursor.execute(sql,(user_id,skill_versions_id,skill_id,))
                 ak=cursor.rowcount
                 if first_skill:
                       #只有这个用户第一次下载这个skill才算一次下载量
                       sql2="""
update skills set download_count=download_count+1 where id=%s
"""
                       cursor.execute(sql2,(skill_id,))
                       #评分按整个skill记,一人一行;下新版本不再碰rating表
                       sql_4="""
insert ignore into rating(user_id,skill_id)
values(%s,%s)
"""
                       cursor.execute(sql_4,(user_id,skill_id,))
                 self.conn.commit()
                 return ak
           finally:
                 cursor.close()#两个函数放在一起，就不怕一个函数响应，一个函数没响应的问题了
      #=======================================================
      
           
             
           
           
               
               
#=========================================================================
    async def Re_Upload_Zip(self,
                      upload_zip:UploadFile,
                      name:str,
        tags:list[str],
        category:str,
        version: str,
        owner_id:int,#在service里进行token解码
        readme_html: str,
        summary: str,
        slug:str
        ):
           cursor=None
           try:
            cursor=self.conn.cursor()
           #1.先对文件进行审核在搞数据库的写入
            result1=await check_file_zip.Check_file_zip(upload_zip)#处理了内存，file是否缺失等问题
           #2.处理解压后的审核工作
            file_content = result1["file_content"]
            await check_files.Check_Files(file_content=file_content,
                      tags=tags,
                      category=category,
                        version=version,
                        summary=summary,
                        slug=slug)
           #1和2都通过的话，我们开始写insert
            
            sql1="""
select * from skills where slug=%s
"""
            cursor.execute(sql1,(slug,))
            result=cursor.fetchone()
            if not result:#没人发布过
                  sql6="""
                  select id from categories where slug=%s
                  """
                  cursor.execute(sql6,(category,))
                  result6=cursor.fetchone()
                  if not result6:#分类不存在时result6为None,直接取["id"]会TypeError
                        raise HTTPException(status_code=400,detail="分类不存在")
                  sql2="""
insert into skills(slug,public_id,display_name,owner_id,summary,readme_html,category_id)values(%s,%s,%s,%s,%s,%s,%s)
"""
                  
                  temp_public=f"tmp-{slug}"#public_id先占位:不能写死1,第二个技能会撞唯一键uk_public_id
                  cursor.execute(sql2,(slug,temp_public,name,owner_id,summary,readme_html,result6["id"]))
                  new_id=cursor.lastrowid#刚插入那行的自增id,取代原来select回查的sql3
                  uuid=f"uuid-{new_id}"
                  cursor.execute("update skills set public_id=%s where id=%s",(uuid,new_id))
                  storage_key=f"skills/{uuid}/{version}/{slug}_v{version}.zip"
                  sql4="""
insert into skill_versions(skill_id,version,size_bytes,extract_file_bytes,file_name,storage_key)
values(%s,%s,%s,%s,%s,%s)
"""
                  file_name=f"{slug}_v{version}.zip"
                  cursor.execute(sql4,(new_id,version,result1["zip_size"],
                  result1["uncompressed_size"],file_name,storage_key,))
                  new_version_id=cursor.lastrowid#skill_versions的自增id,取代回查的sql5
                  placeholders = ",".join(["%s"] * len(tags))
                  sql7=f"""
select id from tags where slug in ({placeholders})
"""
                  cursor.execute(sql7,tags)
                  result7=cursor.fetchall()
                  for tagId in result7:
                         cursor.execute("insert into skill_tags(skill_id,tag_id)values(%s,%s)", (new_id,tagId["id"],))
                       
                  sql8="""
update skills set latest_version_id=%s where slug=%s
"""
                  cursor.execute(sql8,(new_version_id,slug,))
            else:
                  if owner_id!=result["owner_id"]:#错误
                         Ex_upload_file.Ex_user_ids()
                  #更新版本
                  uuid=f"uuid-{result['id']}"
                  storage_key=f"skills/{uuid}/{version}/{slug}_v{version}.zip"
                  sql9="""
                  insert into skill_versions(skill_id,version,size_bytes,extract_file_bytes,file_name,storage_key)
                  values(%s,%s,%s,%s,%s,%s)
                  """
                  file_name=f"{slug}_v{version}.zip"
                  cursor.execute(sql9,(result["id"],version,result1["zip_size"],
                  result1["uncompressed_size"],file_name,storage_key,))
                  #new_version_id=cursor.lastrowid#同if分支,取代回查的sql10
                 # sql11="""
#update skills set latest_version_id=%s where id=%s
#"""
                 # cursor.execute(sql11,(new_version_id,result["id"],))
            
                 
             
            MINIO_filepath=f"skills/{uuid}/{version}/{file_name}"
            db.minio_content.client.put_object(
                  "skill-market",
                  MINIO_filepath,
                  upload_zip.file,
                  length=-1,
                  part_size=10 * 1024 * 1024,
            )
            self.conn.commit()
           except HTTPException:
               self.conn.rollback()
               raise
           except (S3Error, Urllib3HTTPError) as e:
               self.conn.rollback()
               Ex_upload_file.Ex_storage_unavailable(f"对象存储服务不可用，MinIO 写入失败：{e}")
           except pymysql.err.IntegrityError as e:
               self.conn.rollback()
               Ex_upload_file.Ex_db_conflict(f"数据冲突，{slug} {version} 可能已存在：{e}")
           except pymysql.MySQLError as e:
               self.conn.rollback()
               Ex_upload_file.Ex_insert_zip(f"数据库写入失败：{e}")
           except Exception as e:
               self.conn.rollback()
               Ex_upload_file.Ex_insert_zip(f"上传处理失败：{e}")
           finally:
               if cursor:
                   cursor.close()
           return {
                        "storage_key":storage_key,
                        "file_name": file_name,
                        "file_content":file_content,
                        "uuid":uuid,
                        "version":version
                 }


     
#====================================================================
    def Re_skill_detail(self,public_id:str):#技能详情页：只返回已发布的技能
          cursor=self.conn.cursor()
          try:
                sql="""
select
    s.public_id, s.slug, s.display_name, s.summary, s.readme_html,
    s.download_count, s.rating_avg, s.rating_count, s.created_at,
    c.name as category_name, c.slug as category_slug,
    jne.name as owner_name,
    GROUP_CONCAT(t.name) as tag_names
from skills s
left join categories c on c.id = s.category_id
left join join_and_enter jne on jne.id = s.owner_id
left join skill_tags st on st.skill_id = s.id
left join tags t on t.id = st.tag_id
where s.public_id=%s and s.status=1
group by s.id
"""
                cursor.execute(sql,(public_id,))
                result=cursor.fetchone()
                if not result:
                      return None
                result["tags"]=result["tag_names"].split(",") if result["tag_names"] else []
                del result["tag_names"]
                return result
          finally:
                cursor.close()
#====================================================================
    def Re_All_Tags(self):###用接口进行tags的所有返回
          cursor=self.conn.cursor()
          try:
              sql="""
select * from tags
"""
              cursor.execute(sql)
              result=cursor.fetchall()
              return result#name给前端，slug给后端
          finally:
                cursor.close()
#====================================================================
    def Re_All_categories(self):###用接口进行categories的所有返回
          cursor=self.conn.cursor()
          try:
              sql="""
select id,name,slug from categories
"""
              cursor.execute(sql)
              result=cursor.fetchall()
              return result#name给前端，slug给后端
          finally:
                cursor.close()
#===================================================================
    def Re_f_skill_versions_g_uuid(self,skill_versions_id:int):#这个接口开发，是为了cli会返回uuid设计，挂在dl接口的header上
          cursor=self.conn.cursor()
          try:
                sql="""
select skill_id from skill_versions where id=%s
"""
                cursor.execute(sql,(skill_versions_id,))
                result=cursor.fetchone()
                id=result["skill_id"]
                sql1="""
select public_id from skills where id=%s
"""
                cursor.execute(sql1,(id,))
                result_1=cursor.fetchone()
                uuid=result_1["public_id"]
                return uuid
          finally:
                cursor.close()
    #==================cli服务==================================
    def Re_f_newest_versions(self,slug:str,version:str|None=None):
          cursor=self.conn.cursor()
          try:
                if  version is None:
                      sql="""
select latest_version_id from skills where slug=%s

"""
                      cursor.execute(sql,(slug,))
                      result=cursor.fetchone()
                      if not result:#slug 不存在,交给 service 层报 404,不要直接下标导致 500
                            return None
                      skill_versions_id=result["latest_version_id"]
                else:
                      sql="""
select id from skill_versions where skill_id in(select id from skills where slug =%s) and version =%s

"""
                      cursor.execute(sql,(slug,version,))
                      result=cursor.fetchone()
                      if not result:#该版本不存在,交给 service 层报 404,不要直接下标导致 500
                            return None
                      skill_versions_id=result["id"]
                return skill_versions_id
                
          finally:
                      cursor.close()
  #======================拿到待审核的key================================
  #返回待审核的storage_key,skill_id,id
    def Re_move_zip_1(self):
          cursor=self.conn.cursor()
          try:
                sql="""
select  skill_id,skill_versions.id AS version_id
,s.owner_id AS owner_id,skill_versions.storage_key AS storage_key from skill_versions
left join skills s on s.id = skill_versions.skill_id
where skill_versions.status=0
"""             
                cursor.execute(sql)
                result=cursor.fetchall()
                return result
          finally:
                cursor.close()   
    def Re_move_zip_2(self,folder:str,owner_id:int):#进行写入look_
          cursor=self.conn.cursor()
          try:
                sql="""
insert IGNORE into look_all_files(folder,owner_id)values(%s,%s)
"""
                cursor.execute(sql,(folder,owner_id,))
                self.conn.commit()
                return cursor.rowcount
          except Exception as e:
                self.conn.rollback()
                raise HTTPException(
                   status_code=500,
                  detail="请先审核完上次移动完的，在进行入库"
             )
          finally:
                 cursor.close()
#======================返回所有待审核的folder==========
    def Re_get_all_files(self):
          cursor=self.conn.cursor()
          try:
                sql="""
select folder from look_all_files where status=0
"""
                cursor.execute(sql)
                return cursor.fetchall()
          except Exception as e:
                raise HTTPException(
                                   status_code=500,
                                  detail="读取失败"
                             )
                
          finally:
                cursor.close()
#=======================read后给出审核结果=======================
    def _get_review_text(self,folder:str,name:str)->str:
          return (Path("look") / folder / name).read_text(encoding="utf-8")
    def Re_after_look_files(self,folder:str,after:bool):
          cursor=self.conn.cursor()
          skill_id,skill_versions_id=folder.split("AS")
          storage_key=None
          if after==False:
                #不同意的，看是不是skills发布过的，发布的就把信息返回去？
                try:
                  sql1="""
select status from skills where id=%s    
     """
                  cursor.execute(sql1,(skill_id,))
                  result=cursor.fetchone()
                  s_status=result["status"]
                  if s_status==0:#没发布过,将skills表的和skill_versions表进行修改为不通过,发布过的，就只删除skill_versions
                       
                              sql2_1="""
delete from skills
where id=%s
"""
#直接删除，保留slug给他人使用
                              cursor.execute(sql2_1,(skill_id,))
                  sql2_2="""
                  select storage_key from skill_versions where id =%s
"""
                  cursor.execute(sql2_2,(skill_versions_id,))
                  one=cursor.fetchone()
                  storage_key=one["storage_key"] if one else None
                  sql2_3="""
delete from skill_versions
where id =%s
"""
                  cursor.execute(sql2_3,(skill_versions_id,))
                  
                except Exception as e:
                      self.conn.rollback()#没上干净，就不删
                      raise HTTPException(
                            status_code=500,
                            detail=f"删除相应数据库失败:{e}"
                      )
                
          else:#同意的话，要对skills进行大修改，skill_versions就进行改写status
            try:
                 sql3_1="""
update  skill_versions
set status=1
where id=%s
"""
                 cursor.execute(sql3_1,(skill_versions_id,))
                 sql3_2="""
select status from skills where id=%s    
"""
                 cursor.execute(sql3_2,(skill_id,))
                 result=cursor.fetchone()
                 s_status=result["status"]
                 skill_json_text=self._get_review_text(folder,"skill.json")
                 readme_text=self._get_review_text(folder,"README.md")
                 result_ok=update_skill.Update_skill(skill_json_text, readme_text)
             
                 readme_html=result_ok["readme_html"]
                 description=result_ok["description"]
                 display_name=result_ok["display_name"]
                
                 tags=result_ok["tags"]
                 category=result_ok["category"] 
                     
                 
                 if s_status==0:#没发布过,就不用进行skill_tags表的修改
                       sql4_1="""
update  skills
set status=1
where id=%s
"""
                       cursor.execute(sql4_1,(skill_id,))
                       sql4_2="""
                             update  skill_versions
                             set status=1
                             where id=%s
                             """
                       cursor.execute(sql4_2,(skill_versions_id,))
                      
                       
                       
                 else:
                       sql4_3="""
select id from categories where slug=%s
"""
                       cursor.execute(sql4_3,(category,))
                       oss=cursor.fetchone()
                       category_id=oss["id"]

                       sql4_4="""
update  skills
set  display_name=%s , summary=%s , readme_html=%s 
,  latest_version_id=%s , category_id=%s
where id=%s
"""
                       cursor.execute(sql4_4,(display_name,description,readme_html,skill_versions_id,category_id,skill_id,))
                       #现在在进行维护skill_tags表格，我的思想是直接同一个skill_id全删除，在重新入写
                       sql4_5="""
delete from skill_tags
where skill_id=%s
"""
                       cursor.execute(sql4_5,(skill_id,))
                       for tag in tags:
                             sql4_6="""
select id from tags where slug=%s
"""
                             cursor.execute(sql4_6,(tag,))
                             osss=cursor.fetchone()
                             tag_id=osss["id"]
                             sql4_7="""
insert into skill_tags(skill_id,tag_id)values(%s,%s)
"""
                             cursor.execute(sql4_7,(skill_id,tag_id,))
                 sql4_2="""
            update  skill_versions
            set status=1
            where id=%s
            """
                 cursor.execute(sql4_2,(skill_versions_id,))
            except HTTPException:
                                  self.conn.rollback()
                                  raise
            except (S3Error, Urllib3HTTPError) as e:
                                  self.conn.rollback()
                                  Ex_upload_file.Ex_storage_unavailable(
                                        f"对象存储服务不可用，读取审核文件失败：{e}")
            except Exception as e:
                                  self.conn.rollback()
                                  raise HTTPException(
                                        status_code=500,
                                        detail=f"更新数据库失败:{e}"
                                  )
          try:
                sql8="""
delete from look_all_files
where folder=%s
"""
                cursor.execute(sql8,(folder,))
                self.conn.commit()#审核结果先落定,后面删目录失败也不能把这里回滚掉
          except Exception as e:
                self.conn.rollback()
                raise HTTPException(
                                                        status_code=500,
                                                        detail=f"更新数据库失败:{e}"
                                                  )
          try:
                if not after and storage_key:
                      db.minio_content.client.remove_object("skill-market", storage_key)
                prefix=f"review/{folder}/"
                names=[obj.object_name for obj in db.minio_content.client.list_objects(
                      "skill-market", prefix, recursive=True
                )]
                for name in names:
                      db.minio_content.client.remove_object("skill-market", name)
          except (S3Error, Urllib3HTTPError) as e:
                print(f"清理 {folder} 审核文件失败: {e}")
          cursor.close()
          return{"更新数据库成功"}
#================================评分接口写入======================
    def Re_rate(self,user_id:int,skill_id:int,rate:float):
          cursor=self.conn.cursor()
          try:
                rate=Decimal(str(rate))
                if not rate.is_finite() or rate<0 or rate>9.9:
                      raise HTTPException(
                            status_code=400,
                            detail="评分必须在 0.0 到 9.9 之间"
                      )
                #锁住技能行：同一技能的并发评分在这里排队，顺便挡掉未发布/不存在的技能
                sql1_2="""
select rating_count,rating_avg,rate_sum from skills where id=%s and status=1 for update
"""
                cursor.execute(sql1_2,(skill_id,))
                result1_2=cursor.fetchone()
                if not result1_2:
                      raise HTTPException(
                            status_code=404,
                            detail="该技能不存在或尚未发布"
                      )
                #资格以 users_download 为准：下载过这个skill的任一版本就能评
                cursor.execute("""
select 1 from users_download where user_id=%s and skill_id=%s limit 1
""",(user_id,skill_id))
                if cursor.fetchone() is None:
                      raise HTTPException(
                            status_code=403,
                            detail="请先下载这个技能，再评分"
                      )
                #历史数据可能只有下载记录、没有评分行，这里补一行，保证后面的update能命中
                cursor.execute("""
insert ignore into rating(user_id,skill_id)
values(%s,%s)
""",(user_id,skill_id))
                cursor.execute("""
select status,rate from rating where user_id=%s and skill_id=%s
""",(user_id,skill_id))
                result1_1=cursor.fetchone()
                status=result1_1["status"]
                rating_count=int(result1_2["rating_count"])
                rating_avg=Decimal(result1_2["rating_avg"])
                rate_sum=Decimal(result1_2["rate_sum"])
                rate_old=Decimal(result1_1["rate"])
                if status==1 and rating_count>0:
                      #评过：总数不变，把旧分换成新分
                      rate_sum=rate_sum-rate_old+rate
                      rating_avg=(rate_sum)/rating_count
                      
                else:
                      #第一次评：总数加一，rating行标成已评
                      rating_count=rating_count+1
                      rate_sum=rate_sum+rate
                      rating_avg=(rate_sum)/rating_count
                      cursor.execute("""
update rating set status=1 where user_id=%s and skill_id=%s
""",(user_id,skill_id))
                #列是decimal(2,1)，统一四舍五入到一位，返回给前端的和落库的一致
                rating_avg=rating_avg.quantize(Decimal("0.1"),rounding=ROUND_HALF_UP)
                cursor.execute("""
update rating set rate=%s where user_id=%s and skill_id=%s
""",(rate,user_id,skill_id))
                cursor.execute("""
update skills set rating_count=%s,rating_avg=%s,rate_sum=%s where id=%s
""",(rating_count,rating_avg,rate_sum,skill_id))
                self.conn.commit()
                return {"message":"评分成功",
                        "rating_avg":float(rating_avg),
                        "rating_count":rating_count}
          except HTTPException:
                self.conn.rollback()
                raise
          except pymysql.MySQLError:
                self.conn.rollback()
                raise HTTPException(
                      status_code=500,
                      detail="评分更新错误"
                )
          finally:
                cursor.close()
#====================================================================
    def Re_get_user_can_rate(self,user_id:int):#评分卡回显：该用户全部评分行,status=0可评分/1已评分
          cursor=self.conn.cursor()
          try:
                sql="""
select
    r.skill_id,
    s.display_name as skill_name,
    r.rate,
    r.status
from rating r
join skills s on s.id=r.skill_id and s.status=1
where r.user_id=%s
order by r.id desc
"""
                cursor.execute(sql,(user_id,))
                return cursor.fetchall()
          finally:
                cursor.close()
#====================================================================
    def Re_get_user_rate_list(self,user_id:int):#我的评分：只取已评分的行
          cursor=self.conn.cursor()
          try:
                sql="""
select
    s.id as skill_id,
    s.public_id,
    s.slug,
    s.display_name,
    s.summary,
    c.name as category_name,
    r.rate as my_rate,
    s.rating_avg,
    s.rating_count
from rating r
join skills s on s.id=r.skill_id and s.status=1
left join categories c on c.id=s.category_id
where r.user_id=%s and r.status=1
order by r.id desc
"""
                cursor.execute(sql,(user_id,))
                return cursor.fetchall()
          finally:
                cursor.close()
#====================================================================
    def Re_get_user_download_list(self,user_id:int):#我的下载：按技能聚合,一个技能一行
          cursor=self.conn.cursor()
          try:
                sql="""
select
    s.id as skill_id,
    s.public_id,
    s.slug,
    s.display_name,
    s.summary,
    c.name as category_name,
    count(distinct ud.version_id) as version_count,
    substring_index(group_concat(sv.version order by ud.id desc),',',1) as last_version,
    coalesce(max(r.status),0) as rating_status,
    max(case when r.status=1 then r.rate end) as my_rate,
    s.rating_avg,
    s.rating_count
from users_download ud
join skills s on s.id=ud.skill_id and s.status=1
join skill_versions sv on sv.id=ud.version_id
left join categories c on c.id=s.category_id
left join rating r on r.user_id=%s and r.skill_id=s.id
where ud.user_id=%s
group by s.id
order by max(ud.id) desc
"""
                cursor.execute(sql,(user_id,user_id))
                return cursor.fetchall()
          finally:
                cursor.close()

#==============================
    def Re_get_all_users_count(self):
          cursor=self.conn.cursor()
          try:
                sql="""
select count(*) from join_and_enter
"""
                cursor.execute(sql)
                result=cursor.fetchone()
                count=result["count(*)"]
          except pymysql.MySQLError:
                raise HTTPException(
                      status_code=500,
                      detail="用户数量返回失败"
                )
          finally:
                cursor.close()
          if count<0:
                          raise HTTPException(
                                status_code=500,
                                detail="返回数据错误"
                          )
          return count
       

            
    