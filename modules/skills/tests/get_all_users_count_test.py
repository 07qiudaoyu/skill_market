from fastapi.testclient import TestClient
from app.main import app
client = TestClient(app)
def test_one():
    
    response = client.get("/api/v1/skills/get_all_users_count")
   
    print("状态码：", response.status_code)
    print("响应内容：", response.json())

    assert response.status_code == 200

    #PYTHONPATH=. python -m pytest modules/skills/tests/get_all_users_count_test.py -v -s