import pymysql
from db.session import create_connection

conn = create_connection()
cursor = conn.cursor()

try:
    sql = """
create table daily_reports(
    id int unsigned not null auto_increment,
    report_date date not null,
    title varchar(100) not null,
    object_key varchar(255) not null,
    created_at datetime default current_timestamp,
    primary key(id),
    unique key uk_report_date (report_date),
    unique key uk_object_key (object_key)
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
