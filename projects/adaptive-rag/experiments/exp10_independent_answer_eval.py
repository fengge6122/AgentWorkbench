"""Exp10: model-independent (deterministic) answer-quality check for exp5 outputs.

Question this answers: the faithfulness figure in exp5 (98.5% fixed / 100%
adaptive) comes from the same DeepSeek model that generated the answers
(self-judge).  This script adds two checks that do not use any generation model:

  1. Numeric/time/amount fact grounding: every number+unit fact in the answer
     ("7 天", "15 日", "1-3 个工作日", "12 元", "5%") must appear in the text of
     the *cited* chunks.  Facts are extracted and matched after normalising
     Chinese numerals and spaces.
  2. Clause-level lexical support (a lower-bound proxy): each answer clause is
     compared with the cited chunk text via character-bigram containment.
     Process phrases (e.g. "请提供订单号") are expected to be unsupported; it is
     reported separately from numeric grounding.

Ground truth for citations: exp5 rows carry `citation_doc_stems` (documents the
answer cites) and `chunk_ids` (all retrieved chunks).  Cited evidence = chunks
whose document stem is in citation_doc_stems.

Run from the adaptive-rag repo root (models resolved from source/models if the
path in .env is stale):
  DEEPSEEK_API_KEY="" <venv>/python.exe experiments/exp10_independent_answer_eval.py
"""
from __future__ import annotations

import json
import os
import re
import sys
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

CN_DIGITS = {"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def cn_to_arabic(text: str) -> str:
    """Replace simple Chinese numerals (0-99) followed by a measure word."""
    units = "天日小时分钟个月周年次折元分秒岁"
    pattern = re.compile(r"([一二两三四五六七八九十]+)(?=[" + units + r"])")

    def repl(m: re.Match) -> str:
        s = m.group(1)
        if s == "十":
            return "10"
        if "十" in s:
            left, _, right = s.partition("十")
            tens = CN_DIGITS.get(left, 1) if left else 1
            ones = CN_DIGITS.get(right, 0) if right else 0
            return str(tens * 10 + ones)
        if len(s) == 1 and s in CN_DIGITS:
            return str(CN_DIGITS[s])
        return s

    return pattern.sub(repl, text)


UNIT = r"(?:个工作日|工作日|小时|分钟|个月|天|日|周|年|月|%|折|元|次|倍|分|秒)"
NUM = r"\d+(?:\.\d+)?(?:\s*[-~—至]\s*\d+(?:\.\d+)?)?"
FACT_RE = re.compile(rf"({NUM})\s*({UNIT})")


def normalize_text(text: str) -> str:
    s = cn_to_arabic(text or "")
    s = s.replace("％", "%").replace("，", ",").replace("、", ",")
    s = re.sub(r"\s+", "", s)
    return s


def strip_list_markers(text: str) -> str:
    """Drop "1. " / "2) " list numbering so "2. 24 小时" is not read as 2.24 小时."""
    return re.sub(r"(?m)(^|[。；;：:\n])\s*\d{1,2}[.、)]\s+", r"\1 ", text or "")


def canonical_unit(unit: str) -> str:
    return {"日": "天", "个工作日": "工作日"}.get(unit, unit)


def extract_facts(text: str) -> list[str]:
    norm = normalize_text(strip_list_markers(text))
    facts = []
    for m in FACT_RE.finditer(norm):
        num = m.group(1)
        unit = canonical_unit(m.group(2))
        facts.append(f"{num}{unit}")
    return facts


def normalize_evidence(text: str) -> str:
    """Evidence-side normalisation consistent with extract_facts()."""
    s = normalize_text(text)
    # canonical units on the evidence side: 日 -> 天, 个工作日 -> 工作日
    s = re.sub(r"(\d)\s*日", r"\1天", s)
    s = s.replace("个工作日", "工作日")
    return s


def bigrams(text: str) -> set[str]:
    s = re.sub(r"[^\u4e00-\u9fffa-zA-Z0-9%.]", "", normalize_text(text))
    return {s[i:i + 2] for i in range(len(s) - 1)} if len(s) >= 2 else ({s} if s else set())


def fact_supported(fact: str, evidence_norm: str, evidence_numbers: set[str]) -> bool:
    """Exact value+unit match; fall back to unit proximity or bare amount for 元."""
    if fact in evidence_norm:
        return True
    m = re.match(r"(\d+(?:\.\d+)?(?:[-~—至]\d+(?:\.\d+)?)?)(.+)$", fact)
    if not m:
        return False
    value, unit = m.group(1), m.group(2)
    if unit == "元" and value in evidence_numbers:
        return True
    for mm in re.finditer(re.escape(value), evidence_norm):
        tail = evidence_norm[mm.end():mm.end() + 14]
        if unit in tail:
            return True
    return False


def numbers_in(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:\.\d+)?", text or ""))


CHUNK_ID_RE = re.compile(r"\b[a-z][a-z0-9]*(?:_[a-z0-9]+)*_[0-9a-f]{8}_\d{2}\b")


def clause_support(clause: str, evidence_norm: str) -> float:
    bg = bigrams(clause)
    if not bg:
        return 1.0
    return sum(1 for g in bg if g in evidence_norm) / len(bg)


def split_clauses(answer: str) -> list[str]:
    parts = re.split(r"[。！？；\n]", answer or "")
    return [p.strip(" ，,；;：:") for p in parts if len(p.strip(" ，,；;：:")) >= 4]


def main() -> None:
    from app.config.settings import get_settings
    from app.providers.embeddings import build_embedding_provider
    from app.retrieval.ingest import ingest_to_memory

    settings = get_settings()
    assert not settings.llm_configured, "LLM key must be empty: this evaluation does not call any generation model"
    embedder = build_embedding_provider(settings)

    exp5 = json.loads((REPO / "results" / "exp5_llm_eval_latest.json").read_text(encoding="utf-8")) \
        if (REPO / "results" / "exp5_llm_eval_latest.json").exists() else \
        json.loads((_P1 / "results" / "exp5_llm_eval_latest.json").read_text(encoding="utf-8"))

    import asyncio

    async def build_chunk_map():
        _, _, chunks = await ingest_to_memory(str(REPO / "knowledge"), embedder)
        return {c.chunk_id: c for c in chunks}

    chunk_map = asyncio.run(build_chunk_map())
    missing_ids = set()

    def evidence_for(row: dict) -> tuple[str, str, list[str]]:
        """Return (evidence_text, basis, resolved_inline_ids)."""
        ids = [c for c in row.get("chunk_ids", []) if c in chunk_map]
        cited_docs = set(row.get("citation_doc_stems") or [])
        inline_ids = [c for c in CHUNK_ID_RE.findall(row.get("answer", "")) if c in chunk_map]
        cited = [c for c in ids if chunk_map[c].document_id.rsplit("_", 1)[0] in cited_docs]
        if cited:
            basis = "cited"
        elif inline_ids:
            basis = "inline_chunk_ids"
            cited = inline_ids
        elif ids:
            basis = "all_retrieved(no citation metadata)"
            cited = ids
        else:
            basis = "none"
        return "".join(chunk_map[c].content for c in cited), basis, inline_ids

    out = {"experiment": "independent deterministic answer evaluation (numeric fact grounding + clause lexical support)",
           "generated_at": datetime.now().isoformat(timespec="seconds"),
           "embedding_backend": getattr(embedder, "backend", None),
           "note": "No LLM is called. Numeric facts are extracted with regex after Chinese-numeral/spacing normalisation; "
                   "evidence = chunks of cited documents, else chunk ids written inline in the answer, else all retrieved chunks. "
                   "Clause support is character-bigram containment against that evidence text.",
           "arms": {}}

    for arm, key in (("fixed", "rows_fixed"), ("adaptive", "rows_adaptive")):
        rows = exp5["fixed_vs_adaptive_65"][key]
        per_row = []
        for r in rows:
            ev_cited, basis, inline_ids = evidence_for(r)
            ev_cited_n = normalize_evidence(ev_cited)
            ev_nums = numbers_in(ev_cited_n)
            for cid in r.get("chunk_ids", []):
                if cid not in chunk_map:
                    missing_ids.add(cid)
            facts = extract_facts(r["answer"])
            supported, unsupported = [], []
            for f in facts:
                (supported if fact_supported(f, ev_cited_n, ev_nums) else unsupported).append(f)
            clauses = split_clauses(r["answer"])
            sup_ratios = [clause_support(c, ev_cited_n) for c in clauses]
            judge_ok = bool((r.get("faithfulness") or {}).get("supported"))
            per_row.append({
                "id": r["id"], "query": r["query"], "strategy": r.get("strategy"),
                "answer_chars": len(r["answer"]),
                "evidence_basis": basis, "inline_chunk_ids": inline_ids,
                "facts": facts, "facts_supported": supported, "facts_unsupported": unsupported,
                "fact_grounded": (len(unsupported) == 0),
                "n_clauses": len(clauses),
                "clause_support_mean": round(sum(sup_ratios) / len(sup_ratios), 4) if sup_ratios else None,
                "clause_support_ge_0.5": sum(1 for x in sup_ratios if x >= 0.5),
                "judge_faithful": judge_ok,
                "judge_faithfulness_raw": r.get("faithfulness"),
                "self_corrected": r.get("self_corrected"),
                "unsupported_examples": [
                    {"clause": c, "score": round(s, 3)}
                    for c, s in zip(clauses, sup_ratios) if s < 0.35
                ][:5],
            })
        n = len(per_row)
        verifiable = [x for x in per_row if x["evidence_basis"] != "none"]
        total_facts = sum(len(x["facts"]) for x in verifiable)
        sup_facts = sum(len(x["facts_supported"]) for x in verifiable)
        total_clauses = sum(x["n_clauses"] for x in per_row)
        sup_clauses = sum(x["clause_support_ge_0.5"] for x in per_row)
        basis_counts = {}
        for x in per_row:
            basis_counts[x["evidence_basis"]] = basis_counts.get(x["evidence_basis"], 0) + 1
        summary = {
            "n_answers": n,
            "evidence_basis_counts": basis_counts,
            "answers_with_facts": sum(1 for x in per_row if x["facts"]),
            "answers_all_facts_supported": sum(1 for x in verifiable if x["fact_grounded"] and x["facts"]),
            "numeric_facts_total": total_facts,
            "numeric_facts_supported": sup_facts,
            "numeric_fact_support_rate": round(sup_facts / total_facts, 4) if total_facts else None,
            "answers_with_unsupported_fact": [x["id"] for x in per_row if x["facts_unsupported"]],
            "clauses_total": total_clauses,
            "clauses_support_ge_0.5": sup_clauses,
            "clause_support_rate": round(sup_clauses / total_clauses, 4) if total_clauses else None,
            "judge_faithful_answers": sum(1 for x in per_row if x["judge_faithful"]),
            "judge_faithful_rate": round(sum(1 for x in per_row if x["judge_faithful"]) / n, 4),
            "judge_faithful_but_unsupported_fact": [
                x["id"] for x in per_row if x["judge_faithful"] and x["facts_unsupported"]
            ],
            "no_evidence_rows": [x["id"] for x in per_row if x["evidence_basis"] == "none"],
        }
        by_strategy = {}
        for x in per_row:
            s = x.get("strategy") or "unknown"
            b = by_strategy.setdefault(s, {"n": 0, "facts": 0, "facts_sup": 0, "clauses": 0, "clauses_sup": 0})
            b["n"] += 1
            b["facts"] += len(x["facts"])
            b["facts_sup"] += len(x["facts_supported"])
            b["clauses"] += x["n_clauses"]
            b["clauses_sup"] += x["clause_support_ge_0.5"]
        out["arms"][arm] = {"summary": summary, "by_strategy": by_strategy, "rows": per_row}
        print(f"[{arm}] n={n} fact_support={summary['numeric_fact_support_rate']} "
              f"({sup_facts}/{total_facts}) answers_with_unsupported={len(summary['answers_with_unsupported_fact'])} "
              f"clause>=0.5={summary['clause_support_rate']} judge_faithful={summary['judge_faithful_rate']} "
              f"bases={basis_counts}")

    out["missing_chunk_ids"] = sorted(missing_ids)
    stamp = datetime.now().strftime("%Y%m%dT%H%M%S")
    text = json.dumps(out, ensure_ascii=False, indent=2)
    (OUT / f"exp10_independent_answer_eval_{stamp}.json").write_text(text, encoding="utf-8")
    (OUT / "exp10_independent_answer_eval_latest.json").write_text(text, encoding="utf-8")

    # compact per-sample csv for the two arms
    import csv
    csv_path = OUT / "exp10_independent_answer_eval_latest.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["arm", "id", "query", "strategy", "n_facts", "n_facts_supported", "unsupported_facts",
                    "n_clauses", "clauses_ge_0.5", "clause_support_rate", "judge_faithful"])
        for arm in ("fixed", "adaptive"):
            for x in out["arms"][arm]["rows"]:
                w.writerow([arm, x["id"], x["query"], x["strategy"], len(x["facts"]), len(x["facts_supported"]),
                            "|".join(x["facts_unsupported"]), x["n_clauses"], x["clause_support_ge_0.5"],
                            round(x["clause_support_ge_0.5"] / x["n_clauses"], 4) if x["n_clauses"] else "",
                            x["judge_faithful"]])
    print("saved", OUT / "exp10_independent_answer_eval_latest.json", csv_path)


if __name__ == "__main__":
    main()
