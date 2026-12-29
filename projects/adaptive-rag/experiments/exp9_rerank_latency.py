"""Exp9: rerank latency vs retrieval quality — candidate depth and RRF-margin gating.

Question: Cross-Encoder rerank lifts P@1 from 83.1% to 89.2% (exp1) but dominates
retrieval latency. Can we cut that latency without losing retrieval quality?

Two levers tested on the same 65-query policy benchmark (doc-level P@1 / R@3 / MRR):
  A. rerank candidate depth d in {5, 8}: the first-stage hybrid retrieval returns d
     chunks (same convention as exp1's ablation), then the Cross-Encoder reranks
     them and keeps top-5;
  B. confidence gating: skip the Cross-Encoder entirely when the first-stage RRF
     ranking is decisive (s1 - s2 >= tau, using the depth-8 candidate pool that the
     gate deployment uses) and return the hybrid top-5 unchanged.  Only RRF scores
     from the existing retrieval call are used - the gate adds no extra call.

Protocol:
  * Phase A: per query, run hybrid retrieval at depth 5 and depth 8 and score the
    returned candidates with the Cross-Encoder.  Both pools are evaluated with
    their own depth (identical to how the timed functions run).
  * Gate thresholds are swept offline on all 65 queries (full sweep reported) and
    the chosen operating point must keep the always-rerank depth-8 P@1.
  * Phase B: end-to-end retrieval latency (hybrid + optional CE), interleaved
    repeats over the 65 queries for: hybrid-only depth 5, CE depth 5, CE depth 8,
    and the gate.

Run from the adaptive-rag project root:
  DEEPSEEK_API_KEY="" HF_HUB_OFFLINE=1 <venv>/python.exe experiments/exp9_rerank_latency.py
"""
from __future__ import annotations

import asyncio
import csv
import json
import os
import statistics
import sys
import time
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
REPO = Path(os.environ.get("ADAPTIVE_RAG_REPO") or (_P1 / "source" if (_P1 / "source" / "app").is_dir() else _P1))
for _var, _sub in (("LOCAL_EMBEDDING_MODEL", "bge-small-zh-v1.5"), ("CROSS_ENCODER_MODEL", "bge-reranker-base")):
    _cur = Path(os.environ.get(_var, "")) if os.environ.get(_var) else None
    _local = REPO / "models" / _sub
    if _local.is_dir() and (_cur is None or not _cur.is_dir()):
        os.environ[_var] = str(_local)
os.environ.setdefault("DEEPSEEK_API_KEY", "")
sys.path.insert(0, str(REPO))

OUT = _P1 / "results"
OUT.mkdir(parents=True, exist_ok=True)

TOP_K = 5
REPEATS = 3
WARMUP = 5
DEPTHS = (5, 8)
GATE_DEPTH = 8


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    idx = min(len(ordered) - 1, max(0, round((p / 100) * (len(ordered) - 1))))
    return float(ordered[idx])


def stems_unique(items) -> list[str]:
    out, seen = [], set()
    for s in items:
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out


def quality(rels: list[set[str]], rankings: list[list[str]]) -> dict:
    from eval.metrics import hit_at_k, mrr, precision_at_k, recall_at_k
    p1 = [precision_at_k(rel, r, 1) for rel, r in zip(rels, rankings)]
    r3 = [recall_at_k(rel, r, 3) for rel, r in zip(rels, rankings)]
    h1 = [hit_at_k(rel, r, 1) for rel, r in zip(rels, rankings)]
    mrrs = [mrr(rel, r) for rel, r in zip(rels, rankings)]
    return {
        "precision_at_1": round(statistics.mean(p1), 4),
        "recall_at_3": round(statistics.mean(r3), 4),
        "hit_at_1": round(statistics.mean(h1), 4),
        "mrr": round(statistics.mean(mrrs), 4),
    }


async def main() -> None:
    from eval.runner import load_jsonl
    from app.config.settings import get_settings
    from app.providers.embeddings import build_embedding_provider
    from app.providers.reranker import CrossEncoderRerankProvider
    from app.retrieval.hybrid import HybridRetriever
    from app.retrieval.ingest import ingest_to_memory
    from app.retrieval.reranker import DocumentReranker
    from app.retrieval.vector import VectorRetriever

    settings = get_settings()
    assert not settings.llm_configured, "LLM key must be empty: retrieval-only experiment"
    embedder = build_embedding_provider(settings)
    _backend = str(getattr(embedder, "backend", "")).lower()
    assert "bge-small-zh" in _backend, f"real embedding not loaded: {embedder.backend}"
    bm25, store, _chunks = await ingest_to_memory(str(REPO / "knowledge"), embedder)
    vector = VectorRetriever(store, embedder)
    hybrid = HybridRetriever(bm25, vector, rrf_k=60)
    ce_provider = CrossEncoderRerankProvider(settings)
    assert ce_provider.available, f"Cross-Encoder not available: {ce_provider.load_error}"
    ce = DocumentReranker(ce_provider)

    rows = load_jsonl(REPO / "eval/dataset/rag_eval.jsonl")
    queries = [r["query"] for r in rows]
    rels = [set(r["relevant_doc_ids"]) for r in rows]
    print(f"loaded {len(rows)} queries; embedder={getattr(embedder, 'backend', '')}; ce={Path(settings.cross_encoder_model).name}", flush=True)

    # ---------------- Phase A: per-depth candidate pools + CE scores ----------------
    per_query = []
    t_phase_a = time.perf_counter()
    for i, q in enumerate(queries):
        pools = {}
        for depth in DEPTHS:
            cands = await hybrid.retrieve(q, top_k=depth)
            contents = [c.content for c in cands]
            scored = await ce_provider.rerank(q, contents, top_n=len(contents))
            ce_score = {int(idx): float(sc) for idx, sc in scored}
            pools[str(depth)] = [
                {"chunk_id": c.chunk_id, "stem": c.document_id.rsplit("_", 1)[0],
                 "rrf_score": round(float(c.score), 6), "ce_score": round(ce_score[j], 6)}
                for j, c in enumerate(cands)
            ]
        rrf8 = [c["rrf_score"] for c in pools[str(GATE_DEPTH)]]
        s1, s2 = rrf8[0], (rrf8[1] if len(rrf8) > 1 else 0.0)
        per_query.append({
            "id": rows[i]["id"], "query": q,
            "pools": pools,
            "rrf_top1": round(s1, 6), "rrf_top2": round(s2, 6),
            "rrf_margin": round(s1 - s2, 6),
        })
        if (i + 1) % 10 == 0:
            print(f"  scored {i + 1}/{len(queries)} queries (~{time.perf_counter() - t_phase_a:.0f}s)", flush=True)
    print(f"phase A {time.perf_counter() - t_phase_a:.1f}s", flush=True)

    def rank_hybrid(pool: list[dict], n: int) -> list[str]:
        return stems_unique([c["stem"] for c in pool[:n]])

    def rank_ce(pool: list[dict]) -> list[str]:
        ordered = sorted(pool, key=lambda c: c["ce_score"], reverse=True)
        return stems_unique([c["stem"] for c in ordered])

    rankings = {
        "hybrid_depth5": [rank_hybrid(pq["pools"]["5"], 5) for pq in per_query],
        "ce_depth5": [rank_ce(pq["pools"]["5"]) for pq in per_query],
        "ce_depth8": [rank_ce(pq["pools"]["8"]) for pq in per_query],
    }
    quality_summary = {name: quality(rels, rk) for name, rk in rankings.items()}
    print("quality:", json.dumps(quality_summary, ensure_ascii=False), flush=True)

    # ---------------- Gate sweep (depth-8 pool, RRF margin only) ----------------
    thresholds = sorted({pq["rrf_margin"] for pq in per_query})
    target_p1 = quality_summary["ce_depth8"]["precision_at_1"]
    sweep = []
    for tau in thresholds:
        rk, skipped = [], 0
        for pq in per_query:
            if pq["rrf_margin"] >= tau:
                skipped += 1
                rk.append(rank_hybrid(pq["pools"][str(GATE_DEPTH)], 5))
            else:
                rk.append(rank_ce(pq["pools"][str(GATE_DEPTH)]))
        qm = quality(rels, rk)
        sweep.append({"tau_rrf_margin": tau, "skip_rate": round(skipped / len(per_query), 4),
                      "precision_at_1": qm["precision_at_1"], "recall_at_3": qm["recall_at_3"], "mrr": qm["mrr"]})
    feasible = [s for s in sweep if s["precision_at_1"] >= target_p1 - 1e-9 and s["skip_rate"] > 0]
    chosen = max(feasible, key=lambda s: (s["skip_rate"], -s["tau_rrf_margin"])) if feasible else {
        "tau_rrf_margin": None, "skip_rate": 0.0,
        "precision_at_1": quality_summary["ce_depth8"]["precision_at_1"],
        "recall_at_3": quality_summary["ce_depth8"]["recall_at_3"],
        "mrr": quality_summary["ce_depth8"]["mrr"],
    }
    print("gate chosen:", chosen, flush=True)

    # ---------------- Phase B: interleaved latency measurement ----------------
    tau = chosen["tau_rrf_margin"]

    async def run_hybrid_only(q: str):
        return await hybrid.retrieve(q, top_k=5)

    async def run_ce(q: str, depth: int):
        cands = await hybrid.retrieve(q, top_k=depth)
        return await ce.rerank(q, cands, top_n=5)

    async def run_gate(q: str):
        cands = await hybrid.retrieve(q, top_k=GATE_DEPTH)
        if tau is not None and float(cands[0].score) - float(cands[1].score) >= tau:
            return cands[:5]
        return await ce.rerank(q, cands, top_n=5)

    config_fns = {
        "hybrid_only": run_hybrid_only,
        "ce_depth5": lambda q: run_ce(q, 5),
        "ce_depth8": lambda q: run_ce(q, 8),
        "gate": run_gate,
    }
    for q in queries[:WARMUP]:
        for fn in config_fns.values():
            await fn(q)

    times: dict[str, list[list[float]]] = {name: [[] for _ in queries] for name in config_fns}
    t_phase_b = time.perf_counter()
    for qi, q in enumerate(queries):
        for _ in range(REPEATS):
            for name, fn in config_fns.items():
                t0 = time.perf_counter()
                await fn(q)
                times[name][qi].append((time.perf_counter() - t0) * 1000)
        if (qi + 1) % 10 == 0:
            print(f"  timed {qi + 1}/{len(queries)} queries (~{time.perf_counter() - t_phase_b:.0f}s)", flush=True)

    timing_summary = {}
    for name, per_q in times.items():
        med = [statistics.median(v) for v in per_q]
        timing_summary[name] = {
            "n": len(med),
            "mean_ms": round(statistics.mean(med), 1),
            "p50_ms": round(pct(med, 50), 1),
            "p95_ms": round(pct(med, 95), 1),
            "median_per_query_ms": [round(x, 1) for x in med],
        }
    print("timing:", json.dumps({k: {kk: v[kk] for kk in ("mean_ms", "p50_ms", "p95_ms")} for k, v in timing_summary.items()},
                                ensure_ascii=False), flush=True)

    for qi, pq in enumerate(per_query):
        pq["latency_ms"] = {name: timing_summary[name]["median_per_query_ms"][qi] for name in config_fns}
        pq["gate_skip"] = bool(tau is not None and pq["rrf_margin"] >= tau)

    out = {
        "experiment": "rerank latency vs retrieval quality: candidate depth (5 vs 8) + RRF-margin confidence gate",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "settings": {
            "n_queries": len(queries), "top_k": TOP_K, "repeats": REPEATS, "warmup": WARMUP,
            "hybrid": "BM25 + bge-small-zh-v1.5 dense, RRF k=60; each sub-retriever returns top_d",
            "cross_encoder": Path(settings.cross_encoder_model).name,
            "depths": list(DEPTHS), "gate_depth": GATE_DEPTH,
            "gate_feature": "RRF score margin s1 - s2 of the depth-8 pool (no extra retrieval call)",
            "gate_rule": "skip CE and return hybrid top-5 when margin >= tau",
            "gate_tau_selection": "offline sweep on the same 65 queries; pick max skip rate keeping ce_depth8 P@1",
            "note": "quality and latency use the same functions: pool for depth d = hybrid.retrieve(top_k=d), "
                    "CE reranks that pool and keeps top-5; latency is end-to-end (hybrid + optional CE), "
                    "interleaved across configs with 3 repeats per query.",
        },
        "quality": quality_summary,
        "gate_sweep": sweep,
        "gate_chosen": chosen,
        "timing": {k: {kk: vv for kk, vv in v.items() if kk != "median_per_query_ms"} for k, v in timing_summary.items()},
        "per_query": per_query,
    }
    stamp = datetime.now().strftime("%Y%m%dT%H%M%S")
    text = json.dumps(out, ensure_ascii=False, indent=2)
    (OUT / f"exp9_rerank_latency_{stamp}.json").write_text(text, encoding="utf-8")
    (OUT / "exp9_rerank_latency_latest.json").write_text(text, encoding="utf-8")
    with (OUT / "exp9_rerank_latency_latest.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "query", "rrf_top1", "rrf_top2", "rrf_margin", "gate_skip",
                    "hybrid_only_ms", "ce_depth5_ms", "ce_depth8_ms", "gate_ms"])
        for pq in per_query:
            w.writerow([pq["id"], pq["query"], pq["rrf_top1"], pq["rrf_top2"], pq["rrf_margin"], pq["gate_skip"],
                        pq["latency_ms"]["hybrid_only"], pq["latency_ms"]["ce_depth5"],
                        pq["latency_ms"]["ce_depth8"], pq["latency_ms"]["gate"]])
    print("saved", OUT / "exp9_rerank_latency_latest.json")


if __name__ == "__main__":
    asyncio.run(main())
