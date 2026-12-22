import pymysql
from db.session import create_connection

conn = create_connection()
cursor = conn.cursor()

try:
    sql = """
create table assistant_usage(
    id int unsigned not null auto_increment,
    user_id int unsigned not null,
    used_count int unsigned not null default 0,
    status tinyint unsigned not null default 1,
    period varchar(7) not null default '',
    primary key(id),
    unique key uk_user (user_id)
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
