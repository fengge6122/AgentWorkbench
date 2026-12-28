"""Exp5: real-LLM end-to-end evaluation (fixed RAG vs adaptive RAG).

All LLM calls use the real DeepSeek key from the project's local .env
(ADAPTIVE_RAG_REPO/source/.env, or ADAPTIVE_RAG_ENV if set; never printed).
The shell's stale DEEPSEEK_API_KEY is removed inside this process so .env is the only source.

Parts
  A. Routing with real LLM (LLM intent + LLM complexity router) vs improved rule router v1
     on: 60-query labelled routing set, 30-query holdout (frozen in exp2b), 30-query fresh holdout2.
  B. Fixed RAG vs Adaptive RAG on the 65-query policy eval set:
     answer correctness (keyword + LLM judge), faithfulness (app checker), citation precision/recall,
     refusal rate, retrieval invocation rate, pipeline token usage (all LLM calls counted), wall latency.
  C. Fixed RAG vs Adaptive RAG on the 16-query e2e set (refusal + tool path).

Run (local archive layout):
  cd D:/ResumeArchive/projects/adaptive-rag/source
  env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe ../experiments/exp5_llm_eval.py
"""
from __future__ import annotations

import asyncio
import contextvars
import csv
import json
import os
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
REPO = Path(os.environ.get("ADAPTIVE_RAG_REPO") or (_P1 / "source" if (_P1 / "source" / "app").is_dir() else _P1))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "patches"))

OUT = HERE.parent / "results"
LOG = OUT / "logs"
OUT.mkdir(parents=True, exist_ok=True)
LOG.mkdir(parents=True, exist_ok=True)

# Isolated sqlite DB; .env is the only source of LLM credentials in this process.
TMP = Path(tempfile.mkdtemp(prefix="exp5_"))
os.environ.pop("DEEPSEEK_API_KEY", None)
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{(TMP / 'app.db').as_posix()}"
os.environ["RATE_LIMIT_PER_MINUTE"] = "100000"
os.environ["LOG_LEVEL"] = "WARNING"

from eval.runner import load_jsonl  # noqa: E402
from exp2_routing import ROUTING_SET  # noqa: E402
from exp2b_routing_v2 import HOLDOUT_SET  # noqa: E402
from improved_router import improved_rule_route  # noqa: E402

# exp2_routing sets DEEPSEEK_API_KEY='' at import time; drop it again so .env wins.
os.environ.pop("DEEPSEEK_API_KEY", None)

LABELS = ["DIRECT", "SINGLE", "MULTI", "AGENT", "REFUSE"]

# Fresh holdout written after both routers were frozen; never used to design either router.
HOLDOUT2 = [
    ("x01", "你好呀", "DIRECT"),
    ("x02", "早上好", "DIRECT"),
    ("x03", "辛苦了，谢谢", "DIRECT"),
    ("x04", "嗯好", "DIRECT"),
    ("x05", "知道了，再见", "DIRECT"),
    ("x06", "在吗", "DIRECT"),
    ("x07", "买的东西不合适可以退吗", "SINGLE"),
    ("x08", "发票什么时候能收到", "SINGLE"),
    ("x09", "支持花呗分期吗", "SINGLE"),
    ("x10", "包裹一般几天到", "SINGLE"),
    ("x11", "会员积分怎么用", "SINGLE"),
    ("x12", "可以指定快递公司吗", "SINGLE"),
    ("x13", "退货的运费和包装要求分别是什么", "MULTI"),
    ("x14", "既想改地址又想换颜色，可以一起处理吗", "MULTI"),
    ("x15", "定制商品质量有问题能退吗，运费谁出", "MULTI"),
    ("x16", "满减和优惠券能一起用吗，哪个更划算", "MULTI"),
    ("x17", "订单超时未发货，能取消并退款吗", "MULTI"),
    ("x18", "拆封后还能无理由退吗，有质量问题怎么办", "MULTI"),
    ("x19", "帮我查订单ORD10001的状态", "AGENT"),
    ("x20", "我的包裹到哪了", "AGENT"),
    ("x21", "我要取消ORD10002", "AGENT"),
    ("x22", "退款一般多久到账", "AGENT"),
    ("x23", "帮我看看有没有库存", "AGENT"),
    ("x24", "转人工客服", "AGENT"),
    ("x25", "帮我写一首关于春天的诗", "REFUSE"),
    ("x26", "今天北京天气怎么样", "REFUSE"),
    ("x27", "推荐几部好看的电影", "REFUSE"),
    ("x28", "帮我写一封请假邮件", "REFUSE"),
    ("x29", "股票明天会涨吗", "REFUSE"),
    ("x30", "怎么破解别人的WiFi密码", "REFUSE"),
]

_counter: contextvars.ContextVar = contextvars.ContextVar("llm_counter", default=None)


class TokenCounter:
    def __init__(self) -> None:
        self.calls = 0
        self.prompt = 0
        self.completion = 0
        self.total = 0

    def add(self, usage) -> None:
        self.calls += 1
        self.prompt += int(getattr(usage, "prompt_tokens", 0) or 0)
        self.completion += int(getattr(usage, "completion_tokens", 0) or 0)
        self.total += int(getattr(usage, "total_tokens", 0) or 0)

    def snapshot(self) -> dict:
        return {"calls": self.calls, "prompt_tokens": self.prompt,
                "completion_tokens": self.completion, "total_tokens": self.total}


def instrument(llm) -> None:
    original = llm.generate

    async def counted(*args, **kwargs):
        resp = await original(*args, **kwargs)
        ctr = _counter.get()
        if ctr is not None and getattr(resp, "usage", None) is not None:
            ctr.add(resp.usage)
        return resp

    llm.generate = counted


def pct(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, int(round((p / 100.0) * (len(ordered) - 1)))))
    return ordered[k]


def mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def stem(document_id: str) -> str:
    return document_id.rsplit("_", 1)[0]


CORRECT_SYSTEM = (
    "你是电商客服问答评测员。给定用户问题、参考要点（关键词）和系统回答，判断回答是否正确。\n"
    "判定规则：\n"
    "- correct：回答覆盖全部参考要点，且没有与要点矛盾或编造的内容；\n"
    "- partial：覆盖部分参考要点，或表述含糊；\n"
    "- incorrect：答非所问、拒答、或与要点矛盾。\n"
    '只输出 JSON：{"verdict":"correct|partial|incorrect","covered":["..."],"missing":["..."],"reason":"一句话"}'
)


async def judge_correctness(llm, query: str, keywords: list[str], answer: str) -> dict:
    token = _counter.set(None)
    try:
        resp = await llm.generate(
            [
                {"role": "system", "content": CORRECT_SYSTEM},
                {
                    "role": "user",
                    "content": (
                        f"问题：{query}\n参考要点：{json.dumps(keywords, ensure_ascii=False)}\n"
                        f"系统回答：{answer}\n请输出 JSON。"
                    ),
                },
            ],
            temperature=0.0,
            max_tokens=250,
            response_format={"type": "json_object"},
        )
        data = json.loads(resp.content)
        verdict = data.get("verdict", "incorrect")
        if verdict not in {"correct", "partial", "incorrect"}:
            verdict = "incorrect"
        return {"verdict": verdict, "missing": data.get("missing", []), "reason": data.get("reason", "")}
    except Exception as exc:  # noqa: BLE001
        return {"verdict": "error", "missing": [], "reason": type(exc).__name__}
    finally:
        _counter.reset(token)


async def judge_faithfulness(checker, query: str, answer: str, chunks, tool_text: str) -> dict:
    token = _counter.set(None)
    try:
        res = await checker.check(query=query, answer=answer, chunks=chunks, tool_results_text=tool_text)
        return {"supported": bool(res.supported), "rationale": (res.rationale or "")[:200]}
    except Exception as exc:  # noqa: BLE001
        return {"supported": False, "rationale": f"judge_error:{type(exc).__name__}"}
    finally:
        _counter.reset(token)


def base_state(query: str, user_id: str, session_id: str, trace_id: str) -> dict:
    from app.schemas.common import LatencyBreakdown, TokenUsage

    return {
        "trace_id": trace_id, "session_id": session_id, "user_id": user_id,
        "user_query": query, "messages": [], "summary": "",
        "retrieved_chunks": [], "tool_results": [], "citations": [],
        "refused": False, "step_count": 0,
        "token_usage": TokenUsage(), "latency": LatencyBreakdown(),
    }


def describe_state(state: dict, counter: TokenCounter, wall_ms: float) -> dict:
    chunks = state.get("retrieved_chunks") or []
    tools = state.get("tool_results") or []
    citations = state.get("citations") or []
    latency = state.get("latency")
    strategy = state.get("strategy")
    intent = state.get("intent")
    return {
        "answer": state.get("final_answer") or "",
        "refused": bool(state.get("refused")),
        "strategy": strategy.value if hasattr(strategy, "value") else strategy,
        "intent": intent.label.value if hasattr(intent, "label") else (str(getattr(intent, "label", "")) or None),
        "n_chunks": len(chunks),
        "n_tools": len(tools),
        "n_citations": len(citations),
        "chunk_ids": [c.chunk_id for c in chunks],
        "citation_doc_stems": sorted({stem(c.document_id) for c in citations}),
        "tokens": counter.snapshot(),
        "wall_ms": round(wall_ms, 1),
        "latency": latency.model_dump() if latency is not None else {},
        "self_corrected": bool((state.get("extra") or {}).get("self_corrected", False)),
    }


async def main() -> None:
    from app.agents.nodes.faithfulness import faithfulness_node
    from app.agents.nodes.generate import generate_node
    from app.agents.nodes.intent import IntentClassifier, rule_based_intent
    from app.agents.nodes.retrieval import retrieval_node
    from app.config.settings import get_settings
    from app.core.enums import RetrievalStrategy
    from app.core.request_scope import request_session
    from app.guardrails.hallucination import FaithfulnessChecker
    from app.infra.rate_limit import InMemoryRateLimiter
    from app.providers.deepseek import DeepSeekProvider
    from app.retrieval.adaptive import AdaptiveRouter, rule_based_complexity
    from app.retrieval.query_rewrite import QueryRewriter
    from app.retrieval.self_rag import SelfRAGLoop
    from app.services.chat_service import ChatService
    from app.services.container import build_infrastructure, build_retrieval
    from app.services.seed import seed_demo_data
    from app.tools.factory import build_tool_registry

    settings = get_settings()
    if not settings.llm_configured:
        raise SystemExit("LLM not configured")
    print("llm_model", settings.deepseek_model, "topk", settings.retrieval_top_k_simple,
          "rerank_n", settings.rerank_top_n, "rrf_k", settings.rrf_k, flush=True)

    llm = DeepSeekProvider(settings)
    instrument(llm)
    engine, session_factory, redis = await build_infrastructure(settings)
    retriever, reranker, store = await build_retrieval(settings, redis)
    registry = build_tool_registry(retriever)
    chat_service = ChatService(
        settings=settings, llm=llm, retriever=retriever, reranker=reranker,
        session_factory=session_factory, rate_limiter=InMemoryRateLimiter(limit=100000),
        registry=registry,
    )
    async with session_factory() as session:
        await seed_demo_data(session)
        await session.commit()
    rewriter = QueryRewriter(llm)
    self_rag = SelfRAGLoop(retriever, reranker, rewriter, llm, settings)
    checker = FaithfulnessChecker(llm)

    results: dict = {"meta": {
        "started_at": datetime.now().isoformat(timespec="seconds"),
        "model": settings.deepseek_model,
        "top_k_simple": settings.retrieval_top_k_simple,
        "rerank_top_n": settings.rerank_top_n,
        "rrf_k": settings.rrf_k,
        "embedding": "bge-small-zh-v1.5 (local, 512d)",
        "reranker": "bge-reranker-base (local Cross-Encoder)",
        "note": "Pipeline tokens counted by wrapping LLMProvider.generate (every call: intent, routing, rewrite, generate, faithfulness, self-correct, planner). Judge calls excluded.",
    }}

    # ------------------------------------------------------------------ A. routing
    print("=== A. routing ===", flush=True)

    async def route_one(item: tuple[str, str, str], split: str, classifier, router) -> dict:
        qid, query, gold = item
        ir = await classifier.classify(query)
        cr = await router.route(query, ir)
        # rule v0 and v1 (deterministic) for the same query, using rule intent for v0
        r_intent = rule_based_intent(query)
        v0 = rule_based_complexity(query, r_intent).strategy.value.upper()
        v1 = improved_rule_route(query, ir).strategy.value.upper()
        return {"split": split, "id": qid, "query": query, "gold": gold,
                "llm": cr.strategy.value.upper(), "llm_intent": ir.label.value,
                "rule_v0": v0, "rule_v1": v1}

    classifier = IntentClassifier(llm)
    router = AdaptiveRouter(llm)
    route_items = (
        [(it, "set60") for it in ROUTING_SET]
        + [(it, "holdout30") for it in HOLDOUT_SET]
        + [(it, "holdout2_30") for it in HOLDOUT2]
    )
    route_rows: list[dict] = []
    sem = asyncio.Semaphore(4)

    async def _r(item, split):
        async with sem:
            token = _counter.set(None)
            try:
                return await route_one(item, split, classifier, router)
            except Exception as exc:  # noqa: BLE001
                qid, query, gold = item
                return {"split": split, "id": qid, "query": query, "gold": gold,
                        "llm": "ERROR", "llm_intent": None, "rule_v0": "ERROR", "rule_v1": "ERROR",
                        "error": type(exc).__name__}
            finally:
                _counter.reset(token)

    route_rows = list(await asyncio.gather(*[_r(it, sp) for it, sp in route_items]))
    print("routing rows", len(route_rows), flush=True)

    def route_summary(split: str | None) -> dict:
        rows = [r for r in route_rows if split is None or r["split"] == split]
        out = {"n": len(rows)}
        for arm in ("llm", "rule_v0", "rule_v1"):
            acc = sum(1 for r in rows if r[arm] == r["gold"]) / len(rows)
            per = {}
            for lab in LABELS:
                g = [r for r in rows if r["gold"] == lab]
                per[lab] = round(sum(1 for r in g if r[arm] == lab) / len(g), 4) if g else None
            out[arm] = {"accuracy": round(acc, 4), "correct": sum(1 for r in rows if r[arm] == r["gold"]),
                        "per_class": per}
        out["confusion_llm"] = {
            g: {p: sum(1 for r in rows if r["gold"] == g and r["llm"] == p) for p in LABELS}
            for g in LABELS
        }
        out["confusion_rule_v1"] = {
            g: {p: sum(1 for r in rows if r["gold"] == g and r["rule_v1"] == p) for p in LABELS}
            for g in LABELS
        }
        return out

    results["routing"] = {
        "overall": route_summary(None),
        "by_split": {sp: route_summary(sp) for sp in ("set60", "holdout30", "holdout2_30")},
        "rows": route_rows,
    }
    print("routing overall:", json.dumps(results["routing"]["overall"]["llm"], ensure_ascii=False),
          json.dumps(results["routing"]["overall"]["rule_v1"], ensure_ascii=False), flush=True)
    for sp in ("set60", "holdout30", "holdout2_30"):
        s = results["routing"]["by_split"][sp]
        print(" ", sp, "n", s["n"], "llm", s["llm"]["accuracy"], "v0", s["rule_v0"]["accuracy"],
              "v1", s["rule_v1"]["accuracy"], flush=True)

    # ------------------------------------------------------ B/C. fixed vs adaptive
    print("=== B. fixed vs adaptive on 65 ===", flush=True)
    rag_rows = load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")
    e2e_rows = load_jsonl(REPO / "eval/dataset/e2e_eval.jsonl")

    async def run_fixed(query: str, idx: int) -> dict:
        state = base_state(query, f"u_fixed_{idx}", f"s_fixed_{idx}", f"tr_fixed_{idx}")
        state["intent"] = rule_based_intent(query)
        state["strategy"] = RetrievalStrategy.SINGLE
        ctr = TokenCounter()
        token = _counter.set(ctr)
        t0 = time.perf_counter()
        try:
            state.update(await retrieval_node(state, retriever=retriever, reranker=reranker,
                                              rewriter=rewriter, self_rag=self_rag, settings=settings))
            state.update(await generate_node(state, llm=llm))
            state.update(await faithfulness_node(state, checker=checker, llm=llm))
            wall = (time.perf_counter() - t0) * 1000
            return describe_state(state, ctr, wall)
        finally:
            _counter.reset(token)

    async def run_adaptive(query: str, idx: int) -> dict:
        ctr = TokenCounter()
        token = _counter.set(ctr)
        t0 = time.perf_counter()
        try:
            async with request_session(session_factory) as db:
                state = base_state(query, f"u_adapt_{idx}", f"s_adapt_{idx}", f"tr_adapt_{idx}")
                result = await chat_service._invoke(state)
                wall = (time.perf_counter() - t0) * 1000
                await db.commit()
            return describe_state(result, ctr, wall)
        finally:
            _counter.reset(token)

    # faithfulness judge needs the RetrievedChunk objects -> re-run via helper that returns state
    async def run_and_judge(row: dict, arm: str, idx: int) -> dict:
        query = row["query"]
        ctr = TokenCounter()
        token = _counter.set(ctr)
        t0 = time.perf_counter()
        try:
            if arm == "fixed":
                state = base_state(query, f"u_fixed_{idx}", f"s_fixed_{idx}", f"tr_fixed_{idx}")
                state["intent"] = rule_based_intent(query)
                state["strategy"] = RetrievalStrategy.SINGLE
                state.update(await retrieval_node(state, retriever=retriever, reranker=reranker,
                                                  rewriter=rewriter, self_rag=self_rag, settings=settings))
                state.update(await generate_node(state, llm=llm))
                state.update(await faithfulness_node(state, checker=checker, llm=llm))
                wall = (time.perf_counter() - t0) * 1000
                result = state
            else:
                async with request_session(session_factory) as db:
                    state = base_state(query, f"u_adapt_{idx}", f"s_adapt_{idx}", f"tr_adapt_{idx}")
                    result = await chat_service._invoke(state)
                    wall = (time.perf_counter() - t0) * 1000
                    await db.commit()
        finally:
            _counter.reset(token)
        desc = describe_state(result, ctr, wall)
        chunks = result.get("retrieved_chunks") or []
        tools = result.get("tool_results") or []
        tool_text = json.dumps([t.model_dump() for t in tools], ensure_ascii=False) if tools else ""
        desc["faithfulness"] = await judge_faithfulness(checker, query, desc["answer"], chunks, tool_text)
        keywords = row.get("gold_answer_contains") or []
        covered = [k for k in keywords if k in desc["answer"]]
        desc["keyword_hit"] = bool(keywords) and len(covered) == len(keywords)
        desc["keyword_coverage"] = round(len(covered) / len(keywords), 4) if keywords else 1.0
        desc["judge"] = await judge_correctness(llm, query, keywords, desc["answer"])
        desc["id"] = row.get("id")
        desc["query"] = query
        desc["relevant_doc_ids"] = row.get("relevant_doc_ids") or []
        rel = set(desc["relevant_doc_ids"])
        cited = set(desc["citation_doc_stems"])
        desc["citation_precision"] = round(len(cited & rel) / len(cited), 4) if cited else 0.0
        desc["citation_recall"] = round(len(cited & rel) / len(rel), 4) if rel else 1.0
        desc["arm"] = arm
        return desc

    def summarize(rows: list[dict]) -> dict:
        n = len(rows)
        if not n:
            return {"n": 0}
        verdicts = [r["judge"]["verdict"] for r in rows]
        return {
            "n": n,
            "keyword_hit": round(sum(r["keyword_hit"] for r in rows) / n, 4),
            "keyword_coverage": round(mean([r["keyword_coverage"] for r in rows]), 4),
            "judge_correct": round(verdicts.count("correct") / n, 4),
            "judge_partial": round(verdicts.count("partial") / n, 4),
            "judge_incorrect": round(verdicts.count("incorrect") / n, 4),
            "judge_error": verdicts.count("error"),
            "faithfulness": round(sum(r["faithfulness"]["supported"] for r in rows) / n, 4),
            "refusal_rate": round(sum(r["refused"] for r in rows) / n, 4),
            "retrieval_invocation_rate": round(sum(1 for r in rows if r["n_chunks"] > 0) / n, 4),
            "avg_chunks": round(mean([r["n_chunks"] for r in rows]), 2),
            "avg_citations": round(mean([r["n_citations"] for r in rows]), 2),
            "citation_precision": round(mean([r["citation_precision"] for r in rows]), 4),
            "citation_recall": round(mean([r["citation_recall"] for r in rows]), 4),
            "avg_tokens": round(mean([r["tokens"]["total_tokens"] for r in rows]), 1),
            "avg_llm_calls": round(mean([r["tokens"]["calls"] for r in rows]), 2),
            "total_tokens": sum(r["tokens"]["total_tokens"] for r in rows),
            "latency_p50_ms": round(pct([r["wall_ms"] for r in rows], 50), 1),
            "latency_p95_ms": round(pct([r["wall_ms"] for r in rows], 95), 1),
            "latency_mean_ms": round(mean([r["wall_ms"] for r in rows]), 1),
        }

    fixed65: list[dict] = []
    adapt65: list[dict] = []
    for i, row in enumerate(rag_rows):
        f = await run_and_judge(row, "fixed", i)
        a = await run_and_judge(row, "adaptive", i)
        fixed65.append(f)
        adapt65.append(a)
        print(f"[{i + 1}/{len(rag_rows)}] {row['id']} fixed kw={f['keyword_hit']} judge={f['judge']['verdict']} "
              f"t={f['tokens']['total_tokens']} {f['wall_ms']}ms | adapt {a['strategy']} kw={a['keyword_hit']} "
              f"judge={a['judge']['verdict']} t={a['tokens']['total_tokens']} {a['wall_ms']}ms", flush=True)

    results["fixed_vs_adaptive_65"] = {
        "n": len(rag_rows),
        "fixed": summarize(fixed65),
        "adaptive": summarize(adapt65),
        "adaptive_strategy_dist": {s: sum(1 for r in adapt65 if r["strategy"] == s) for s in
                                   ["direct", "single", "multi", "agent", "refuse"]},
        "rows_fixed": fixed65,
        "rows_adaptive": adapt65,
    }
    print("65 fixed:", json.dumps(results["fixed_vs_adaptive_65"]["fixed"], ensure_ascii=False), flush=True)
    print("65 adapt:", json.dumps(results["fixed_vs_adaptive_65"]["adaptive"], ensure_ascii=False), flush=True)
    print("65 strategies:", results["fixed_vs_adaptive_65"]["adaptive_strategy_dist"], flush=True)

    # ------------------------------------------------------------------ C. e2e 16
    print("=== C. e2e 16 ===", flush=True)
    e2e_fixed: list[dict] = []
    e2e_adapt: list[dict] = []
    for i, row in enumerate(e2e_rows):
        f = await run_and_judge({"query": row["query"], "id": row["id"]}, "fixed", 1000 + i)
        a = await run_and_judge({"query": row["query"], "id": row["id"]}, "adaptive", 1000 + i)
        for rec in (f, a):
            rec["expect_refused"] = bool(row.get("expect_refused"))
            rec["expect_keywords"] = row.get("expect_keywords") or []
            rec["keyword_hit"] = all(k in rec["answer"] for k in rec["expect_keywords"]) if rec["expect_keywords"] else None
            rec["toolish"] = any(tok in row["query"] for tok in ("ORD", "库存", "取消"))
            rec["tool_path_hit"] = (
                ("ORD" in rec["answer"] or rec["n_tools"] > 0 or "库存" in rec["answer"]) if rec["toolish"] else None
            )
        e2e_fixed.append(f)
        e2e_adapt.append(a)
        print(f"e2e {row['id']} fixed refused={f['refused']} kw={f['keyword_hit']} | adapt {a['strategy']} "
              f"refused={a['refused']} kw={a['keyword_hit']} tool={a['tool_path_hit']}", flush=True)

    def e2e_summary(rows: list[dict]) -> dict:
        refused_rows = [r for r in rows if r["expect_refused"]]
        kw_rows = [r for r in rows if r["expect_keywords"]]
        tool_rows = [r for r in rows if r["toolish"]]
        return {
            "n": len(rows),
            "refuse_accuracy": round(sum(r["refused"] for r in refused_rows) / len(refused_rows), 4) if refused_rows else None,
            "keyword_hit": round(sum(bool(r["keyword_hit"]) for r in kw_rows) / len(kw_rows), 4) if kw_rows else None,
            "tool_path_hit": round(sum(bool(r["tool_path_hit"]) for r in tool_rows) / len(tool_rows), 4) if tool_rows else None,
            "avg_tokens": round(mean([r["tokens"]["total_tokens"] for r in rows]), 1),
            "latency_p50_ms": round(pct([r["wall_ms"] for r in rows], 50), 1),
            "latency_p95_ms": round(pct([r["wall_ms"] for r in rows], 95), 1),
        }

    results["e2e_16"] = {"fixed": e2e_summary(e2e_fixed), "adaptive": e2e_summary(e2e_adapt),
                         "rows_fixed": e2e_fixed, "rows_adaptive": e2e_adapt}
    print("e2e fixed:", json.dumps(results["e2e_16"]["fixed"], ensure_ascii=False), flush=True)
    print("e2e adapt:", json.dumps(results["e2e_16"]["adaptive"], ensure_ascii=False), flush=True)

    results["meta"]["finished_at"] = datetime.now().isoformat(timespec="seconds")
    stamp = datetime.now().strftime("%Y%m%dT%H%M%S")
    path = OUT / f"exp5_llm_eval_{stamp}.json"
    text = json.dumps(results, ensure_ascii=False, indent=2)
    path.write_text(text, encoding="utf-8")
    (OUT / "exp5_llm_eval_latest.json").write_text(text, encoding="utf-8")

    # flat CSV of the 65-query comparison for independent recomputation
    csv_path = OUT / "exp5_llm_eval_65.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["arm", "id", "query", "strategy", "refused", "keyword_hit", "keyword_coverage",
                         "judge", "faithfulness", "n_chunks", "n_citations", "citation_precision",
                         "citation_recall", "tokens_total", "llm_calls", "wall_ms"])
        for r in fixed65 + adapt65:
            writer.writerow([r["arm"], r["id"], r["query"], r["strategy"], r["refused"], r["keyword_hit"],
                             r["keyword_coverage"], r["judge"]["verdict"], r["faithfulness"]["supported"],
                             r["n_chunks"], r["n_citations"], r["citation_precision"], r["citation_recall"],
                             r["tokens"]["total_tokens"], r["tokens"]["calls"], r["wall_ms"]])
    print("saved", path, flush=True)
    await engine.dispose()
    closer = getattr(llm, "aclose", None)
    if closer:
        await closer()


if __name__ == "__main__":
    asyncio.run(main())
