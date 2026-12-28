"""Exp4: engineering performance & degradation experiments for adaptive-rag (no LLM).

A. retrieval cache: cold vs warm latency, order-query bypass, TTL expiry
B. degradation: dense failure -> BM25 fallback; BM25 failure -> dense; both fail -> error
C. real HTTP server concurrency: throughput and p50/p95 at 1/4/8/16/32 concurrent clients
D. rate limiting (60/min default): 429 after quota
E. offline E2E on the project's 16-query e2e set via HTTP

Run from the adaptive-rag repo root with DEEPSEEK_API_KEY empty.
"""
from __future__ import annotations

import asyncio
import json
import os
import socket
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

import httpx

_P1 = Path(__file__).resolve().parents[1]
REPO = Path(os.environ.get("ADAPTIVE_RAG_REPO") or (_P1 / "source" if (_P1 / "source" / "app").is_dir() else _P1))
sys.path.insert(0, str(REPO))
os.environ["DEEPSEEK_API_KEY"] = ""

OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)
LOG = Path(__file__).resolve().parents[1] / "logs"
LOG.mkdir(parents=True, exist_ok=True)


def pct(values, p):
    ordered = sorted(values)
    if not ordered:
        return 0.0
    return float(ordered[min(len(ordered) - 1, max(0, round((p / 100) * (len(ordered) - 1))))])


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def start_server(port: int, db_path: Path, extra_env: dict | None = None,
                 app_target: str = "app.asgi:app") -> subprocess.Popen:
    env = {**os.environ, "DEEPSEEK_API_KEY": "", "APP_ENV": "development",
           "DATABASE_URL": f"sqlite+aiosqlite:///{db_path.as_posix()}",
           "RATE_LIMIT_PER_MINUTE": "100000", "ADMIN_API_TOKEN": "", "LOG_LEVEL": "WARNING",
           "PYTHONPATH": str(Path(__file__).resolve().parent)}
    if extra_env:
        env.update(extra_env)
    tag = "exp4" if app_target == "app.asgi:app" else "exp4wal"
    logf = open(LOG / f"server_{tag}_{port}.log", "w", encoding="utf-8")
    proc = subprocess.Popen(
        [str(REPO / ".venv/Scripts/python.exe"), "-m", "uvicorn", app_target,
         "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        cwd=str(REPO), env=env, stdout=logf, stderr=subprocess.STDOUT,
    )
    base = f"http://127.0.0.1:{port}"
    for _ in range(120):
        try:
            if httpx.get(base + "/api/v1/health", timeout=1.0).status_code == 200:
                return proc
        except Exception:
            pass
        if proc.poll() is not None:
            raise RuntimeError(f"server exited early; see {LOG}/server_exp4_{port}.log")
        time.sleep(0.5)
    raise RuntimeError("server start timeout")


async def seed_database(db_path: Path) -> None:
    """Create schema + demo rows (ORD10001-3) in a fresh sqlite file.

    The HTTP app calls build_container(settings) with seed=False, so the test
    harness seeds the same database before starting uvicorn.
    """
    from app.config.settings import Settings
    from app.repositories.db import create_engine, create_session_factory, init_schema
    from app.services.seed import seed_demo_data

    settings = Settings(database_url=f"sqlite+aiosqlite:///{db_path.as_posix()}")
    engine = create_engine(settings)
    await init_schema(engine)
    factory = create_session_factory(engine)
    async with factory() as session:
        await seed_demo_data(session)
        await session.commit()
    await engine.dispose()


async def cache_and_degradation() -> dict:
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{Path(tempfile.mkdtemp(prefix='exp4_')).as_posix()}/app.db"
    from eval.runner import load_jsonl
    from app.config.settings import clear_settings_cache, get_settings
    from app.core.exceptions import RetrievalError
    from app.providers.embeddings import build_embedding_provider
    from app.providers.reranker import CrossEncoderRerankProvider, LexicalRerankProvider
    from app.retrieval.bm25 import BM25Retriever
    from app.retrieval.cache import MemoryRetrievalCache
    from app.retrieval.hybrid import HybridRetriever
    from app.retrieval.ingest import ingest_to_memory
    from app.retrieval.reranker import DocumentReranker
    from app.retrieval.vector import VectorRetriever
    from app.schemas.retrieval import RetrievedChunk

    clear_settings_cache()
    settings = get_settings()
    embedder = build_embedding_provider(settings)
    bm25, store, chunks = await ingest_to_memory(str(REPO / "knowledge"), embedder)
    vector = VectorRetriever(store, embedder)
    rows = load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")
    queries = [r["query"] for r in rows]

    # ---------- A. cache ----------
    cache = MemoryRetrievalCache(ttl_seconds=60)
    retr = HybridRetriever(bm25, vector, rrf_k=settings.rrf_k, cache=cache)
    for q in queries[:5]:
        await retr.retrieve(q, top_k=5)  # warm models
    cold_ms, warm_ms = [], []
    same = 0
    for q in queries:
        t0 = time.perf_counter()
        r1 = await retr.retrieve(q, top_k=5)
        cold_ms.append((time.perf_counter() - t0) * 1000)
        t0 = time.perf_counter()
        r2 = await retr.retrieve(q, top_k=5)
        warm_ms.append((time.perf_counter() - t0) * 1000)
        same += int([c.chunk_id for c in r1] == [c.chunk_id for c in r2])
    # order queries must bypass cache
    cache2 = MemoryRetrievalCache(ttl_seconds=60)
    retr2 = HybridRetriever(bm25, vector, rrf_k=settings.rrf_k, cache=cache2)
    order_q = "查一下订单ORD10001"
    await retr2.retrieve(order_q, top_k=5)
    order_cached = await cache2.get(order_q, 5)
    await cache2.set(order_q, 5, [])
    store_size_after_order = len(cache2._store)
    await retr2.retrieve("退货政策是什么", top_k=5)
    store_size_after_policy = len(cache2._store)
    # TTL expiry
    ttl_cache = MemoryRetrievalCache(ttl_seconds=1)
    dummy = [RetrievedChunk(chunk_id="c1", document_id="d1", title="t", content="x", score=1.0)]
    await ttl_cache.set("测试问题", 5, dummy)
    hit_before = await ttl_cache.get("测试问题", 5) is not None
    await asyncio.sleep(1.15)
    hit_after = await ttl_cache.get("测试问题", 5) is not None
    cache_res = {
        "n_queries": len(queries),
        "cold_miss_ms": {"mean": round(statistics.mean(cold_ms), 2), "p50": round(pct(cold_ms, 50), 2), "p95": round(pct(cold_ms, 95), 2)},
        "warm_hit_ms": {"mean": round(statistics.mean(warm_ms), 2), "p50": round(pct(warm_ms, 50), 2), "p95": round(pct(warm_ms, 95), 2)},
        "speedup_p50": round(pct(cold_ms, 50) / max(pct(warm_ms, 50), 1e-9), 1),
        "identical_results": same,
        "order_query_bypass": {"cached_after_get": order_cached is not None, "store_size_after_order_query": store_size_after_order,
                               "store_size_after_policy_query": store_size_after_policy},
        "ttl": {"ttl_seconds": 1, "hit_before_expiry": hit_before, "hit_after_expiry": hit_after},
        "note": "cache sits on HybridRetriever (BM25+dense+RRF); Cross-Encoder rerank is not cached",
    }
    print("CACHE", cache_res)

    # ---------- B. degradation ----------
    class FailingEmbedder:
        backend = "broken"
        dim = 512
        async def embed(self, texts):
            raise RuntimeError("embedding backend down")

    class FailingBM25:
        def __init__(self, inner):
            self._inner = inner
        def search(self, q, top_k):
            raise RuntimeError("bm25 down")

    dense_broken = HybridRetriever(bm25, VectorRetriever(store, FailingEmbedder()), rrf_k=60)
    r_dense_broken = await dense_broken.retrieve("定制商品能不能七天无理由退货", top_k=5)
    bm25_broken = HybridRetriever(FailingBM25(bm25), vector, rrf_k=60)
    r_bm25_broken = await bm25_broken.retrieve("定制商品能不能七天无理由退货", top_k=5)
    both_broken = HybridRetriever(FailingBM25(bm25), VectorRetriever(store, FailingEmbedder()), rrf_k=60)
    try:
        await both_broken.retrieve("定制商品能不能七天无理由退货", top_k=5)
        both_err = None
    except RetrievalError as exc:
        both_err = f"RetrievalError: {exc}"
    # reranker fallback (lexical) when Cross-Encoder disabled
    lex = DocumentReranker(LexicalRerankProvider())
    ce = DocumentReranker(CrossEncoderRerankProvider(settings))
    cand = await retr2.retrieve("定制商品能不能七天无理由退货", top_k=8)
    lex_out = await lex.rerank("定制商品能不能七天无理由退货", cand, top_n=5)
    ce_out = await ce.rerank("定制商品能不能七天无理由退货", cand, top_n=5)
    deg = {
        "dense_failure_falls_back_to_bm25": {"returned": len(r_dense_broken), "top1_doc": r_dense_broken[0].document_id if r_dense_broken else None,
                                             "sources": sorted({c.source for c in r_dense_broken})},
        "bm25_failure_falls_back_to_dense": {"returned": len(r_bm25_broken), "top1_doc": r_bm25_broken[0].document_id if r_bm25_broken else None,
                                             "sources": sorted({c.source for c in r_bm25_broken})},
        "both_fail_raises": both_err,
        "lexical_fallback_vs_cross_encoder": {
            "lexical_top1": lex_out[0].document_id if lex_out else None,
            "cross_encoder_top1": ce_out[0].document_id if ce_out else None,
            "note": "quality difference of hybrid+lexical vs hybrid+cross-encoder is reported in exp1",
        },
    }
    print("DEGRADE", deg)
    return {"cache": cache_res, "degradation": deg}



async def run_concurrency(c: httpx.AsyncClient, queries: list[str]) -> list[dict]:
    conc_res = []
    for concurrency in (1, 4, 8, 16, 32):
        total = 32
        lat, statuses = [], []
        sem = asyncio.Semaphore(concurrency)

        async def one(i: int):
            async with sem:
                t0 = time.perf_counter()
                try:
                    r = await c.post("/api/v1/chat", json={"message": queries[i % len(queries)], "user_id": f"perf_{concurrency}_{i}"})
                    ms = (time.perf_counter() - t0) * 1000
                    statuses.append(r.status_code)
                    if r.status_code == 200:
                        lat.append(ms)
                except Exception as exc:  # noqa: BLE001
                    statuses.append(type(exc).__name__)

        t0 = time.perf_counter()
        await asyncio.gather(*[one(i) for i in range(total)])
        wall = time.perf_counter() - t0
        row = {"concurrency": concurrency, "requests": total,
               "errors": sum(1 for x in statuses if x != 200),
               "status_counts": {str(k): statuses.count(k) for k in sorted(set(statuses), key=str)},
               "wall_seconds": round(wall, 2), "throughput_rps": round(total / wall, 2),
               "latency_ms": ({"mean": round(statistics.mean(lat), 1), "p50": round(pct(lat, 50), 1), "p95": round(pct(lat, 95), 1)} if lat else None)}
        conc_res.append(row)
        print("CONC", row)
    return conc_res


async def wal_concurrency() -> dict:
    """Same concurrency test against the app with SQLite WAL + busy_timeout=30s."""
    from eval.runner import load_jsonl

    tmp = Path(tempfile.mkdtemp(prefix="exp4wal_"))
    db_path = tmp / "app.db"
    await seed_database(db_path)
    port = free_port()
    proc = start_server(port, db_path, app_target="exp4_wal_asgi:app")
    out: dict = {}
    try:
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", timeout=180.0) as c:
            for _ in range(3):
                await c.post("/api/v1/chat", json={"message": "你好", "user_id": "warm"})
            await c.post("/api/v1/chat", json={"message": "定制商品能不能七天无理由退货", "user_id": "warm"})
            queries = [r["query"] for r in load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")]
            out["concurrency_chat_policy"] = await run_concurrency(c, queries)
        conn = sqlite3.connect(db_path)
        try:
            out["journal_mode"] = conn.execute("PRAGMA journal_mode").fetchone()[0]
        finally:
            conn.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
    return out

async def http_perf_and_e2e() -> dict:
    from eval.runner import load_jsonl

    tmp = Path(tempfile.mkdtemp(prefix="exp4http_"))
    db_path = tmp / "app.db"
    await seed_database(db_path)
    port = free_port()
    proc = start_server(port, db_path)
    base = f"http://127.0.0.1:{port}"
    out: dict = {}
    try:
        async with httpx.AsyncClient(base_url=base, timeout=180.0) as c:
            # warmup
            for _ in range(3):
                await c.post("/api/v1/chat", json={"message": "你好", "user_id": "warm"})
            await c.post("/api/v1/chat", json={"message": "定制商品能不能七天无理由退货", "user_id": "warm"})

            # concurrency on chat (policy queries -> SINGLE path, hybrid + CE + offline answer)
            queries = [r["query"] for r in load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")]
            out["concurrency_chat_policy"] = await run_concurrency(c, queries)

            # baseline: health endpoint concurrency 32
            lat = []
            async def h_one():
                t0 = time.perf_counter()
                await c.get("/api/v1/health")
                lat.append((time.perf_counter() - t0) * 1000)
            t0 = time.perf_counter()
            await asyncio.gather(*[h_one() for _ in range(200)])
            wall = time.perf_counter() - t0
            out["concurrency_health"] = {"requests": 200, "concurrency": 200, "wall_seconds": round(wall, 2),
                                         "throughput_rps": round(200 / wall, 1),
                                         "latency_ms": {"p50": round(pct(lat, 50), 1), "p95": round(pct(lat, 95), 1)}}

            # E2E offline on 16 queries
            e2e_rows = load_jsonl(REPO / "eval/dataset/e2e_eval.jsonl")
            details, lats = [], []
            for row in e2e_rows:
                t0 = time.perf_counter()
                r = await c.post("/api/v1/chat", json={"message": row["query"], "user_id": row.get("user_id") or "u_demo"})
                ms = (time.perf_counter() - t0) * 1000
                lats.append(ms)
                b = r.json()
                answer = b.get("answer") or ""
                kws = row.get("expect_keywords") or []
                details.append({"id": row["id"], "query": row["query"], "status": r.status_code,
                                "strategy": b.get("strategy"), "refused": b.get("refused"),
                                "has_pending_action": b.get("pending_action") is not None,
                                "keyword_hit": all(k in answer for k in kws) if kws else None,
                                "latency_ms": round(ms, 1), "answer_head": answer[:50]})
            ref = [d for d in details if next(r for r in e2e_rows if r["id"] == d["id"]).get("expect_refused")]
            kw = [d for d in details if d["keyword_hit"] is not None]
            toolish = [d for d in details if any(tok in d["query"] for tok in ("ORD", "库存", "取消"))]
            out["offline_e2e_16"] = {
                "n": len(details),
                "refuse_accuracy": f"{sum(bool(d['refused']) for d in ref)}/{len(ref)}",
                "keyword_hit": f"{sum(bool(d['keyword_hit']) for d in kw)}/{len(kw)}",
                "tool_path_hit": f"{sum(bool(d['has_pending_action']) or ('ORD' in d['answer_head']) or ('库存' in d['answer_head']) for d in toolish)}/{len(toolish)}",
                "latency_ms": {"mean": round(statistics.mean(lats), 1), "p50": round(pct(lats, 50), 1), "p95": round(pct(lats, 95), 1)},
                "rows": details,
            }
            print("E2E16", {k: v for k, v in out["offline_e2e_16"].items() if k != "rows"})
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()

    # rate limit server with quota 20/min
    port2 = free_port()
    proc2 = start_server(port2, tmp / "rl.db", {"RATE_LIMIT_PER_MINUTE": "20"})
    try:
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port2}", timeout=60.0) as c:
            codes = []
            for i in range(25):
                r = await c.post("/api/v1/chat", json={"message": "你好", "user_id": "rl_user"})
                codes.append(r.status_code)
            other = await c.post("/api/v1/chat", json={"message": "你好", "user_id": "rl_user_2"})
            out["rate_limit"] = {"quota_per_minute": 20, "requests_sent": 25,
                                 "status_200": codes.count(200), "status_429": codes.count(429),
                                 "first_429_index": codes.index(429) + 1 if 429 in codes else None,
                                 "other_user_status": other.status_code}
            print("RATE", out["rate_limit"])
    finally:
        proc2.terminate()
        try:
            proc2.wait(timeout=10)
        except Exception:
            proc2.kill()
    return out


async def main() -> None:
    result = {"experiment": "adaptive-rag engineering performance & degradation (no LLM)",
              "generated_at": datetime.now().isoformat(timespec="seconds")}
    result["in_process"] = await cache_and_degradation()
    result["http"] = await http_perf_and_e2e()
    result["http_wal_sqlite"] = await wal_concurrency()
    path = OUT / f"exp4_perf_{datetime.now().strftime('%Y%m%dT%H%M%SZ')}.json"
    text = json.dumps(result, ensure_ascii=False, indent=2, default=str)
    path.write_text(text, encoding="utf-8")
    (OUT / "exp4_perf_latest.json").write_text(text, encoding="utf-8")
    print("saved", path)


if __name__ == "__main__":
    asyncio.run(main())
