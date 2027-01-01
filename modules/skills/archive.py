"""本地上传和 GitHub 导入共享的技能包规则。"""

import io
import os
import re
import stat
import zlib
from contextlib import contextmanager
from dataclasses import dataclass
from urllib.parse import quote, unquote, urlsplit
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

import requests
import yaml
from fastapi import HTTPException

MAX_ZIP_BYTES = 50 * 1024 * 1024
MAX_EXTRACTED_BYTES = 100 * 1024 * 1024
DEFAULT_VERSION = "1.0.0"


@dataclass(frozen=True)
class SkillPackage:
    slug: str
    version: str
    content: bytes
    extracted_size: int


def _metadata(content: bytes) -> tuple[str, str]:
    try:
        lines = content.decode("utf-8-sig").lstrip().splitlines()
        if not lines or lines[0].rstrip() != "---":
            raise HTTPException(400, "SKILL.md 缺少 YAML 文件头")
        end = next(i for i, line in enumerate(lines[1:], 1) if line.rstrip() == "---")
        data = yaml.safe_load("\n".join(lines[1:end]))
    except UnicodeDecodeError as exc:
        raise HTTPException(400, "SKILL.md 必须使用 UTF-8 编码") from exc
    except (StopIteration, yaml.YAMLError, RecursionError) as exc:
        raise HTTPException(400, "SKILL.md 的 YAML 文件头无效或缺少结束分隔符") from exc
    if not isinstance(data, dict):
        raise HTTPException(400, "SKILL.md 的文件头必须包含 name 和 description")

    slug = data.get("name")
    description = data.get("description")
    if not isinstance(slug, str) or not re.fullmatch(r"[a-z0-9-]{1,64}", slug):
        raise HTTPException(400, "name 只允许小写字母、数字和短横线，长度为 1–64")
    if not isinstance(description, str) or not description.strip() or len(description) > 1024:
        raise HTTPException(400, "description 必须为非空文本，最多 1024 个字符")

    metadata = data.get("metadata")
    version = data.get("version")
    if version is None and isinstance(metadata, dict):
        version = metadata.get("version")
    if version is None:
        version = DEFAULT_VERSION
    if type(version) in (int, float):
        version = str(version)
    if not isinstance(version, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._+-]{0,49}", version):
        raise HTTPException(400, "version 必须是有效的版本号，最多 50 个字符")
    return slug, version


def _members(archive: ZipFile) -> dict[str, ZipInfo]:
    files = {}
    size = 0
    for info in archive.infolist():
        name = info.filename.removeprefix("./")
        if not name and info.is_dir():
            continue
        if ("\\" in name or ":" in name or any(p in {"", ".", ".."} for p in name.rstrip("/").split("/"))
                or stat.S_ISLNK(info.external_attr >> 16)):
            raise HTTPException(400, "ZIP 包含无效路径或符号链接")
        if info.is_dir():
            continue
        if name in files or info.flag_bits & 1:
            raise HTTPException(400, "ZIP 包含重复路径或加密文件")
        size += info.file_size
        if size > MAX_EXTRACTED_BYTES:
            raise HTTPException(413, "ZIP 解压后不能超过 100 MiB")
        files[name] = info
    return files


@contextmanager
def open_package(content: bytes):
    if len(content) > MAX_ZIP_BYTES:
        raise HTTPException(413, "ZIP 大小不能超过 50 MiB")
    try:
        with ZipFile(io.BytesIO(content)) as archive:
            yield archive, _members(archive)
    except (BadZipFile, NotImplementedError, EOFError, zlib.error, UnicodeDecodeError) as exc:
        raise HTTPException(400, "无法读取 ZIP 文件") from exc


def parse_package(content: bytes, *, github_path: str | None = None) -> SkillPackage:
    with open_package(content) as (archive, files):
        prefix = ""
        # GitHub 的 zipball 固定有一层仓库目录。本地 ZIP 也允许一个外层目录。
        if github_path is not None or "SKILL.md" not in files:
            roots = {name.partition("/")[0] for name in files}
            if len(roots) == 1:
                prefix = roots.pop() + "/"
            if github_path:
                prefix += github_path + "/"
        selected = {name[len(prefix):]: info for name, info in files.items() if name.startswith(prefix)}
        if "SKILL.md" not in selected:
            raise HTTPException(400, "技能目录中缺少 SKILL.md，请选择单个技能目录")
        slug, version = _metadata(archive.read(selected["SKILL.md"]))
        if prefix:
            # 安装包的根目录必须直接包含 SKILL.md，保留所选目录下所有附属文件。
            buf = io.BytesIO()
            with ZipFile(buf, "w", ZIP_DEFLATED) as out:
                for name, info in selected.items():
                    out.writestr(name, archive.read(info))
            content = buf.getvalue()
            if len(content) > MAX_ZIP_BYTES:
                raise HTTPException(413, "技能包大小不能超过 50 MiB")
        elif archive.testzip() is not None:
            raise HTTPException(400, "ZIP 文件损坏")
        return SkillPackage(slug, version, content, sum(i.file_size for i in selected.values()))


def github_package(url: str) -> tuple[SkillPackage, str | None]:
    try:
        parsed = urlsplit(url)
    except ValueError as exc:
        raise HTTPException(400, "GitHub 地址无效") from exc
    match = re.fullmatch(
        r"/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:/tree/([^/]+)(?:/(.+))?)?",
        parsed.path.rstrip("/"),
    )
    if parsed.scheme not in {"https", "http"} or parsed.netloc != "github.com" or not match:
        raise HTTPException(400, "请提供 GitHub 仓库或 tree 子目录链接")
    owner, repo, ref, path = match.groups()
    if owner in {".", ".."} or repo in {".", ".."}:
        raise HTTPException(400, "GitHub 仓库地址无效")
    api = f"https://api.github.com/repos/{owner}/{repo}/zipball"
    if ref:
        api += "/" + quote(unquote(ref), safe="")
    token = os.getenv("GITHUB_TOKEN")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    try:
        with requests.get(api, headers=headers, timeout=30, stream=True) as response:
            if response.status_code == 404:
                raise HTTPException(404, "找不到 GitHub 仓库或指定版本")
            if response.status_code in {403, 429}:
                raise HTTPException(response.status_code, "GitHub 拒绝访问或请求已限流")
            response.raise_for_status()
            buf = io.BytesIO()
            for chunk in response.iter_content(1024 * 1024):
                if buf.tell() + len(chunk) > MAX_ZIP_BYTES:
                    raise HTTPException(413, "GitHub 压缩包大小不能超过 50 MiB")
                buf.write(chunk)
            remaining = response.headers.get("x-ratelimit-remaining")
    except requests.RequestException as exc:
        raise HTTPException(502, "GitHub 下载失败") from exc
    return parse_package(buf.getvalue(), github_path=unquote(path or "")), remaining
