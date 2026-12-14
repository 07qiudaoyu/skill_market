from zipfile import ZipFile, BadZipFile
from io import BytesIO
import json
import yaml

from app.core.exceptions import Ex_upload_file
async def Check_Files(file_content:bytes,
                      tags:list[str],
                      category:str,
                        version: str,
                        summary: str,
                        slug:str):
    #纯校验:全部通过靠异常表达,正常结束即校验通过
    try:
        with ZipFile(BytesIO(file_content)) as zip_file:
            #和Check_file_zip同一口径:去掉"./"前缀后再匹配
            names = {n.removeprefix("./"): n for n in zip_file.namelist()}
            if "skill.json" not in names:
                Ex_upload_file.Ex_lack_json()
            if "SKILL.md" not in names:
                Ex_upload_file.Ex_lack_md()
            skill_json_bytes = zip_file.read(names["skill.json"])
            skill_md_bytes = zip_file.read(names["SKILL.md"])
    except BadZipFile:
        Ex_upload_file.Ex_invalid_zip()

    #skill_json元数据进行核对
    try:
        skill_json_data = json.loads(skill_json_bytes)
    except (json.JSONDecodeError, UnicodeDecodeError):
        Ex_upload_file.Ex_invalid_json()
    if not isinstance(skill_json_data, dict):
        Ex_upload_file.Ex_invalid_json()
    json_name = skill_json_data.get("name")
    json_tags = skill_json_data.get("tags")
    json_version = skill_json_data.get("version")
    json_category = skill_json_data.get("category")
    json_description = skill_json_data.get("description")
    if not isinstance(json_name, str) \
    or not isinstance(json_version, str) \
    or not isinstance(json_category, str) \
    or not isinstance(json_description, str) \
    or not isinstance(json_tags, list) \
    or not all(isinstance(t, str) for t in json_tags):
        Ex_upload_file.Ex_invalid_json()
    if slug != json_name \
    or sorted(tags) != sorted(json_tags) \
    or version != json_version \
    or category != json_category \
    or summary != json_description:
        Ex_upload_file.Ex_really_json()

    try:
        skill_md_data = skill_md_bytes.decode("utf-8")
    except UnicodeDecodeError:
        Ex_upload_file.Ex_invalid_encoding()#skill.md文件是否能传为utf-8

    parts = skill_md_data.split("---", 2)
    if len(parts) < 3 or parts[0].strip() != "":
        Ex_upload_file.Ex_invalid_skill()
    try:
        front_matter = yaml.safe_load(parts[1])
    except yaml.YAMLError:
        Ex_upload_file.Ex_invalid_skill()
    if not isinstance(front_matter, dict):
        Ex_upload_file.Ex_invalid_skill()
    md_name = front_matter.get("name")
    md_description = front_matter.get("description")
    if not isinstance(md_name, str) or not isinstance(md_description, str):
        Ex_upload_file.Ex_invalid_skill()
    if slug != md_name \
    or summary != md_description:
        Ex_upload_file.Ex_invalid_skill()#是否有name等且是否相同
    if not 1<=len(md_description)<=1024:
        Ex_upload_file.Ex_really_skill()
    if not 1 <= len(md_name) <= 64:
        Ex_upload_file.Ex_really_skill()
