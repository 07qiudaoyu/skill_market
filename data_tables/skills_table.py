import pymysql
from db.session import create_connection
conn=create_connection()
cursor=conn.cursor()

try:
    sql="""
create table skills(
id int unsigned not null auto_increment,
public_id varchar(36) not null,
owner_id int unsigned not null,
slug varchar(100) not null,
display_name varchar(100) not null,
summary varchar(225) default null,
status tinyint default 0,
latest_version_id int unsigned default null,
download_count int unsigned default 0,
rating_count int unsigned default 0,
rating_avg decimal(2,1) DEFAULT 0.0,
created_at datetime default current_timestamp,
updated_at datetime default current_timestamp on update current_timestamp,
deleted_at datetime default null,
rate_sum decimal(15,1) default 0.0,
primary key(id),
unique key uk_public_id (public_id),
unique key uk_slug (slug),
key idx_owner_id (owner_id),
key idx_status (status),
key idx_deleted_at (deleted_at),
key idx_rating_avg (rating_avg)
)ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
"""
    cursor.execute(sql)
    print("建表成功")
    conn.commit()
except pymysql.Error as e:
     print(f"数据库错误：{e}")
     conn.rollback()
finally:
    cursor.close()
    conn.close()
