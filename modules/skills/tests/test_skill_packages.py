import io
from unittest.mock import MagicMock, patch
from zipfile import ZipFile

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from modules.skills.archive import parse_package

SKILL = b"---\nname: sample\ndescription: Read files\n---\nInstructions"


def archive(files):
    buf = io.BytesIO()
    with ZipFile(buf, "w") as out:
        for name, content in files.items():
            out.writestr(name, content)
    return buf.getvalue()


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setenv("MINIO_ENDPOINT", "localhost:9000")
    monkeypatch.setenv("PYTHON_DOTENV_DISABLED", "1")
    from app.core.middleware import header_token
    from db.dependencies import get_db
    from modules.skills.router import router

    app = FastAPI()
    app.include_router(router)
    conn = MagicMock()
    cursor = conn.cursor.return_value
    cursor.fetchone.return_value = None
    cursor.lastrowid = 12
    app.dependency_overrides[get_db] = lambda: conn
    app.dependency_overrides[header_token] = lambda: {"id": 5, "developer": 1}
    with patch("db.minio_content.client") as storage, TestClient(app) as client:
        yield client, conn, cursor, storage


@pytest.mark.parametrize("extra", [{}, {"skill.json": b"broken", "README.md": b"\xff"}])
def test_only_skill_md_controls_upload(api, extra):
    client, conn, cursor, storage = api
    data = archive({"SKILL.md": SKILL, **extra})
    result = client.post("/skills/upload_zip", files={"upload_zip": ("test.zip", data)})
    assert result.status_code == 200
    assert result.json()["file_name"] == "sample_v1.0.0.zip"
    sql = " ".join(call.args[0] for call in cursor.execute.call_args_list).lower()
    assert "insert into skill_versions" in sql
    assert not any(field in sql for field in ("summary", "readme_html", "category", "tags"))
    storage.put_object.assert_called_once()
    assert storage.put_object.call_args.args[2].getvalue() == data
    conn.commit.assert_called_once()


@pytest.mark.parametrize("files", [
    {"README.md": b"none"},
    {"SKILL.md": b"---\nname: sample\n---"},
    {"SKILL.md": b"---\nname: [\n---"},
    {"SKILL.md": SKILL.replace(b"sample", b"bad/slug")},
    {"SKILL.md": SKILL.replace(b"Read files", b" ")},
    {"SKILL.md": SKILL, "../outside": b""},
])
def test_invalid_package_stops_before_writes(api, files):
    client, conn, cursor, storage = api
    result = client.post("/skills/upload_zip", files={"upload_zip": ("bad.zip", archive(files))})
    assert result.status_code == 400
    cursor.execute.assert_not_called()
    storage.put_object.assert_not_called()
    conn.commit.assert_not_called()


def test_wrapper_and_version():
    md = SKILL.replace(b"name:", b"version: 2.1.0\nname:")
    package = parse_package(archive({"sample/SKILL.md": md}))
    assert package.version == "2.1.0"
    with ZipFile(io.BytesIO(package.content)) as z:
        assert z.namelist() == ["SKILL.md"]
    with pytest.raises(HTTPException):
        parse_package(archive({"SKILL.md": md.replace(b"2.1.0", b"../other")}))


def test_github_imports_only_selected_skill(api):
    client, conn, _, storage = api
    md = SKILL.replace(b"name:", b"metadata:\n  version: 3.0.0\nname:")
    content = archive({"repo-abc/tools/example/SKILL.md": md, "repo-abc/other/SKILL.md": SKILL})
    with patch("modules.skills.archive.requests.get") as get:
        response = get.return_value.__enter__.return_value
        response.status_code = 200
        response.headers = {"x-ratelimit-remaining": "40"}
        response.iter_content.return_value = [content]
        result = client.post("/skills/GitHub_post", params={
            "url1": "https://github.com/example/repo/tree/main/tools/example",
        })
        assert get.call_args.args[0] == "https://api.github.com/repos/example/repo/zipball/main"
    assert result.json() == {"message": "ok", "limit": "40"}
    storage.put_object.assert_called_once()
    assert storage.put_object.call_args.args[1].endswith("/sample_v3.0.0.zip")
    with ZipFile(storage.put_object.call_args.args[2]) as z:
        assert z.namelist() == ["SKILL.md"]
    conn.commit.assert_called_once()


@pytest.mark.parametrize("text, expected", [(None, None), ("   ", None), (" 审核摘要 ", "审核摘要")])
def test_optional_manual_summary(api, text, expected):
    client, conn, cursor, _ = api
    cursor.fetchone.return_value = {"storage_key": "test.zip", "status": 1}
    params = {"folder": "1AS2", "after": True}
    if text is not None:
        params["summary"] = text
    response = client.get("/skills/After_look_files", params=params)
    assert response.status_code == 200
    update, = [call for call in cursor.execute.call_args_list if "UPDATE skills SET" in call.args[0]]
    assert "COALESCE(%s, summary)" in update.args[0]
    assert update.args[1] == ("2", expected, "1")
    conn.commit.assert_called_once()


def test_anonymous_published_files_are_read_only(api):
    from app.core.middleware import header_token

    client, conn, cursor, storage = api
    del client.app.dependency_overrides[header_token]
    cursor.fetchone.return_value = {"storage_key": "test.zip", "version": "1.0.0"}
    response = storage.get_object.return_value
    response.read.return_value = archive({"SKILL.md": SKILL, "data.bin": b"\x00"})
    result = client.get("/skills/files?public_id=uuid-1")
    assert {item["path"] for item in result.json()["files"]} == {"SKILL.md", "data.bin"}
    result = client.get("/skills/file?public_id=uuid-1&path=SKILL.md")
    assert result.json()["content"] == SKILL.decode()
    assert client.get("/skills/file?public_id=uuid-1&path=data.bin").status_code == 415
    assert client.get("/skills/file?public_id=uuid-1&path=missing").status_code == 404
    conn.commit.assert_not_called()


def test_large_published_file_is_listed_but_not_previewed(api):
    client, conn, cursor, storage = api
    cursor.fetchone.return_value = {"storage_key": "test.zip", "version": "1.0.0"}
    content = b"x" * (1024 * 1024 + 1)
    storage.get_object.return_value.read.return_value = archive({"SKILL.md": SKILL, "big.txt": content})
    listing = client.get("/skills/files?public_id=uuid-1").json()
    assert {"path": "big.txt", "size_bytes": len(content)} in listing["files"]
    assert client.get("/skills/file?public_id=uuid-1&path=big.txt").status_code == 413
    conn.commit.assert_not_called()


def test_review_summary_too_long_stops_before_writes(api):
    client, conn, cursor, _ = api
    params = {"folder": "1AS2", "after": True, "summary": "字" * 201}
    assert client.get("/skills/After_look_files", params=params).status_code == 422
    cursor.execute.assert_not_called()
    conn.commit.assert_not_called()


def test_regular_user_cannot_preview_pending_files_or_approve(api):
    from app.core.middleware import header_token

    client, _, cursor, storage = api
    client.app.dependency_overrides[header_token] = lambda: {"id": 5, "developer": 0}
    assert client.get("/skills/Read_one_file?folder=1AS2&path=SKILL.md").status_code == 401
    assert client.get("/skills/After_look_files?folder=1AS2&after=true").status_code == 401
    cursor.execute.assert_not_called()
    storage.get_object.assert_not_called()


def test_failed_storage_rolls_back(api):
    from urllib3.exceptions import HTTPError

    client, conn, _, storage = api
    storage.put_object.side_effect = HTTPError("offline")
    result = client.post("/skills/upload_zip", files={"upload_zip": ("sample.zip", archive({"SKILL.md": SKILL}))})
    assert result.status_code == 503
    conn.rollback.assert_called_once()
    conn.commit.assert_not_called()


def test_wrong_owner_cannot_update(api):
    client, conn, cursor, storage = api
    cursor.fetchone.return_value = {"owner_id": 7}
    result = client.post("/skills/upload_zip", files={"upload_zip": ("sample.zip", archive({"SKILL.md": SKILL}))})
    assert result.status_code == 400
    storage.put_object.assert_not_called()
    conn.commit.assert_not_called()


def test_search_and_detail_accept_missing_summary(api):
    client, _, cursor, _ = api
    row = dict(public_id="uuid-1", slug="sample", display_name="sample", summary=None,
               download_count=0, rating_avg=0, created_at="2027-01-01T00:00:00")
    cursor.fetchall.return_value = [row]
    cursor.fetchone.side_effect = [{"total": 1}, row]
    assert client.get("/skills/search?q=sample").json()["items"][0]["summary"] is None
    assert client.get("/skills/detail?public_id=uuid-1").json()["summary"] is None
    for call in cursor.execute.call_args_list:
        assert not any(s in call.args[0].lower() for s in ("categories", "tags", "readme_html"))


def test_unpublished_package_is_not_read(api):
    from app.core.middleware import header_token

    client, _, _, storage = api
    del client.app.dependency_overrides[header_token]
    assert client.get("/skills/files?public_id=uuid-1").status_code == 404
    assert client.get("/skills/file?public_id=uuid-1&path=SKILL.md").status_code == 404
    storage.get_object.assert_not_called()


def test_anonymous_download_and_review_are_blocked(api):
    from app.core.middleware import header_token

    client, _, cursor, storage = api
    del client.app.dependency_overrides[header_token]
    assert client.get("/skills/Download_file?id=1").status_code == 401
    assert client.get("/skills/After_look_files?folder=1AS2&after=true").status_code == 401
    cursor.execute.assert_not_called()
    storage.get_object.assert_not_called()


@pytest.mark.parametrize("inserted", [0, 1])
def test_download_counts_only_new_user_versions(api, inserted):
    client, conn, cursor, storage = api
    cursor.rowcount = inserted
    cursor.fetchone.side_effect = [{"storage_key": "sample.zip", "public_id": "uuid-1"}, {"skill_id": 1}]
    storage.get_object.return_value.read.side_effect = [b"data", b""]
    assert client.get("/skills/Download_file?id=2").content == b"data"
    statements = [call.args[0] for call in cursor.execute.call_args_list]
    assert sum("UPDATE skills SET download_count" in sql for sql in statements) == inserted
    conn.commit.assert_called_once()
