import os

import requests
from fastapi import HTTPException


DEFAULT_BASE_URL = "https://api.deepseek.com"
DEFAULT_MODEL = "deepseek-flash"


def ensure_configured() -> str:
    api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="AI 推荐还没配置：缺少 DEEPSEEK_API_KEY")
    return api_key


def chat_completion(messages: list[dict], max_tokens: int = 1200) -> dict:
    api_key = ensure_configured()
    base_url = os.getenv("DEEPSEEK_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    model = os.getenv("DEEPSEEK_MODEL", DEFAULT_MODEL)
    try:
        response = requests.post(
            f"{base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "messages": messages,
                "thinking": {"type": "disabled"},
                "temperature": 0.2,
                "max_tokens": max_tokens,
                "response_format": {"type": "json_object"},
            },
            timeout=30,
        )
    except requests.RequestException as e:
        print(f"DeepSeek 请求失败: {type(e).__name__}")
        raise HTTPException(status_code=502, detail="AI 服务暂时连不上，稍后再试")
    if response.status_code != 200:
        print(f"DeepSeek 返回非 200: {response.status_code}")
        raise HTTPException(status_code=502, detail="AI 服务返回异常，稍后再试")
    try:
        return response.json()
    except ValueError:
        print("DeepSeek 返回内容不是 JSON")
        raise HTTPException(status_code=502, detail="AI 返回内容解析失败，稍后再试")
