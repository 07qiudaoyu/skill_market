import pymysql
from db.session import create_connection

conn = create_connection()
cursor = conn.cursor()

try:
    sql="""
create table look_all_files(
id int unsigned not null auto_increment,
folder varchar(225) not null,
create_at datetime default current_timestamp,
status  tinyint unsigned default 0,
owner_id int not null,
primary key (id),
unique key uk_folder (folder)
)ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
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
