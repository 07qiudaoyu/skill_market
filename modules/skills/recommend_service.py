import json
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException

from app.core.deepseek import chat_completion, ensure_configured
from .recommend_repository import SkillRecommendRepository


RULES_PATH = Path(__file__).resolve().parent / "prompts" / "skill_recommend_rules.md"
MAX_RECOMMENDATIONS = 6
MAX_SUMMARY_CHARS = 200
MAX_REASON_CHARS = 60
MAX_TOKENS = 1200
DEFAULT_MONTHLY_LIMIT = 20
QUOTA_TZ = timezone(timedelta(hours=8))  # 北京时间，每月 1 日零点统一恢复额度
SUCCESS_MESSAGE = "推荐成功"
NO_MATCH_MESSAGE = "没找到合适的技能，可以再说具体点。"


class SkillRecommendService:
    def __init__(self, repository: SkillRecommendRepository):
        self.repository = repository

    def _monthly_limit(self) -> int:
        raw = os.getenv("AI_RECOMMEND_MONTHLY_LIMIT", str(DEFAULT_MONTHLY_LIMIT))
        try:
            return max(1, int(raw))
        except ValueError:
            return DEFAULT_MONTHLY_LIMIT

    def _quota_day(self) -> date:
        return datetime.now(QUOTA_TZ).date()

    def _reset_date(self, today: date) -> date:
        if today.month == 12:
            return date(today.year + 1, 1, 1)
        return date(today.year, today.month + 1, 1)

    def _usage_payload(self, used_count: int, limit: int, today: date) -> dict:
        used = min(max(used_count, 0), limit)
        return {
            "limit": limit,
            "used": used,
            "remaining": limit - used,
            "reset_date": self._reset_date(today),
        }

    def get_usage(self, user_id: int) -> dict:
        limit = self._monthly_limit()
        today = self._quota_day()
        used_count = self.repository.get_used_count(user_id, today.strftime("%Y-%m"))
        return {
            "message": "次数查询成功",
            "usage": self._usage_payload(used_count, limit, today),
        }

    def _load_rules(self) -> str:
        try:
            return RULES_PATH.read_text(encoding="utf-8").strip()
        except FileNotFoundError:
            raise HTTPException(status_code=500, detail="推荐规则文件缺失")

    def _build_messages(self, question: str, candidates: list[dict]) -> list[dict]:
        rules = self._load_rules()
        lines = []
        for candidate in candidates:
            summary = (candidate["summary"] or "")
            summary = " ".join(summary.split())[:MAX_SUMMARY_CHARS]
            lines.append(f"- slug: {candidate['slug']} | summary: {summary}")
        candidates_text = "\n".join(lines) if lines else "（没有可推荐的技能）"
        system_content = f"{rules}\n\n## 候选技能列表\n{candidates_text}"
        return [
            {"role": "system", "content": system_content},
            {"role": "user", "content": question},
        ]

    def _parse_recommendations(self, data, candidates_by_slug: dict) -> list[dict]:
        try:
            content = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise HTTPException(status_code=502, detail="AI 返回内容解析失败，稍后再试")
        if not isinstance(content, str):
            raise HTTPException(status_code=502, detail="AI 返回内容解析失败，稍后再试")
        try:
            parsed = json.loads(content)
        except ValueError:
            raise HTTPException(status_code=502, detail="AI 返回内容解析失败，稍后再试")
        recommendations = parsed.get("recommendations") if isinstance(parsed, dict) else None
        if not isinstance(recommendations, list):
            raise HTTPException(status_code=502, detail="AI 返回内容解析失败，稍后再试")

        items = []
        seen = set()
        for recommendation in recommendations:
            if len(items) >= MAX_RECOMMENDATIONS:
                break
            if not isinstance(recommendation, dict):
                continue
            slug = recommendation.get("slug")
            reason = recommendation.get("reason")
            if not isinstance(slug, str) or slug not in candidates_by_slug or slug in seen:
                continue
            if not isinstance(reason, str):
                continue
            reason = " ".join(reason.split()).strip()
            if not reason:
                continue
            candidate = candidates_by_slug[slug]
            items.append({
                "public_id": candidate["public_id"],
                "slug": slug,
                "display_name": candidate["display_name"],
                "summary": candidate["summary"] or "",
                "reason": reason[:MAX_REASON_CHARS],
            })
            seen.add(slug)
        return items

    def recommend(self, user_id: int, question: str) -> dict:
        question = question.strip()
        if not question:
            raise HTTPException(status_code=422, detail="问题不能为空")
        ensure_configured()
        limit = self._monthly_limit()
        consumed = self.repository.consume_usage(user_id, limit, self._quota_day)
        if not consumed["allowed"]:
            raise HTTPException(status_code=429, detail="这个月的推荐次数用完了，下个月再来")
        usage = self._usage_payload(consumed["used_count"], limit, consumed["day"])
        candidates = self.repository.list_published_skills()
        if not candidates:
            return {"message": NO_MATCH_MESSAGE, "items": [], "usage": usage}
        messages = self._build_messages(question, candidates)
        data = chat_completion(messages, max_tokens=MAX_TOKENS)
        items = self._parse_recommendations(
            data, {candidate["slug"]: candidate for candidate in candidates}
        )
        message = SUCCESS_MESSAGE if items else NO_MATCH_MESSAGE
        return {"message": message, "items": items, "usage": usage}
