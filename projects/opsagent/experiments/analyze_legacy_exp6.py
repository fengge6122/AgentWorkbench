"""Forensics on the four legacy exp6 rounds (runs of 2026-12-28).

The legacy summary treated the four rounds as "Agent accuracy fluctuates
0 / 7 / 9 / 13".  This script re-reads the same four JSON files and splits every
scored failure into:
  * infrastructure_exception  - the run never produced an RCA (graph raised)
  * scoring_artifact          - a correct RCA was mapped to the wrong label by
                                the legacy keyword post-classifier
  * model_error               - the RCA itself was semantically wrong

Semantic labels below are a manual review of the stored Root Cause sentences
(they are stored truncated to 300 chars, full RCA to 1200 chars).  The script
also re-applies the current exp6 classify() to the stored Root Cause sentence
to show how often the legacy stored label disagrees with its own text.

Run from the opsagent project root:
  <venv>/python.exe experiments/analyze_legacy_exp6.py
"""
from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

ARCHIVE_RESULTS = Path(os.environ.get("OPSAGENT_LEGACY_RESULTS", r"D:/ResumeArchive/projects/opsagent/results"))
OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)

FILES = [
    ("round1", "exp6_opsagent_llm_20261228T184355.json"),
    ("round2", "exp6_opsagent_llm_20261228T184741.json"),
    ("round3", "exp6_opsagent_llm_20261228T185129.json"),
    ("round4", "exp6_opsagent_llm_20261228T185848.json"),
]

# Manual semantic review of each legacy scored failure (round -> fixture -> entry).
# semantic_correct=True means the stored RCA text already names the right root cause.
SEMANTIC = {
    ("round2", "dependency_version_error.log"): (True, "says fastapi==0.100.99 does not exist on PyPI"),
    ("round2", "docker_build_error.log"): (True, "says Docker build failed at pip step, exit code 1"),
    ("round2", "health_check_failed.log"): (True, "readiness/liveness probes refused, rollout exceeded deadline (borderline health vs k8s label)"),
    ("round2", "k8s_crash_loop.log"): (True, "CrashLoopBackOff, exit code 1, rollout blocked"),
    ("round2", "python_import_error.log"): (True, "redis not installed causes ModuleNotFoundError"),
    ("round2", "syntax_error.log"): (True, "SyntaxError missing trailing colon"),
    ("round2", "clean_build.log"): (True, "states no failure exists, clean passing build"),
    ("round3", "docker_build_error.log"): (True, "Docker build failed at pip install step"),
    ("round3", "health_check_failed.log"): (True, "container never became healthy, /health 503, rollout stalled"),
    ("round3", "k8s_crash_loop.log"): (True, "container crash-looping, rollout timeout"),
    ("round3", "clean_build.log"): (True, "states no failure exists, clean passing test run"),
    ("round3", "test_failure.log"): (False, "claims the log is a static fixture, not a real failure (model judgement error)"),
}

KIND_PATTERNS = [
    ("clean", r"no failure exists|no error|no failure|clean build|build succeeded|all tests passed"),
    ("oom_killed", r"oomkilled|out of memory|\boom\b|memory limit|exceeded its memory"),
    ("missing_dependency", r"modulenotfound|no module named|importerror|missing module|is not installed|not installed"),
    ("syntax_error", r"syntaxerror|syntax error|missing.{0,20}colon"),
    ("terraform_error", r"terraform|invalidparametervalueexception|\biam\b"),
    ("helm_error", r"helm|upgrade failed"),
    ("dependency_version_error", r"no matching distribution|could not find a version|eresolve|dependency version|version conflict|does not exist on pypi|non-existent version|pypi|not a valid version|invalid version"),
    ("docker_build_error", r"docker build|failed to build|failed to solve|dockerfile|image build"),
    ("health_check_failed", r"health check|health_check|readiness probe|liveness|became healthy|unhealthy|health endpoint|/health"),
    ("kubernetes_error", r"crashloop|crash-loop|imagepull|progress deadline|kubectl|\bpod\b|\bpods\b|deployment|rollout"),
    ("registry_error", r"unauthorized|authentication required|docker login|container registry|ghcr|registry authentication|registry login"),
    ("timeout", r"timeout|timed out|time out"),
    ("test_failure", r"pytest|failed\b|assertion|test failure|test_"),
]


def classify_current(text: str) -> str:
    low = (text or "").lower()
    for kind, pat in KIND_PATTERNS:
        if re.search(pat, low):
            return kind
    return "unknown"


def main() -> None:
    out = {"experiment": "legacy exp6 four-round forensics", "generated_at": datetime.now().isoformat(timespec="seconds"),
           "rounds": {}}
    totals = {"runs": 0, "correct": 0, "infrastructure_exception": 0, "scoring_artifact": 0, "model_error": 0}
    for tag, fname in FILES:
        path = ARCHIVE_RESULTS / fname
        d = json.loads(path.read_text(encoding="utf-8"))
        rows = d["rows"]
        rec = {"file": fname, "rows": len(rows), "reported_correct": 0, "semantic_correct": 0,
               "failures": []}
        for r in rows:
            totals["runs"] += 1
            a = r["rule_plus_agent"]
            expected = r["expected"]
            rec["reported_correct"] += int(bool(a["correct"]))
            if a["correct"]:
                totals["correct"] += 1
                rec["semantic_correct"] += 1
                continue
            if a.get("error"):
                cat = "infrastructure_exception"
                note = str(a["error"])[:120]
                sem = None
            else:
                sem, note = SEMANTIC.get((tag, r["fixture"]), (None, "unreviewed"))
                cat = "scoring_artifact" if sem else ("model_error" if sem is False else "unreviewed")
            totals[cat] = totals.get(cat, 0) + 1
            if sem:
                rec["semantic_correct"] += 1
            rc_line = a.get("root_cause") or ""
            rec["failures"].append({
                "fixture": r["fixture"], "expected": expected, "stored_kind": a["kind"],
                "category": cat, "semantic_correct": sem, "note": note,
                "reclassify_stored_root_cause_with_current_classifier": classify_current(rc_line),
                "tokens_total_round": a.get("tokens", {}).get("total_tokens"),
            })
        out["rounds"][tag] = rec
        print(f"{tag}: reported {rec['reported_correct']}/14, semantic {rec['semantic_correct']}/14, "
              f"failures={len(rec['failures'])} cats={[f['category'] for f in rec['failures']]}")

    out["totals"] = totals
    out["conclusion"] = (
        "Of 12 legacy scored Agent failures: 11 were scoring artifacts (a correct RCA mapped to a wrong label by the "
        "keyword post-classifier) and 1 was a genuine model error; one further whole round (14 runs) aborted with graph "
        "exceptions before any RCA existed. The naive '0/7/9/13 fluctuation' therefore blends three different causes."
    )
    (OUT / "exp6_legacy_forensics.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("totals:", totals)
    print("saved", OUT / "exp6_legacy_forensics.json")


if __name__ == "__main__":
    main()
