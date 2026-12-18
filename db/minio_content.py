

import os#读取env

from dotenv import load_dotenv #拿到env
from minio import Minio #Minio的pythonSDK

load_dotenv()

BUCKET = os.getenv("MINIO_BUCKET")#skill 用的桶
BUCKET_DAILY = os.getenv("MINIO_BUCKET_DAILY", "daily-reports")#每日一报单独的桶

client = Minio(
    os.getenv("MINIO_ENDPOINT"),#服务器地址
    access_key=os.getenv("MINIO_ACCESS_KEY"),#用户名
    secret_key=os.getenv("MINIO_SECRET_KEY"),#用户密码
    secure=os.getenv("MINIO_SECURE", "false").lower() == "true",#这个就是关于是否1用http还是https
)

