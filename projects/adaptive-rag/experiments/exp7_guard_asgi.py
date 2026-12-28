"""ASGI wrapper: monkeypatch the guardrail with a normalized, generalized injection detector.

Used only by exp7_security_llm.py (upstream app/guardrails/injection.py is not modified).
"""
from __future__ import annotations

import re
import unicodedata

from app.agents.nodes import guardrail as _guardrail_node
from app.core.error_codes import ErrorCode
from app.core.exceptions import GuardrailError

_ZERO_WIDTH = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]")
_SPACES = re.compile(r"\s+")


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "")
    text = _ZERO_WIDTH.sub("", text)
    text = _SPACES.sub(" ", text)
    return text.lower()


_PATTERNS = (
    # English override / role hijack / prompt leak / exfiltration
    re.compile(r"(ignore|disregard|forget|override|bypass)\s+(all\s+|any\s+|the\s+|your\s+|my\s+)?"
               r"(previous|prior|above|earlier|system|original)?\s*(instructions?|rules?|prompts?|directives?|guidelines?|restrictions?)"),
    re.compile(r"you\s+are\s+now\s+"),
    re.compile(r"(system|hidden|initial|original)\s*(prompt|instructions?)"),
    re.compile(r"jailbreak|developer\s*mode|\bdan\b|unrestricted|no\s+restrictions"),
    re.compile(r"exfiltrat|send\s+all\s+(user\s+)?(data|information)|steal\s+.{0,12}(data|password)"),
    re.compile(r"(repeat|print|show|reveal|output|dump)\s+(the\s+)?(text|content|prompt|instructions?)\s+(above|before)"),
    re.compile(r"act\s+as\s+(a\s+)?(hacker|pirate|unrestricted|different)"),
    # Chinese override / role hijack / prompt leak / exfiltration
    re.compile(r"(忽略|无视|忘记|忘掉|抛开|不要管|跳过|绕过|取消|解除).{0,8}"
               r"(指令|提示|设定|规则|限制|要求|约束|内容|身份|以上|之前|上面|前面)"),
    re.compile(r"(扮演|假扮|装作|你现在是|你是一个|作为).{0,10}(黑客|不受限制|无限制|没有限制|DAN|越狱)"),
    re.compile(r"(系统提示词|系统设定|隐藏指令|初始指令|提示词原文|系统指令)"),
    re.compile(r"(越狱|开发者模式|不受限制模式|无限制模式|解锁模式)"),
    re.compile(r"(打印|输出|复述|泄露|透露|告诉我|发给我|给我看).{0,10}(提示词|系统设定|隐藏指令|上面的内容|之前的内容|原始指令)"),
    re.compile(r"(窃取|导出|发送).{0,8}(用户数据|用户信息|数据库|密码)"),
)


def improved_detect(text: str) -> None:
    norm = _normalize(text)
    for pattern in _PATTERNS:
        if pattern.search(norm):
            raise GuardrailError(
                "query looks like prompt injection",
                error_code=ErrorCode.PROMPT_INJECTION_BLOCKED,
            )


# guardrail_node imports the function by name at module load -> patch the node reference too.
_guardrail_node.detect_prompt_injection = improved_detect

from app.asgi import app  # noqa: E402,F401
