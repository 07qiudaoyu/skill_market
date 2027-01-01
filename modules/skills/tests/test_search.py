"""Run with SKILL_SEARCH_MYSQL=1 to exercise the same cases on a temporary MySQL table."""
import os
import sqlite3
from contextlib import closing

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


class SQLiteCursor(sqlite3.Cursor):
    def execute(self, sql, params=()):
        return super().execute(sql.replace("%s", "?"), params)


class SQLiteDB(sqlite3.Connection):
    def cursor(self):
        return super().cursor(factory=SQLiteCursor)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MINIO_ENDPOINT", "localhost:9000")
    from db.dependencies import get_db
    from modules.skills.router import router

    if os.getenv("SKILL_SEARCH_MYSQL") == "1":
        from db.session import create_connection
        db = create_connection()
    else:
        db = sqlite3.connect(":memory:", check_same_thread=False, factory=SQLiteDB)
        db.row_factory = lambda cursor, row: dict(sqlite3.Row(cursor, row))
    with closing(db), closing(db.cursor()) as cursor:
        cursor.execute("""CREATE TEMPORARY TABLE skills (
            id INT, public_id VARCHAR(20), slug VARCHAR(40), display_name VARCHAR(50),
            summary VARCHAR(200), download_count INT, rating_avg INT,
            created_at DATETIME, status INT, deleted_at DATETIME)""")
        rows = [
            ("exact", "CLI 开发", None, 1, None),
            ("phrase", "Go CLI 开发指南", None, 1, None),
            ("alias", "命令行应用", "构建工具", 1, None),
            ("usage", "使用教程", "CLI 使用", 1, None),
            ("web", "Web 开发", "100% 可用", 1, None),
            ("draft", "CLI 开发", None, 0, None),
            ("gone", "CLI 开发", None, 1, "2026-01-01 00:00:00"),
        ]
        for i, (slug, name, summary, status, deleted) in enumerate(rows, 1):
            cursor.execute("INSERT INTO skills VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                           (i, slug, slug, name, summary, i, i, f"2026-01-0{i} 00:00:00", status, deleted))
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = lambda: db
        with TestClient(app) as http:
            yield http


@pytest.mark.parametrize("query, expected", [
    ("我有  一个  ｃＬＩ 开发", ["exact", "phrase", "alias", "usage"]),
    ("开发 命令行", ["alias", "phrase", "exact", "usage"]),
    ("%", ["web"]),
    ("_", []),
    ("我有 一个", []),
    ("Rust", []),
    ("", ["web", "usage", "alias", "phrase", "exact"]),
])
def test_results(client, query, expected):
    response = client.get("/skills/search", params={"q": query})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == len(expected)
    assert [item["slug"] for item in data["items"]] == expected


@pytest.mark.parametrize("sort", ["downloads", "rating", "newest"])
def test_explicit_order_and_paging(client, sort):
    data = client.get("/skills/search", params={
        "q": "CLI 开发", "sort": sort, "page": 2, "size": 2,
    }).json()
    assert data["total"] == 4
    assert [item["slug"] for item in data["items"]] == ["phrase", "exact"]
