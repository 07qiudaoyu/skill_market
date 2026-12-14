import json
import markdown


def Update_skill(skill_json_text: str, readme_text: str):
    data_1 = json.loads(skill_json_text)
    description = data_1["description"]
    display_name = data_1["displayName"]
    tags = data_1["tags"]
    category = data_1["category"]
    return {
        "readme_html": markdown.markdown(readme_text),
        "description": description,
        "display_name": display_name,
        "tags": tags,
        "category": category,
    }
