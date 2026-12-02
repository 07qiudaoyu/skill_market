
import json
import os
from pathlib import Path
import markdown
def Update_skill(

folder:str#从审核解压文件里面拿要更新的数据

):
    
    path=os.path.join("look",folder)#总地址
    file_path_1=os.path.join(path,"skill.json")
    file_path_2=os.path.join(path,"README.md")
    #同时我想的是README.md文件作为 readme_html，这样用户可以详细了解了。summary 就用skill.json里面的description
    #返回两个东西，一个是README.md文件utf-8
    path_1=Path(file_path_1)
    path_2=Path(file_path_2)
    data_1=json.loads(path_1.read_text(encoding="utf-8"))
    data_2=path_2.read_text(encoding="utf-8")
    description = data_1["description"]
    display_name = data_1["displayName"]
    name = data_1["name"]
    tags = data_1["tags"]#list
    category = data_1["category"]
    return {
        "readme_html":markdown.markdown(data_2),#和GitHub上传路径保持同一口径:存渲染后的HTML
        "description":description,
        "display_name":display_name,
        "tags":tags,
        "category":category 
    }


    

    