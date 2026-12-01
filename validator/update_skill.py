from zipfile import ZipFile
from fastapi import UploadFile
from io import BytesIO
import json
import yaml
async def Update_skill(
zip_path:str
):
    