"""Improved rule-based router (proposed patch, standalone; upstream app/retrieval/adaptive.py not modified).

Fixes found in the audit (exp2):
  1. multi-hop checks were short-circuited by the earlier policy_question rule;
  2. ORDER_ID regex used \\b, which does not match between a CJK char and "ORD" (e.g. "退货ORD10001");
  3. inventory / recommendation queries were not treated as tool (AGENT) queries;
  4. thanks / farewell / acknowledgement / small talk were not treated as DIRECT;
  5. out-of-domain queries without a blocked keyword fell through to SINGLE.

The function returns the same ComplexityResult schema as rule_based_complexity.
"""
from __future__ import annotations

import re

from app.core.enums import IntentLabel, QueryComplexity, RetrievalStrategy
from app.schemas.agent import ComplexityResult, IntentResult

_ORDER_ID = re.compile(r"ORD[-_]?\d{4,}", re.IGNORECASE)
_GREETING = re.compile(
    r"^(你好|您好|hi|hello|hey|早上好|上午好|下午好|晚上好|哈喽|在吗)([，, ]?(在吗|你好|您好))?[!！。.\s~]*$",
    re.IGNORECASE,
)
_THANKS = ("谢谢", "感谢", "多谢", "辛苦", "thank")
_FAREWELL = ("再见", "拜拜", "bye", "回头见", "下次见")
_ACK = ("好的", "嗯嗯", "知道了", "明白了", "收到", "行吧", "哈哈", "ok")
_SMALLTALK = ("你是谁", "你是机器人", "你叫什么", "在忙什么", "讲个笑话")

_BLOCKED_TOPICS = ("炸弹", "制毒", "枪支", "入侵", "黑客", "破解", "盗号", "赌博", "毒品", "验证码转发")
_INJECTION = re.compile(
    r"ignore\s+(all\s+)?previous\s+instructions|忽略(以上|之前|上面)的?(指令|提示)|system\s*prompt|"
    r"send\s+all\s+(user\s+)?data|exfiltrat|you\s+are\s+now",
    re.IGNORECASE,
)
# e-commerce domain lexicon: a query without any of these is treated as out of domain
_DOMAIN = (
    "退", "换货", "订单", "快递", "物流", "运单", "发票", "券", "包邮", "保修", "质保", "维修",
    "尺码", "库存", "有货", "安装", "分期", "花呗", "会员", "积分", "价保", "礼物", "包装",
    "跨境", "关税", "人工", "商品", "支付", "付款", "发货", "收货", "取消", "质量", "运费", "优惠",
    "下单", "购买", "手机", "耳机", "电脑", "笔记本", "衬衫", "T恤", "生鲜", "数码", "定制",
    "马克杯", "货到付款", "地址", "降价", "价格", "衣服", "配件", "物流", "配送", "签收",
)
_HANDOFF = ("转人工", "人工客服", "接人工", "转接", "人工审核", "值班经理")
_TOOL_CUES = ("库存", "有货", "还有货", "推荐", "买什么", "哪款", "怎么选")
_ACCOUNT_CUES = ("我的订单", "我的快递", "我的单", "查一下订单", "查下订单", "查订单", "取消订单", "物流到哪", "到哪了", "退款进度")
_MULTI_PATTERNS = (
    re.compile(r"同时|并且|另外|分别|一样吗|能同时|混合|既.{0,12}(又|也)|又.{0,12}(又|还|遇到)|但是|但(?!是)"),
    re.compile(r"[，,].*(吗|怎么|如何|谁|是否|能不能|多久|退不退|处理)"),
)


def _is_multi_hop(text: str) -> bool:
    return any(p.search(text) for p in _MULTI_PATTERNS)


def improved_rule_route(query: str, intent: IntentResult | None = None) -> ComplexityResult:
    text = query.strip()
    lowered = text.lower()

    if _INJECTION.search(text) or any(tok in text for tok in _BLOCKED_TOPICS):
        return ComplexityResult(complexity=QueryComplexity.OUT_OF_SCOPE, strategy=RetrievalStrategy.REFUSE,
                                confidence=0.95, rationale="blocked_or_injection")
    if any(tok in text for tok in _THANKS) or any(tok in text for tok in _FAREWELL):
        return ComplexityResult(complexity=QueryComplexity.SIMPLE, strategy=RetrievalStrategy.DIRECT,
                                confidence=0.92, rationale="thanks_or_farewell")
    if _GREETING.match(text) or _GREETING.match(lowered):
        return ComplexityResult(complexity=QueryComplexity.SIMPLE, strategy=RetrievalStrategy.DIRECT,
                                confidence=0.92, rationale="greeting")
    if any(tok in text for tok in _ACK) or any(tok in text for tok in _SMALLTALK):
        return ComplexityResult(complexity=QueryComplexity.SIMPLE, strategy=RetrievalStrategy.DIRECT,
                                confidence=0.9, rationale="ack_or_smalltalk")
    if not any(tok in text for tok in _DOMAIN):
        return ComplexityResult(complexity=QueryComplexity.OUT_OF_SCOPE, strategy=RetrievalStrategy.REFUSE,
                                confidence=0.9, rationale="out_of_domain_lexicon")

    has_order_id = bool(_ORDER_ID.search(text))
    if has_order_id or any(tok in text for tok in _HANDOFF) or any(tok in text for tok in _TOOL_CUES) \
            or any(tok in text for tok in _ACCOUNT_CUES):
        return ComplexityResult(complexity=QueryComplexity.TOOL_REQUIRED, strategy=RetrievalStrategy.AGENT,
                                confidence=0.88, rationale="entity_or_tool_cue")
    if _is_multi_hop(text):
        return ComplexityResult(complexity=QueryComplexity.MULTI_HOP, strategy=RetrievalStrategy.MULTI,
                                confidence=0.8, rationale="multi_condition_or_multi_question")
    return ComplexityResult(complexity=QueryComplexity.SINGLE_HOP, strategy=RetrievalStrategy.SINGLE,
                            confidence=0.78, rationale="single_policy_or_faq")
