from typing import Optional

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import check_token

Token = HTTPBearer(auto_error=False)


async def header_token(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(Token)
):
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="未登录，缺少token"
        )
    token = credentials.credentials
    payload = check_token(token)
    if not payload:
        raise HTTPException(
            status_code=401,
            detail="token错误，header出错"
        )
    return payload
