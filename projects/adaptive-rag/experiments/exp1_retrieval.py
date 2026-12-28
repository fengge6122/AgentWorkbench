"""Exp1: real-embedding / real-Cross-Encoder retrieval comparison & ablations.

Run from the adaptive-rag repo root:
    .venv/Scripts/python.exe <this script>
Environment: DEEPSEEK_API_KEY must be empty so no LLM is involved (retrieval only).
"""
from __future__ import annotations

import asyncio
import json
import statistics
import os
import sys
import time
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
REPO = Path(os.environ.get("ADAPTIVE_RAG_REPO") or (_P1 / "source" if (_P1 / "source" / "app").is_dir() else _P1))
sys.path.insert(0, str(REPO))

from eval.metrics import hit_at_k, mrr, precision_at_k, recall_at_k  # noqa: E402
from eval.runner import _unique_stems, load_jsonl  # noqa: E402

OUT_DIR = Path(__file__).resolve().parents[1] / "results"
OUT_DIR.mkdir(parents=True, exist_ok=True)
LOG_DIR = OUT_DIR / "logs"
LOG_DIR.mkdir(parents=True, exist_ok=True)

REPEATS = 3
WARMUP = 5
TOP_K = 5


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    idx = min(len(ordered) - 1, max(0, round((p / 100) * (len(ordered) - 1))))
    return float(ordered[idx])


async def timed(fn, query: str) -> tuple[list, float]:
    t0 = time.perf_counter()
    res = await fn(query)
    return res, (time.perf_counter() - t0) * 1000


async def main() -> None:
    from app.config.settings import get_settings
    from app.providers.embeddings import build_embedding_provider
    from app.providers.reranker import CrossEncoderRerankProvider, LexicalRerankProvider
    from app.retrieval.bm25 import BM25Retriever
    from app.retrieval.hybrid import HybridRetriever
    from app.retrieval.ingest import ingest_to_memory
    from app.retrieval.reranker import DocumentReranker
    from app.retrieval.vector import VectorRetriever

    settings = get_settings()
    assert not settings.llm_configured, "LLM key must be empty for retrieval-only experiment"
    embedder = build_embedding_provider(settings)
    print("embedding backend:", getattr(embedder, "backend", None), "dim:", getattr(embedder, "dim", None))
    assert getattr(embedder, "backend", None) == "bge-small-zh-v1.5", "real local embedding not loaded"

    t0 = time.perf_counter()
    bm25, store, chunks = await ingest_to_memory(str(REPO / "knowledge"), embedder)
    ingest_s = time.perf_counter() - t0
    vector = VectorRetriever(store, embedder)

    ce_provider = CrossEncoderRerankProvider(settings)
    assert ce_provider.available, f"Cross-Encoder not loaded: {ce_provider.load_error}"
    ce = DocumentReranker(ce_provider)
    lexical = DocumentReranker(LexicalRerankProvider())

    rows = load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")
    n = len(rows)
    doc_stems = sorted({c.document_id.rsplit("_", 1)[0] for c in chunks})
    ingest_stats = {
        "documents": len(doc_stems),
        "chunks": len(chunks),
        "avg_chunk_chars": round(statistics.mean(len(c.content) for c in chunks), 1),
        "max_chunk_chars": max(len(c.content) for c in chunks),
        "ingest_seconds_incl_model_load": round(ingest_s, 2),
        "embedding_backend": getattr(embedder, "backend", None),
        "embedding_dim": getattr(embedder, "dim", None),
        "cross_encoder_available": ce_provider.available,
        "cross_encoder_model": Path(settings.cross_encoder_model).name,
        "n_queries": n,
    }
    print("ingest:", ingest_stats)

    async def run_system(name: str, retrieve_fn) -> dict:
        # warmup (model threads, caches)
        for row in rows[:WARMUP]:
            await retrieve_fn(row["query"])
        per_query_ms: list[float] = []
        p1, r3, h1, h3, mrrs = [], [], [], [], []
        per_sample = []
        for row in rows:
            times = []
            chunks_out = None
            for _ in range(REPEATS):
                chunks_out, ms = await timed(retrieve_fn, row["query"])
                times.append(ms)
            med = statistics.median(times)
            per_query_ms.append(med)
            stems = _unique_stems(chunks_out)
            rel = set(row["relevant_doc_ids"])
            p1.append(precision_at_k(rel, stems, 1))
            r3.append(recall_at_k(rel, stems, 3))
            h1.append(hit_at_k(rel, stems, 1))
            h3.append(hit_at_k(rel, stems, 3))
            mrrs.append(mrr(rel, stems))
            per_sample.append(
                {
                    "id": row["id"],
                    "query": row["query"],
                    "top5_docs": stems[:5],
                    "relevant": sorted(rel),
                    "p@1": precision_at_k(rel, stems, 1),
                    "r@3": recall_at_k(rel, stems, 3),
                    "mrr": mrr(rel, stems),
                    "latency_ms_median": round(med, 2),
                }
            )
        res = {
            "system": name,
            "n": n,
            "precision_at_1": round(statistics.mean(p1), 4),
            "recall_at_3": round(statistics.mean(r3), 4),
            "hit_at_1": round(statistics.mean(h1), 4),
            "hit_at_3": round(statistics.mean(h3), 4),
            "mrr": round(statistics.mean(mrrs), 4),
            "latency_ms": {
                "mean": round(statistics.mean(per_query_ms), 2),
                "p50": round(pct(per_query_ms, 50), 2),
                "p95": round(pct(per_query_ms, 95), 2),
            },
        }
        print(f"{name:28s} P@1={res['precision_at_1']:.4f} R@3={res['recall_at_3']:.4f} "
              f"MRR={res['mrr']:.4f} p50={res['latency_ms']['p50']}ms p95={res['latency_ms']['p95']}ms")
        res["per_sample"] = per_sample
        return res

    hybrid_k60 = HybridRetriever(bm25, vector, rrf_k=60)

    async def s_bm25(q: str):
        return bm25.search(q, top_k=TOP_K)

    async def s_dense(q: str):
        return await vector.search(q, top_k=TOP_K)

    async def s_hybrid(q: str):
        return await hybrid_k60.retrieve(q, top_k=TOP_K)

    async def s_bm25_ce(q: str):
        cand = bm25.search(q, top_k=8)
        return await ce.rerank(q, cand, top_n=TOP_K)

    async def s_hybrid_ce(q: str):
        cand = await hybrid_k60.retrieve(q, top_k=8)
        return await ce.rerank(q, cand, top_n=TOP_K)

    async def s_hybrid_lexical(q: str):
        cand = await hybrid_k60.retrieve(q, top_k=8)
        return await lexical.rerank(q, cand, top_n=TOP_K)

    async def s_dense_ce(q: str):
        cand = await vector.search(q, top_k=8)
        return await ce.rerank(q, cand, top_n=TOP_K)

    systems = []
    for name, fn in [
        ("bm25", s_bm25),
        ("dense_bge-small-zh-v1.5", s_dense),
        ("hybrid_rrf_k60", s_hybrid),
        ("bm25+cross_encoder", s_bm25_ce),
        ("dense+cross_encoder", s_dense_ce),
        ("hybrid+cross_encoder", s_hybrid_ce),
        ("hybrid+lexical_fallback", s_hybrid_lexical),
    ]:
        systems.append(await run_system(name, fn))

    # --- ablation: RRF k sensitivity (no rerank) ---
    rrf_ablation = []
    for k in (1, 10, 60, 100):
        h = HybridRetriever(bm25, vector, rrf_k=k)

        async def fn(q: str, h=h):
            return await h.retrieve(q, top_k=TOP_K)

        res = await run_system(f"ablation_rrf_k{k}", fn)
        rrf_ablation.append({k2: v for k2, v in res.items() if k2 != "per_sample"})

    # --- ablation: rerank candidate depth for hybrid+CE ---
    depth_ablation = []
    for depth in (5, 8, 12, 20):
        async def fn(q: str, depth=depth):
            cand = await hybrid_k60.retrieve(q, top_k=depth)
            return await ce.rerank(q, cand, top_n=TOP_K)

        res = await run_system(f"ablation_hybrid_ce_depth{depth}", fn)
        depth_ablation.append({k2: v for k2, v in res.items() if k2 != "per_sample"})

    # --- ablation: recall depth of the first-stage hybrid retrieval (no CE) ---
    topk_ablation = []
    for tk in (3, 5, 8, 10):
        async def fn(q: str, tk=tk):
            return await hybrid_k60.retrieve(q, top_k=tk)

        res = await run_system(f"ablation_hybrid_topk{tk}", fn)
        topk_ablation.append({k2: v for k2, v in res.items() if k2 != "per_sample"})

    out = {
        "experiment": "adaptive-rag retrieval comparison and ablation",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "repo": str(REPO),
        "settings": {
            "llm_configured": settings.llm_configured,
            "top_k": TOP_K,
            "rerank_candidates_default": 8,
            "rrf_k_default": 60,
            "repeats": REPEATS,
            "warmup_queries": WARMUP,
            "cpu_only": True,
        },
        "ingest": ingest_stats,
        "metric_definitions": {
            "P@1": "(# relevant docs in top-1)/1, averaged over queries (document-level, stems de-duplicated)",
            "R@3": "|relevant docs in top-3| / |relevant docs|, averaged over queries",
            "MRR": "mean of 1/rank of first relevant doc (0 if none in top-5)",
        },
        "systems": systems,
        "ablation_rrf_k": rrf_ablation,
        "ablation_rerank_depth": depth_ablation,
        "ablation_hybrid_topk": topk_ablation,
    }
    stamp = datetime.now().strftime("%Y%m%dT%H%M%SZ")
    path = OUT_DIR / f"exp1_retrieval_{stamp}.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT_DIR / "exp1_retrieval_latest.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("saved", path)


if __name__ == "__main__":
    asyncio.run(main())
