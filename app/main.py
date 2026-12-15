import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from api.router import api_router  # 使用完整路径

load_dotenv()


class RevalidatingStaticFiles(StaticFiles):
    """
    前端文件名没有内容哈希，默认响应不带 Cache-Control 时，
    浏览器会按 Last-Modified 推算启发式新鲜期，直接吃旧页面旧脚本。
    统一回 no-cache：每次带 ETag 回源校验，未变则 304，既不吃旧版本也不费带宽。
    """

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code in (200, 304):
            response.headers["Cache-Control"] = "no-cache"
        return response


# 生产环境默认关闭接口文档；需要看时在 .env 里设 API_DOCS=true
_DOCS = os.getenv("API_DOCS", "false").lower() == "true"

app = FastAPI(
    title="Skill Market API",
    docs_url="/docs" if _DOCS else None,
    redoc_url="/redoc" if _DOCS else None,
    openapi_url="/openapi.json" if _DOCS else None,
)


app.include_router(api_router)

# 前端静态页：挂在根路径，与 /api/v1 同源，页面里的 fetch 即可直接调接口
web_dir = Path(__file__).resolve().parent.parent / "web"
if web_dir.is_dir():
    app.mount("/", RevalidatingStaticFiles(directory=web_dir, html=True), name="web")

