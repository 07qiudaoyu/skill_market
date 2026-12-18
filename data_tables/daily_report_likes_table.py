import pymysql
from db.session import create_connection

conn = create_connection()
cursor = conn.cursor()

try:
    sql = """
create table daily_report_likes(
    id int unsigned not null auto_increment,
    report_id int unsigned not null,
    user_id int unsigned not null,
    created_at datetime default current_timestamp,
    primary key(id),
    unique key uk_report_user (report_id, user_id),
    key idx_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
"""
    cursor.execute(sql)
    conn.commit()
    print("建表成功")
except pymysql.Error as e:
    print(f"错误: {e}")
    conn.rollback()
finally:
    cursor.close()
    conn.close()
