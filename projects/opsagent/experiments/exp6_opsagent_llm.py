"""Exp6: OpsAgent real-LLM root-cause diagnosis (pure LLM vs deterministic rules vs rule+Agent).

The project's LLM graph (agent.py) is wired to DeepSeek through its OpenAI-compatible
endpoint by patching `agent._build_llm` in this process only (upstream files untouched).
Credentials are read from the adaptive-rag local .env
(D:/ResumeArchive/projects/adaptive-rag/source/.env, overridable via ADAPTIVE_RAG_ENV)
and never printed.

Run (local archive layout):
  cd D:/ResumeArchive/projects/opsagent/source
  D:/ResumeArchive/venvs/ops312/Scripts/python.exe ../experiments/exp6_opsagent_llm.py
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
EXP = _P1
sys.path.insert(0, str(PROJECT))

from mcp_tools.log_analyzer import analyze_log_for_issues  # noqa: E402

OUT = EXP / "results"
OUT.mkdir(parents=True, exist_ok=True)


def load_deepseek_key() -> str:
    for line in Path(os.environ.get("ADAPTIVE_RAG_ENV", r"D:/ResumeArchive/projects/adaptive-rag/source/.env")).read_text(encoding="utf-8").splitlines():
        if line.startswith("DEEPSEEK_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("no key")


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
    "clean_build.log": None,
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


def classify(text: str) -> str:
    low = (text or "").lower()
    for kind, pat in KIND_PATTERNS:
        if re.search(pat, low):
            return kind
    return "unknown"

VALID_KINDS = {
    "dependency_version_error", "docker_build_error", "health_check_failed", "helm_error",
    "kubernetes_error", "oom_killed", "missing_dependency", "registry_error", "syntax_error",
    "terraform_error", "test_failure", "timeout", "clean",
}

def root_cause_line(rca: str) -> str:
    """Agent RCA has a fixed template; classify the stated root cause, not the whole report."""
    m = re.search(r"\*\*Root Cause:\*\*\s*(.+)", rca or "")
    return m.group(1).strip() if m else (rca or "")

def classify_pure(text: str) -> str:
    """Pure-LLM arm outputs JSON with an explicit root_cause_kind: use that label first."""
    try:
        js = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
        k = str(js.get("root_cause_kind", "")).strip().lower()
        if k in VALID_KINDS:
            return k
    except Exception:  # noqa: BLE001
        pass
    return classify(text)



def evidence_hit(fixture: str, text: str) -> bool:
    low = (text or "").lower()
    return any(k.lower() in low for k in EVIDENCE.get(fixture, []))


def main() -> None:
    key = load_deepseek_key()
    from langchain_core.callbacks import BaseCallbackHandler
    from langchain_openai import ChatOpenAI

    # Dependency drift: langchain-mcp-adapters (0.1.x) needs mcp 1.x while fastmcp 4.x needs mcp 2.x.
    # Shim the MCP client with the same tool functions wrapped as LangChain tools (transport only).
    import types

    from langchain_core.tools import StructuredTool

    class _LocalMCPShim:
        def __init__(self, configs):  # noqa: ANN001
            self.configs = configs

        async def get_tools(self):
            from mcp_tools.git_server import get_git_blame, get_git_diff, get_recent_commits
            from mcp_tools.workspace_server import analyze_log_issues, list_workspace_files, read_build_log

            funcs = [read_build_log, list_workspace_files, analyze_log_issues,
                     get_git_diff, get_git_blame, get_recent_commits]
            return [StructuredTool.from_function(f, name=f.__name__, description=(f.__doc__ or "")[:400])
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
            self.prompt += int(usage.get("prompt_tokens", 0) or 0)
            self.completion += int(usage.get("completion_tokens", 0) or 0)
            self.total += int(usage.get("total_tokens", 0) or 0)

        def snap(self) -> dict:
            return {"calls": self.calls, "prompt_tokens": self.prompt,
                    "completion_tokens": self.completion, "total_tokens": self.total}

    current: dict = {"counter": None}
    base_url = "https://api.deepseek.com"

    def patched_build_llm(provider, model, api_key, max_tokens):  # noqa: ANN001
        cbs = [current["counter"]] if current["counter"] is not None else []
        return ChatOpenAI(model=model or "deepseek-chat", base_url=base_url, api_key=key,
                          max_tokens=max_tokens, temperature=0, callbacks=cbs, timeout=90, max_retries=2)

    ops_agent._build_llm = patched_build_llm

    PURE_SYSTEM = (
        "你是 CI/CD 故障诊断专家。阅读构建日志，输出 JSON："
        '{"root_cause_kind": "<dependency_version_error|docker_build_error|health_check_failed|helm_error|'
        'kubernetes_error|oom_killed|missing_dependency|registry_error|syntax_error|terraform_error|'
        'test_failure|timeout|clean>", "root_cause": "一句话根因", "evidence_line": "日志中的关键错误行"}'
    )

    async def pure_llm(log_text: str) -> tuple[str, Counter]:
        ctr = Counter()
        llm = ChatOpenAI(model="deepseek-chat", base_url=base_url, api_key=key, max_tokens=500,
                         temperature=0, callbacks=[ctr], timeout=90, max_retries=2)
        resp = await llm.ainvoke([("system", PURE_SYSTEM), ("user", log_text[:12000])])
        return resp.content, ctr

    async def run_all() -> None:
        fixtures = PROJECT / "tests/fixtures"
        out: dict = {"meta": {
            "started_at": datetime.now().isoformat(timespec="seconds"),
            "model": "deepseek-chat",
            "llm_endpoint": base_url,
            "agent_patch": "agent._build_llm replaced in-process with ChatOpenAI(base_url=DeepSeek)",
            "kind_classifier": "pure-LLM: explicit root_cause_kind field from its JSON (regex fallback); agent: regex on the Root Cause sentence only; rule: analyzer kind",
        }, "rows": []}

        _limit = int(os.environ.get('EXP6_LIMIT', '0') or 0)
        _items = list(EXPECTED.items())[:_limit] if _limit else list(EXPECTED.items())
        for name, expected in _items:
            path = fixtures / name
            text = path.read_text(encoding="utf-8", errors="ignore")
            # deterministic rules
            t0 = time.perf_counter()
            issues = analyze_log_for_issues(text)
            rule_ms = (time.perf_counter() - t0) * 1000
            rule_kind = issues[0].kind.value if issues else "clean"
            rule_text = (issues[0].line + " | " + (issues[0].detail or "")) if issues else "no issues detected"

            # pure LLM
            current["counter"] = None
            t0 = time.perf_counter()
            pure_text, pure_ctr = await pure_llm(text)
            pure_ms = (time.perf_counter() - t0) * 1000
            pure_kind = classify_pure(pure_text)

            # rule + agent (MCP tools + LLM graph)
            agent_ctr = Counter()
            current["counter"] = agent_ctr
            t0 = time.perf_counter()
            err = None
            try:
                rca = await ops_agent.run_agent(
                    log_path=str(path), workspace_path=str(PROJECT),
                    provider="openai", model="deepseek-chat", investigate_model="deepseek-chat",
                    api_key=key, verbose=False,
                )
            except Exception as exc:  # noqa: BLE001
                rca, err = "", f"{type(exc).__name__}: {str(exc)[:300]} | {traceback.format_exc()[-600:]}"
                print(traceback.format_exc()[-1500:], flush=True)
            agent_ms = (time.perf_counter() - t0) * 1000
            agent_rc_line = root_cause_line(rca)
            agent_kind = classify(agent_rc_line) if rca else "error"
            if agent_kind == "unknown" and rca:
                agent_kind = classify(rca)
            agent_root = agent_rc_line[:300]

            row = {
                "fixture": name, "expected": expected or "clean",
                "rule": {"kind": rule_kind, "correct": (rule_kind == (expected or "clean")),
                         "evidence_hit": evidence_hit(name, rule_text), "latency_ms": round(rule_ms, 2),
                         "text": rule_text[:300]},
                "pure_llm": {"kind": pure_kind, "correct": (pure_kind == (expected or "clean")),
                             "evidence_hit": evidence_hit(name, pure_text), "latency_ms": round(pure_ms, 1),
                             "tokens": pure_ctr.snap(), "text": pure_text[:500]},
                "rule_plus_agent": {"kind": agent_kind, "correct": (agent_kind == (expected or "clean")),
                                    "evidence_hit": evidence_hit(name, rca), "latency_ms": round(agent_ms, 1),
                                    "tokens": agent_ctr.snap(), "root_cause": agent_root,
                                    "error": err, "text": rca[:1200]},
            }
            out["rows"].append(row)
            print(f"{name:32s} exp={row['expected']:24s} rule={rule_kind:24s} pure={pure_kind:24s} "
                  f"agent={agent_kind:24s} tok(p/a)={pure_ctr.total}/{agent_ctr.total} "
                  f"ms(p/a)={pure_ms:.0f}/{agent_ms:.0f} {err or ''}", flush=True)

        rows = out["rows"]
        failure_rows = [r for r in rows if r["expected"] != "clean"]
        clean_rows = [r for r in rows if r["expected"] == "clean"]

        def summary(key_: str, subset: list[dict]) -> dict:
            n = len(subset)
            return {
                "n": n,
                "root_cause_accuracy": round(sum(r[key_]["correct"] for r in subset) / n, 4) if n else None,
                "evidence_hit_rate": round(sum(r[key_]["evidence_hit"] for r in subset) / n, 4) if n else None,
                "avg_tokens": round(sum(r[key_]["tokens"]["total_tokens"] for r in subset) / n, 1)
                if subset and "tokens" in subset[0][key_] else None,
                "avg_latency_ms": round(sum(r[key_]["latency_ms"] for r in subset) / n, 1) if n else None,
            }

        out["summary"] = {
            "failures_13": {k: summary(k, failure_rows) for k in ("rule", "pure_llm", "rule_plus_agent")},
            "clean_1": {k: summary(k, clean_rows) for k in ("rule", "pure_llm", "rule_plus_agent")},
            "all_14": {k: summary(k, rows) for k in ("rule", "pure_llm", "rule_plus_agent")},
        }
        out["meta"]["finished_at"] = datetime.now().isoformat(timespec="seconds")
        stamp = datetime.now().strftime("%Y%m%dT%H%M%S")
        text_out = json.dumps(out, ensure_ascii=False, indent=2)
        (OUT / f"exp6_opsagent_llm_{stamp}.json").write_text(text_out, encoding="utf-8")
        (OUT / "exp6_opsagent_llm_latest.json").write_text(text_out, encoding="utf-8")
        print(json.dumps(out["summary"], ensure_ascii=False, indent=1), flush=True)
        print("saved", OUT / "exp6_opsagent_llm_latest.json", flush=True)

    asyncio.run(run_all())


if __name__ == "__main__":
    main()
