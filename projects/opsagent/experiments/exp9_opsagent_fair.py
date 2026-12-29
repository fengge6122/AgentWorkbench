"""Exp9: OpsAgent three-arm fair comparison (rules / pure LLM / rule+Agent).

Why this experiment exists
--------------------------
The earlier exp6 runs (4 rounds) reported wildly different Agent accuracy
(0/13, 7/13, 9/13, 13/13). Forensics on those JSON files shows three distinct
causes that were mixed together: (a) one whole round aborted with graph
exceptions (0/13), (b) rounds 2-3 scored correct RCA reports as wrong because a
keyword regex post-classifier matched unrelated words (e.g. "oom" inside a
sentence, the report's evidence block), and (c) only one row was an actual
model judgement error.  exp6 also leaked the answer through the log file name
(``tests/fixtures/test_failure.log``) and used different prompts / truncation
for the three arms.

This script re-runs the comparison with:
  * a neutral, identically named log path for every case (``ws/logs/build_XX.log``)
    inside a neutral git workspace, so neither the file name nor the repo path
    leaks the label;
  * one unified label space (the 18 ``IssueKind`` values of the upstream
    analyzer + ``clean``) and one output schema for all arms;
  * the same model (deepseek-chat, temperature 0) for both LLM arms;
  * an error taxonomy recorded per run: ok / model_error / parse_error /
    graph_exception / rule_exception / api_error, plus tool-call counters;
  * repeated rounds on two sets: the 14 project fixtures (easy) and the 16
    hand-written adversarial logs from exp_opsagent.py (hard, cross-tool).

The only in-process patches to upstream files are:
  * ``agent._build_llm`` -> ChatOpenAI(base_url=DeepSeek) (credentials from env)
  * ``agent.SYSTEM_PROMPT`` += one output-format line asking for
    ``**RootCauseKind:** <label>`` (so the Agent's label is parsed exactly, not
    guessed by a keyword regex)
  * ``langchain_mcp_adapters`` -> local tool shim (dependency drift, transport
    only; the six tool functions are untouched).

Run from the opsagent project root:
  <venv>/python.exe experiments/exp9_opsagent_fair.py
  # rerun only the adversarial set (e.g. after the API balance was refilled) and
  # merge those rows back into a previous complete result:
  <venv>/python.exe experiments/exp9_opsagent_fair.py --sets adversarial --rounds-std 0 \
      --rounds-hard 2 --merge-from results/exp9_opsagent_fair_latest.json
"""
from __future__ import annotations

import argparse
import asyncio
import functools
import importlib.util
import json
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import traceback
import types
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
sys.path.insert(0, str(PROJECT))

OUT = _P1 / "results"
OUT.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Cases
# ---------------------------------------------------------------------------

EXPECTED = {
    "dependency_version_error.log": "dependency_version_error",
    "docker_build_error.log": "docker_build_error",
    "health_check_failed.log": "health_check_failed",
    "helm_upgrade_failed.log": "helm_error",
    "k8s_crash_loop.log": "kubernetes_error",
    "k8s_image_pull_error.log": "kubernetes_error",
    "oom_killed.log": "oom_killed",
    "python_import_error.log": "missing_dependency",
    "registry_auth_error.log": "registry_error",
    "syntax_error.log": "syntax_error",
    "terraform_error.log": "terraform_error",
    "test_failure.log": "test_failure",
    "timeout.log": "timeout",
    "clean_build.log": "clean",
}

EVIDENCE = {
    "dependency_version_error.log": ["No matching distribution", "Could not find a version", "fastapi==0.100.99"],
    "docker_build_error.log": ["failed to build", "failed to solve", "dockerfile", "exit code 1"],
    "health_check_failed.log": ["progress deadline", "health", "api-service"],
    "helm_upgrade_failed.log": ["UPGRADE FAILED", "helm"],
    "k8s_crash_loop.log": ["progress deadline", "crashloop", "api-service", "deployment"],
    "k8s_image_pull_error.log": ["imagepull", "progress deadline", "worker", "deployment"],
    "oom_killed.log": ["OOMKilled", "out of memory", "OOM"],
    "python_import_error.log": ["ModuleNotFoundError", "No module named", "import"],
    "registry_auth_error.log": ["unauthorized", "authentication", "registry", "docker login"],
    "syntax_error.log": ["SyntaxError", "syntax"],
    "terraform_error.log": ["InvalidParameterValueException", "terraform", "lambda", "permission"],
    "test_failure.log": ["test_login_missing_token", "test_refund", "FAILED", "pytest"],
    "timeout.log": ["timeout", "timed out", "test_external_api_sync"],
    "clean_build.log": ["no error", "clean", "success", "passed", "no failure"],
}

# evidence keywords for the hand-written adversarial logs (x01..x16)
EXTRA_EVIDENCE = {
    "x01_clean_pytest_zero_failed": ["12 passed", "collected 12", "passed"],
    "x02_clean_npm_build": ["built in", "0 errors", "vite"],
    "x03_clean_docker_build": ["Successfully built", "Successfully tagged", "FROM"],
    "x04_clean_timeout_config": ["server started", "healthcheck ok", "shutdown complete"],
    "x05_clean_error_handling_word": ["0 errors", "Build succeeded", "middleware"],
    "x06_clean_exit_code_zero": ["40 passed", "0 failed", "successfully"],
    "x07_go_build_undefined": ["undefined: models.UserProfile", "user.go:42", "Error 1"],
    "x08_maven_test_failure": ["OrderServiceTest.testCancelPaidOrder", "expected:<CANCELLED>", "BUILD FAILURE"],
    "x09_npm_eresolve": ["ERESOLVE", "react@18.3.1", "react-dom@19.0.0"],
    "x10_oom_then_cascade": ["heap out of memory", "OOMKilled", "Killed process"],
    "x11_retry_then_real_failure": ["test_invoice_rounding", "FAILED", "AssertionError"],
    "x12_many_errors_cap": ["failed to upload artifact", "shard", "ERROR"],
    "x13_actions_cancelled": ["canceled", "exit code 143", "The operation was canceled"],
    "x14_pip_build_wheel": ["Could not build wheels", "lxml", "subprocess-exited-with-error"],
    "x15_git_fatal_auth": ["Authentication failed", "Invalid username or password", "fatal:"],
    "x16_clean_word_error_in_test_name": ["2 passed", "PASSED", "test_errors.py"],
}


def load_extra() -> list[tuple[str, str, str | None, str]]:
    """Import EXTRA from exp_opsagent.py without running its main()."""
    path = Path(__file__).resolve().parent / "exp_opsagent.py"
    spec = importlib.util.spec_from_file_location("_exp_opsagent", path)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return list(mod.EXTRA)


def build_cases() -> tuple[list[dict], list[dict]]:
    fix = PROJECT / "tests/fixtures"
    std = []
    for i, (name, expected) in enumerate(EXPECTED.items(), start=1):
        std.append({
            "set": "standard", "id": name, "expected": expected,
            "log": (fix / name).read_text(encoding="utf-8", errors="ignore"),
            "evidence": EVIDENCE.get(name, []),
        })
    hard = []
    for i, (cid, label, expected, content) in enumerate(load_extra(), start=101):
        hard.append({
            "set": "adversarial", "id": cid, "expected": expected or "clean",
            "log": content, "evidence": EXTRA_EVIDENCE.get(cid, []),
        })
    return std, hard


ALL_KINDS = [
    "missing_dependency", "dependency_version_error", "python_exception", "test_failure",
    "oom_killed", "process_exit_error", "docker_build_error", "timeout", "permission_error",
    "syntax_error", "fatal_error", "generic_error", "kubernetes_error", "helm_error",
    "terraform_error", "registry_error", "health_check_failed", "infra_error",
]
VALID_LABELS = set(ALL_KINDS) | {"clean"}


def load_deepseek_key() -> str:
    env = os.environ.get("ADAPTIVE_RAG_ENV", r"D:/ResumeArchive/projects/adaptive-rag/source/.env")
    for line in Path(env).read_text(encoding="utf-8").splitlines():
        if line.startswith("DEEPSEEK_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("DEEPSEEK_API_KEY not found")


# ---------------------------------------------------------------------------
# Neutral workspace (identical for every case; log name is build_XX.log)
# ---------------------------------------------------------------------------

def make_neutral_workspace(tmp: Path) -> tuple[Path, Path]:
    ws = tmp / "ws"
    (ws / "logs").mkdir(parents=True)
    (ws / "app").mkdir()
    (ws / "README.md").write_text("# demo-service\n\nFastAPI demo service used by the CI pipeline.\n", encoding="utf-8")
    (ws / "requirements.txt").write_text("fastapi==0.101.0\nuvicorn[standard]==0.29.0\n", encoding="utf-8")
    (ws / "app" / "main.py").write_text(
        "from fastapi import FastAPI\n\napp = FastAPI()\n\n\n@app.get('/health')\ndef health():\n    return {'status': 'ok'}\n",
        encoding="utf-8",
    )
    env = {**os.environ, "GIT_AUTHOR_NAME": "ci", "GIT_AUTHOR_EMAIL": "ci@example.com",
           "GIT_COMMITTER_NAME": "ci", "GIT_COMMITTER_EMAIL": "ci@example.com"}
    def git(*args):
        return subprocess.run(["git", *args], cwd=ws, env=env, capture_output=True, text=True)
    git("init", "-q")
    git("add", ".")
    git("commit", "-q", "-m", "chore: initial service scaffold")
    (ws / "README.md").write_text("# demo-service\n\nFastAPI demo service used by the CI pipeline.\n\n## Health\n`GET /health`\n", encoding="utf-8")
    git("add", "README.md")
    git("commit", "-q", "-m", "docs: document health endpoint")
    return ws, ws / "logs"


def write_case_log(log_dir: Path, case: dict, idx: int) -> Path:
    # neutral name, identical scheme for every case
    p = log_dir / f"build_{idx:03d}.log"
    p.write_text(case["log"], encoding="utf-8")
    return p


def evidence_hit(case: dict, text: str) -> bool:
    low = (text or "").lower()
    keys = case.get("evidence") or []
    return any(k.lower() in low for k in keys) if keys else False


# ---------------------------------------------------------------------------
# Arm implementations
# ---------------------------------------------------------------------------

def arm_rule(text: str) -> dict:
    from mcp_tools.log_analyzer import analyze_log_for_issues
    t0 = time.perf_counter()
    try:
        issues = analyze_log_for_issues(text)
        ms = (time.perf_counter() - t0) * 1000
        label = issues[0].kind.value if issues else "clean"
        answer = f"{label}: {issues[0].line} {issues[0].detail or ''}" if issues else "no issues detected (clean)"
        return {"label": label, "status": "ok", "error": None, "answer": answer[:2000], "latency_ms": round(ms, 2)}
    except Exception as exc:  # noqa: BLE001
        ms = (time.perf_counter() - t0) * 1000
        return {"label": None, "status": "rule_exception", "error": f"{type(exc).__name__}: {str(exc)[:200]}",
                "answer": "", "latency_ms": round(ms, 2)}


PURE_SYSTEM = (
    "你是 CI/CD 故障诊断专家。阅读构建日志，判断唯一根因类别，并引用日志中的关键错误行。\n"
    "根因类别只能取以下标签之一：\n" + ", ".join(ALL_KINDS) + "。\n"
    "如果日志显示构建/测试全部成功、没有任何故障，根因类别取 clean。\n"
    "只输出一个 JSON 对象，不要额外文字：\n"
    '{"root_cause_kind": "<标签>", "root_cause": "一句话根因", "evidence_line": "日志中的关键错误行原文"}'
)


async def arm_pure_llm(llm_cls, key: str, text: str) -> dict:
    from langchain_core.messages import HumanMessage, SystemMessage
    t0 = time.perf_counter()
    try:
        llm = llm_cls(model="deepseek-chat", base_url="https://api.deepseek.com", api_key=key,
                      max_tokens=400, temperature=0, timeout=90, max_retries=2)
        resp = await llm.ainvoke([SystemMessage(content=PURE_SYSTEM), HumanMessage(content=text[:12000])])
        ms = (time.perf_counter() - t0) * 1000
        content = resp.content if isinstance(resp.content, str) else str(resp.content)
        usage = getattr(resp, "usage_metadata", None) or {}
        tokens = {
            "prompt_tokens": int(usage.get("input_tokens", 0) or 0),
            "completion_tokens": int(usage.get("output_tokens", 0) or 0),
            "total_tokens": int(usage.get("total_tokens", 0) or 0),
        }
        m = re.search(r"\{.*\}", content, re.S)
        label = None
        parse_error = None
        if not m:
            parse_error = "no json object in response"
        else:
            try:
                js = json.loads(m.group(0))
                cand = str(js.get("root_cause_kind", "")).strip().lower()
                if cand in VALID_LABELS:
                    label = cand
                else:
                    parse_error = f"label not in enum: {cand!r}"
            except Exception as exc:  # noqa: BLE001
                parse_error = f"json decode: {type(exc).__name__}"
        return {"label": label, "status": "ok" if label else "parse_error", "error": parse_error,
                "answer": content[:2000], "tokens": tokens, "latency_ms": round(ms, 1)}
    except Exception as exc:  # noqa: BLE001
        ms = (time.perf_counter() - t0) * 1000
        return {"label": None, "status": "api_error", "error": f"{type(exc).__name__}: {str(exc)[:200]}",
                "answer": "", "tokens": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                "latency_ms": round(ms, 1)}


def unwrap_exc(exc: BaseException) -> BaseException:
    seen = set()
    while id(exc) not in seen:
        seen.add(id(exc))
        subs = getattr(exc, "exceptions", None)
        if subs:
            exc = subs[0]
        else:
            break
    return exc


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds-std", type=int, default=3)
    ap.add_argument("--rounds-hard", type=int, default=2)
    ap.add_argument("--limit", type=int, default=0, help="debug: only first N cases per set")
    ap.add_argument("--arms", default="rule,pure,agent")
    ap.add_argument("--sets", default="standard,adversarial",
                    help="comma-separated sets to run: standard,adversarial (others can be merged back with --merge-from)")
    ap.add_argument("--merge-from", default="",
                    help="previous exp9 JSON whose rows for non-selected sets are kept; summary is recomputed over the union")
    ap.add_argument("--out-name", default="",
                    help="write to results/<out-name> instead of the timestamped file + latest (for smoke tests)")
    args = ap.parse_args()
    arms = [a.strip() for a in args.arms.split(",") if a.strip()]
    sets = [s.strip() for s in args.sets.split(",") if s.strip()]
    for s in sets:
        if s not in ("standard", "adversarial"):
            raise SystemExit(f"unknown set {s!r}")

    key = load_deepseek_key()
    from langchain_core.callbacks import BaseCallbackHandler
    from langchain_core.tools import StructuredTool
    from langchain_openai import ChatOpenAI

    tool_events: list[dict] = []

    def wrap_tool(fn):
        @functools.wraps(fn)
        def wrapper(*a, **k):
            t0 = time.perf_counter()
            try:
                out = fn(*a, **k)
                tool_events.append({"tool": fn.__name__, "ok": True, "ms": round((time.perf_counter() - t0) * 1000, 1)})
                return out
            except Exception as exc:  # noqa: BLE001
                tool_events.append({"tool": fn.__name__, "ok": False, "ms": round((time.perf_counter() - t0) * 1000, 1),
                                    "error": f"{type(exc).__name__}: {str(exc)[:120]}"})
                raise
        return wrapper

    class _LocalMCPShim:
        def __init__(self, configs):  # noqa: ANN001
            self.configs = configs

        async def get_tools(self):
            from mcp_tools.git_server import get_git_blame, get_git_diff, get_recent_commits
            from mcp_tools.workspace_server import analyze_log_issues, list_workspace_files, read_build_log
            funcs = [read_build_log, list_workspace_files, analyze_log_issues,
                     get_git_diff, get_git_blame, get_recent_commits]
            return [StructuredTool.from_function(wrap_tool(f), name=f.__name__, description=(f.__doc__ or "")[:400])
                    for f in funcs]

    fake_pkg = types.ModuleType("langchain_mcp_adapters")
    fake_client = types.ModuleType("langchain_mcp_adapters.client")
    fake_client.MultiServerMCPClient = _LocalMCPShim
    fake_pkg.client = fake_client
    sys.modules.setdefault("langchain_mcp_adapters", fake_pkg)
    sys.modules["langchain_mcp_adapters.client"] = fake_client

    import agent as ops_agent

    class Counter(BaseCallbackHandler):
        def __init__(self) -> None:
            self.calls = 0
            self.prompt = 0
            self.completion = 0
            self.total = 0

        def on_llm_end(self, response, **kwargs) -> None:  # noqa: ANN001
            self.calls += 1
            usage = {}
            try:
                usage = (response.llm_output or {}).get("token_usage") or {}
            except Exception:  # noqa: BLE001
                usage = {}
            if not usage:
                try:
                    msg = response.generations[0][0].message
                    usage = getattr(msg, "usage_metadata", None) or {}
                except Exception:  # noqa: BLE001
                    usage = {}
            self.prompt += int(usage.get("prompt_tokens", 0) or usage.get("input_tokens", 0) or 0)
            self.completion += int(usage.get("completion_tokens", 0) or usage.get("output_tokens", 0) or 0)
            self.total += int(usage.get("total_tokens", 0) or 0)

        def snap(self) -> dict:
            return {"calls": self.calls, "prompt_tokens": self.prompt,
                    "completion_tokens": self.completion, "total_tokens": self.total}

    current: dict = {"counter": None}

    def patched_build_llm(provider, model, api_key, max_tokens):  # noqa: ANN001
        cbs = [current["counter"]] if current["counter"] is not None else []
        return ChatOpenAI(model=model or "deepseek-chat", base_url="https://api.deepseek.com", api_key=key,
                          max_tokens=max_tokens, temperature=0, callbacks=cbs, timeout=90, max_retries=2)

    ops_agent._build_llm = patched_build_llm

    # Uniform output format for the Agent: one extra line after the RCA report.
    if "RootCauseKind" not in ops_agent.SYSTEM_PROMPT:
        ops_agent.SYSTEM_PROMPT = ops_agent.SYSTEM_PROMPT + (
            "\n\nOUTPUT ADDITION (evaluation schema): after the RCA report, add one final line exactly in the form\n"
            "`**RootCauseKind:** <label>`\n"
            "where <label> is one of: " + ", ".join(ALL_KINDS) + ", clean. "
            "Use `clean` only when the log shows no failure at all.\n"
        )

    async def arm_agent(log_path: Path, workspace: Path) -> dict:
        ctr = Counter()
        current["counter"] = ctr
        tool_events.clear()
        t0 = time.perf_counter()
        err = None
        rca = ""
        try:
            rca = await ops_agent.run_agent(
                log_path=str(log_path), workspace_path=str(workspace),
                provider="openai", model="deepseek-chat", investigate_model="deepseek-chat",
                api_key=key, verbose=False,
            )
        except Exception as exc:  # noqa: BLE001
            root = unwrap_exc(exc)
            err = f"{type(root).__name__}: {str(root)[:250]} (outer {type(exc).__name__})"
            rca = ""
        ms = (time.perf_counter() - t0) * 1000
        usage = ctr.snap()
        events = list(tool_events)
        label = None
        parse_error = None
        if err:
            status = "graph_exception"
        else:
            m = re.search(r"\*\*RootCauseKind:\*\*\s*\*{0,2}([a-zA-Z_]+)", rca or "")
            if not m:
                m = re.search(r"RootCauseKind[:\s\*]*([a-zA-Z_]+)", rca or "")
            if not m:
                parse_error = "no RootCauseKind marker in RCA output"
                status = "parse_error"
            else:
                cand = m.group(1).strip().lower()
                if cand in VALID_LABELS:
                    label = cand
                    status = "ok"
                else:
                    parse_error = f"label not in enum: {cand!r}"
                    status = "parse_error"
        return {"label": label, "status": status, "error": err or parse_error,
                "answer": (rca or "")[:4000], "tokens": usage, "latency_ms": round(ms, 1),
                "tool_calls": len(events), "tool_errors": sum(1 for e in events if not e["ok"]),
                "tool_events": events}

    std, hard = build_cases()
    if args.limit:
        std = std[:args.limit]
        hard = hard[:args.limit]

    cases = std + hard
    plan = []
    if "standard" in sets:
        plan += [("standard", r + 1) for r in range(args.rounds_std)]
    if "adversarial" in sets:
        plan += [("adversarial", r + 1) for r in range(args.rounds_hard)]

    out: dict = {
        "experiment": "opsagent three-arm fair comparison v2 (unified labels/output, neutral workspace, error taxonomy)",
        "started_at": datetime.now().isoformat(timespec="seconds"),
        "meta": {
            "model": "deepseek-chat", "temperature": 0,
            "label_space": ALL_KINDS + ["clean"],
            "sets": {"standard": len(std), "adversarial": len(hard)},
            "rounds": {
                "standard": args.rounds_std if "standard" in sets else 0,
                "adversarial": args.rounds_hard if "adversarial" in sets else 0,
            },
            "ran_in_this_invocation": list(sets),
            "merged_from": args.merge_from or None,
            "provenance": [{
                "sets": list(sets),
                "rounds": {
                    "standard": args.rounds_std if "standard" in sets else 0,
                    "adversarial": args.rounds_hard if "adversarial" in sets else 0,
                },
                "started_at": datetime.now().isoformat(timespec="seconds"),
            }],
            "input_policy": "identical raw log text to all arms; 12000-char cap applies to all (longest log is < 3 KB)",
            "agent_patches_in_process": [
                "agent._build_llm -> ChatOpenAI(deepseek-chat)",
                "agent.SYSTEM_PROMPT += one output-schema line (RootCauseKind)",
                "langchain_mcp_adapters -> local tool shim (transport only)",
            ],
            "neutral_workspace": "ws/logs/build_XXX.log inside a neutral git repo; the fixture name is never shown to any arm",
        },
        "rows": [],
    }

    with tempfile.TemporaryDirectory(prefix="opsagent_fair_") as td:
        ws, log_dir = make_neutral_workspace(Path(td))
        idx_map = {c["id"]: i + 1 for i, c in enumerate(cases)}
        for c in cases:
            write_case_log(log_dir, c, idx_map[c["id"]])

        for set_name, rnd in plan:
            batch = std if set_name == "standard" else hard
            for case in batch:
                lp = log_dir / f"build_{idx_map[case['id']]:03d}.log"
                row = {"set": set_name, "round": rnd, "case": case["id"], "expected": case["expected"], "arms": {}}
                if "rule" in arms:
                    r = arm_rule(case["log"])
                    r["correct"] = (r["label"] == case["expected"])
                    r["evidence_hit"] = evidence_hit(case, r["answer"])
                    row["arms"]["rule"] = r
                if "pure" in arms:
                    r = await arm_pure_llm(ChatOpenAI, key, case["log"])
                    r["correct"] = (r["label"] == case["expected"])
                    r["evidence_hit"] = evidence_hit(case, r["answer"])
                    row["arms"]["pure_llm"] = r
                if "agent" in arms:
                    r = await arm_agent(lp, ws)
                    r["correct"] = (r["label"] == case["expected"])
                    r["evidence_hit"] = evidence_hit(case, r["answer"])
                    row["arms"]["rule_plus_agent"] = r
                out["rows"].append(row)
                def brief(k):
                    a = row["arms"].get(k)
                    if not a:
                        return "-"
                    return f"{a['status']}:{a['label']}({'Y' if a['correct'] else 'N'})"
                print(f"[{set_name[:3]} r{rnd}] {case['id']:34s} exp={case['expected']:24s} "
                      f"rule={brief('rule'):28s} pure={brief('pure_llm'):28s} agent={brief('rule_plus_agent'):28s}",
                      flush=True)

    # ---------------- optional merge with a previous run ----------------
    if args.merge_from:
        prev = json.loads(Path(args.merge_from).read_text(encoding="utf-8"))
        kept = [r for r in prev.get("rows", []) if r["set"] not in sets]
        order = {c["id"]: i for i, c in enumerate(cases)}
        merged = kept + out["rows"]
        merged.sort(key=lambda r: (0 if r["set"] == "standard" else 1, r["round"], order.get(r["case"], 999)))
        out["rows"] = merged
        prev_meta = prev.get("meta", {})
        prov_prev = prev_meta.get("provenance") or [{
            "sets": list(prev_meta.get("ran_in_this_invocation") or ["standard", "adversarial"]),
            "rounds": prev_meta.get("rounds", {}),
            "started_at": prev.get("started_at"),
        }]
        out["meta"]["provenance"] = prov_prev + out["meta"]["provenance"]
        for s in ("standard", "adversarial"):
            out["meta"]["rounds"][s] = len({r["round"] for r in out["rows"] if r["set"] == s})

    # ---------------- summaries ----------------
    def pct(values: list[float], p: float) -> float:
        if not values:
            return 0.0
        ordered = sorted(values)
        i = min(len(ordered) - 1, max(0, round((p / 100) * (len(ordered) - 1))))
        return float(ordered[i])

    def summarize(arm: str, rows: list[dict]) -> dict:
        sub = [r["arms"][arm] for r in rows if arm in r["arms"]]
        n = len(sub)
        if not n:
            return {}
        ok = [s for s in sub if s["status"] == "ok"]
        lat = [s["latency_ms"] for s in sub]
        tok = [s.get("tokens", {}).get("total_tokens", 0) for s in ok] if arm != "rule" else []
        return {
            "runs": n,
            "ok_runs": len(ok),
            "accuracy_overall": round(sum(s["correct"] for s in sub) / n, 4),
            "accuracy_when_ok": round(sum(s["correct"] for s in ok) / len(ok), 4) if ok else None,
            "model_errors": sum(1 for s in ok if not s["correct"]),
            "parse_errors": sum(1 for s in sub if s["status"] == "parse_error"),
            "exceptions": sum(1 for s in sub if s["status"] in ("graph_exception", "rule_exception", "api_error")),
            "evidence_hit_rate": round(sum(s["evidence_hit"] for s in sub) / n, 4),
            "avg_tokens": round(statistics.mean(tok), 1) if tok else None,
            "median_tokens": round(statistics.median(tok), 1) if tok else None,
            "total_tokens": sum(tok) if tok else 0,
            "avg_latency_ms": round(statistics.mean(lat), 1),
            "p50_latency_ms": round(pct(lat, 50), 1),
            "p95_latency_ms": round(pct(lat, 95), 1),
            "avg_tool_calls": round(statistics.mean([s.get("tool_calls", 0) for s in sub]), 2) if arm == "rule_plus_agent" else None,
            "tool_error_runs": sum(1 for s in sub if s.get("tool_errors", 0) > 0) if arm == "rule_plus_agent" else None,
        }

    summary = {}
    for arm in ("rule", "pure_llm", "rule_plus_agent"):
        summary[arm] = {}
        for set_name in ("standard", "adversarial"):
            rows_set = [r for r in out["rows"] if r["set"] == set_name]
            summary[arm][set_name] = summarize(arm, rows_set)
            # per-round accuracy
            rounds = sorted({r["round"] for r in rows_set})
            summary[arm][set_name]["accuracy_by_round"] = [
                round(sum(r["arms"][arm]["correct"] for r in rows_set if r["round"] == rn)
                      / max(1, sum(1 for r in rows_set if r["round"] == rn)), 4)
                for rn in rounds if any(arm in r["arms"] for r in rows_set)
            ]
    # per-case stability
    stability = {}
    for arm in ("rule", "pure_llm", "rule_plus_agent"):
        per_case = {}
        for r in out["rows"]:
            if arm in r["arms"]:
                per_case.setdefault(r["case"], []).append(r["arms"][arm]["correct"])
        stability[arm] = {
            "always_correct": sum(1 for v in per_case.values() if all(v)),
            "always_wrong": sum(1 for v in per_case.values() if not any(v)),
            "mixed": [k for k, v in per_case.items() if any(v) and not all(v)],
        }
    out["summary"] = summary
    out["stability"] = stability
    out["finished_at"] = datetime.now().isoformat(timespec="seconds")

    stamp = datetime.now().strftime("%Y%m%dT%H%M%S")
    text = json.dumps(out, ensure_ascii=False, indent=2)
    if args.out_name:
        (OUT / args.out_name).write_text(text, encoding="utf-8")
        print("saved", OUT / args.out_name)
    else:
        (OUT / f"exp9_opsagent_fair_{stamp}.json").write_text(text, encoding="utf-8")
        (OUT / "exp9_opsagent_fair_latest.json").write_text(text, encoding="utf-8")
    print("\n===== SUMMARY =====")
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    print(json.dumps(stability, ensure_ascii=False, indent=1))
    print("saved", OUT / (args.out_name or "exp9_opsagent_fair_latest.json"))


if __name__ == "__main__":
    asyncio.run(main())
