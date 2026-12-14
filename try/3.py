from io import BytesIO
from minio import Minio

client = Minio("127.0.0.1:9000", access_key="admin", secret_key="admin12345", secure=False)

payload = b"hello minio"
client.put_object(
    "skill-market",
    "skills/try/1.0.0/hello_v1.0.0.zip",
    BytesIO(payload),
    length=len(payload),
)