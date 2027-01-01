"""Agent supplies whitespace-separated terms, with the main subject first."""
from dataclasses import dataclass
from unicodedata import normalize

STOP_WORDS = {"我", "我有", "我想", "我要", "一个", "帮我", "需要", "的", "请"}
ACTIONS = {"开发", "构建", "创建", "生成", "处理", "工具", "使用"}
ALIASES = (
    ("cli", "命令行", "command line"),
    ("开发", "构建"),
    ("golang", "go"),
    ("excel", "xlsx"),
)
EXPANSIONS = {term: group for group in ALIASES for term in group}


@dataclass(frozen=True)
class SearchQuery:
    phrase: str
    core: tuple[str, ...]
    modifiers: tuple[tuple[str, ...], ...]


def parse_query(text: str | None) -> SearchQuery | None:
    words = normalize("NFKC", text or "").lower().split()
    if not words:
        return None
    terms = list(dict.fromkeys(word for word in words if word not in STOP_WORDS))
    if not terms:
        return SearchQuery("", (), ())
    subject = next((word for word in terms if word not in ACTIONS), terms[0])
    core = EXPANSIONS.get(subject, (subject,))
    groups = dict.fromkeys(EXPANSIONS.get(word, (word,)) for word in terms)
    return SearchQuery(" ".join(terms), core, tuple(g for g in groups if g != core))
