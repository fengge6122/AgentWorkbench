"""OpsAgent deterministic triage audit: fixtures, adversarial corpus, scaling, MCP tool layer.

No LLM is involved (ANTHROPIC_API_KEY is not configured). The LLM RCA graph is NOT exercised here.
Run with the ops312 venv from the opsagent project root.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import tracemalloc
from datetime import datetime
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
sys.path.insert(0, str(PROJECT))

from mcp_tools.log_analyzer import (  # noqa: E402
    IssueKind,
    analyze_log_for_issues,
    first_error,
    summarize_issues,
)

OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)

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

# --- hand-written additional logs: (id, label, expected_kind_or_None, content) ---
EXTRA = [
    ("x01_clean_pytest_zero_failed", "clean", None,
     "============================= test session starts ==============================\n"
     "platform linux -- Python 3.12.4, pytest-8.3.2\n"
     "collected 12 items\n\n"
     "tests/test_api.py ............                                           [100%]\n\n"
     "============================== 12 passed in 3.21s ==============================\n"
     "Process exited with code 0\n"),
    ("x02_clean_npm_build", "clean", None,
     "> app@1.0.0 build\n> vite build\n\n"
     "vite v5.4.0 building for production...\n"
     "✓ 214 modules transformed.\n"
     "✓ built in 4.12s\n"
     "0 errors, 0 warnings\n"),
    ("x03_clean_docker_build", "clean", None,
     "Step 1/8 : FROM python:3.12-slim\n ---> 1a2b3c4d5e6f\n"
     "Step 8/8 : CMD [\"uvicorn\", \"app.main:app\"]\n ---> Running in 9f8e7d6c5b4a\n"
     "Successfully built 0f1e2d3c4b5a\nSuccessfully tagged app:latest\n"),
    ("x04_clean_timeout_config", "clean", None,
     "[INFO] server started on :8080\n[INFO] request timeout=300s configured\n"
     "[INFO] healthcheck ok\n[INFO] shutdown complete\n"),
    ("x05_clean_error_handling_word", "clean", None,
     "[INFO] Error handling middleware initialized\n[INFO] Loading error_pages.yaml\n"
     "[INFO] 0 errors reported\nBuild succeeded.\n"),
    ("x06_clean_exit_code_zero", "clean", None,
     "npm test finished\nTests: 40 passed, 0 failed\nAll tasks completed successfully\n"
     "Process exited with code 0\n"),
    ("x07_go_build_undefined", "failure", "generic_error",
     "# github.com/acme/service/internal/handler\n"
     "internal/handler/user.go:42:18: undefined: models.UserProfile\n"
     "make: *** [Makefile:18: build] Error 1\n"
     "Process completed with exit code 2.\n"),
    ("x08_maven_test_failure", "failure", "test_failure",
     "[INFO] Running com.acme.OrderServiceTest\n"
     "[ERROR] Tests run: 10, Failures: 1, Errors: 0, Skipped: 0 -- in com.acme.OrderServiceTest\n"
     "[ERROR]   OrderServiceTest.testCancelPaidOrder:88 expected:<CANCELLED> but was:<PAID>\n"
     "[INFO] BUILD FAILURE\nProcess completed with exit code 1.\n"),
    ("x09_npm_eresolve", "failure", "dependency_version_error",
     "npm ERR! code ERESOLVE\nnpm ERR! ERESOLVE unable to resolve dependency tree\n"
     "npm ERR! While resolving: web@0.1.0\nnpm ERR! Found: react@18.3.1\n"
     "npm ERR! Could not resolve dependency: peer react@'^19.0.0' from react-dom@19.0.0\n"
     "npm ERR! Fix the upstream dependency conflict, or retry\n"),
    ("x10_oom_then_cascade", "failure", "oom_killed",
     "Step 4/9 : RUN pytest -q\n ---> Running in abc123\n"
     "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n"
     "Killed process 1024 (node) total-vm:2048000kB\n"
     + "\n".join(f"Error from server (InternalError): pod api-{i} failed: OOMKilled" for i in range(8)) + "\n"),
    ("x11_retry_then_real_failure", "failure", "test_failure",
     "ERROR: retrying download (attempt 1/3): connection reset\n"
     "ERROR: retrying download (attempt 2/3): connection reset\n"
     "[INFO] download ok on attempt 3\n"
     "=========================== short test summary info ============================\n"
     "FAILED tests/test_billing.py::test_invoice_rounding - AssertionError: 0.01 != 0.02\n"
     "1 failed, 57 passed in 12.40s\n"),
    ("x12_many_errors_cap", "failure", "generic_error",
     "\n".join(f"ERROR: shard {i} failed to upload artifact" for i in range(60)) + "\n"),
    ("x13_actions_cancelled", "failure", "timeout",
     "##[error]The operation was canceled.\n"
     "##[error]Process completed with exit code 143.\n"),
    ("x14_pip_build_wheel", "failure", "dependency_version_error",
     "Collecting lxml==5.3.0\n  Using cached lxml-5.3.0.tar.gz\n"
     "ERROR: Could not build wheels for lxml, which is required to install pyproject.toml-based projects\n"
     "error: subprocess-exited-with-error\n"),
    ("x15_git_fatal_auth", "failure", "fatal_error",
     "remote: Invalid username or password.\n"
     "fatal: Authentication failed for 'https://github.com/acme/private.git/'\n"),
    ("x16_clean_word_error_in_test_name", "clean", None,
     "tests/test_errors.py::test_handles_error_response PASSED\n"
     "tests/test_errors.py::test_error_message_format PASSED\n"
     "2 passed in 0.45s\n"),
]


def run_fixtures() -> dict:
    fix = PROJECT / "tests/fixtures"
    rows = []
    for name, expected in EXPECTED.items():
        text = (fix / name).read_text(encoding="utf-8", errors="ignore")
        issues = analyze_log_for_issues(text)
        fe = first_error(text)
        kinds = [i.kind.value for i in issues]
        rows.append({
            "fixture": name, "expected": expected, "detected_any": len(issues) > 0,
            "expected_kind_hit": (expected in kinds) if expected else (len(issues) == 0),
            "issue_count": len(issues), "first_kind": fe.kind.value if fe else None,
            "first_line": fe.line_number if fe else None,
            "first_detail": (fe.detail[:100] if fe else None),
            "kinds": kinds[:6],
        })
    failures = [r for r in rows if r["expected"]]
    return {
        "rows": rows,
        "summary": {
            "total": len(rows),
            "failure_fixtures": len(failures),
            "failure_detected_any": sum(r["detected_any"] for r in failures),
            "expected_kind_hit": sum(r["expected_kind_hit"] for r in failures),
            "clean_fixtures": len(rows) - len(failures),
            "clean_false_positive": sum(1 for r in rows if not r["expected"] and not r["expected_kind_hit"]),
        },
    }


def run_extra() -> dict:
    rows = []
    for case_id, label, expected, content in EXTRA:
        try:
            issues = analyze_log_for_issues(content)
            fe = first_error(content)
            kinds = [i.kind.value for i in issues]
            rows.append({
                "id": case_id, "label": label, "expected_primary_kind": expected,
                "crashed": False,
                "detected_any": len(issues) > 0,
                "expected_kind_hit": (expected in kinds) if expected else (len(issues) == 0),
                "issue_count": len(issues), "first_kind": fe.kind.value if fe else None,
                "first_line": fe.line_number if fe else None,
                "first_detail": (fe.detail[:100] if fe else None),
                "kinds": kinds[:8],
            })
        except Exception as exc:  # noqa: BLE001 - record the crash as a finding
            rows.append({
                "id": case_id, "label": label, "expected_primary_kind": expected,
                "crashed": True, "error": f"{type(exc).__name__}: {exc}",
                "detected_any": False, "expected_kind_hit": False,
                "issue_count": None, "first_kind": None, "first_line": None,
                "first_detail": None, "kinds": [],
            })
    clean = [r for r in rows if r["label"] == "clean"]
    fail = [r for r in rows if r["label"] == "failure"]
    return {
        "rows": rows,
        "summary": {
            "clean_logs": len(clean), "clean_false_positive_logs": sum(not r["expected_kind_hit"] for r in clean),
            "crashed_logs": sum(bool(r.get("crashed")) for r in rows),
            "failure_logs": len(fail),
            "failure_detected_any": sum(r["detected_any"] for r in fail),
            "failure_primary_kind_hit": sum(r["expected_kind_hit"] for r in fail),
        },
    }


def apply_patch():
    """Proposed minimal patch (in-memory only, upstream not modified).

    1. PROCESS_EXIT pattern has two groups via top-level alternation but uses group_idx=1;
       when the second branch matches, group(1) is None -> AttributeError crash.
       Rewrite as a single group and ignore exit code 0.
    2. TEST_FAILURE `\d+ failed` also matches "0 failed" in passing logs.
    """
    import re
    import mcp_tools.log_analyzer as la

    patched = []
    for pattern, kind, group_idx in la._PATTERNS:
        text = pattern.pattern
        if kind == IssueKind.PROCESS_EXIT:
            new_p = re.compile(
                r"Process (?:exited|completed) with (?:exit )?code\s+([1-9]\d*)|"
                r"exit(?:ed with)? (?:code\s+)?([1-9]\d*)",
                re.IGNORECASE,
            )
            patched.append((new_p, kind, 0))
        elif kind == IssueKind.TEST_FAILURE and text == r"\d+ failed":
            patched.append((re.compile(r"\b[1-9]\d* failed"), kind, 0))
        elif kind == IssueKind.TIMEOUT and "timed?" in text:
            # original `timed?\s*out` also matches the plain noun "timeout" (e.g. timeout=300s)
            patched.append((
                re.compile(
                    r"(?<!-)(?:timed\s+out|time\s+out)|DeadlineExceeded|ETIMEDOUT|connection timed out",
                    re.IGNORECASE,
                ),
                kind,
                group_idx,
            ))
        else:
            patched.append((pattern, kind, group_idx))
    # PROCESS_EXIT needs a custom detail extractor (two alternative groups)
    original = la.analyze_log_for_issues

    def fixed_analyze(log_content: str):
        lines = log_content.splitlines()
        seen = {}
        for pattern, kind, group_idx in patched:
            for match in pattern.finditer(log_content):
                if len(seen) >= la._MAX_ISSUES:
                    break
                line_num = log_content[: match.start()].count("\n") + 1
                if line_num in seen:
                    continue
                raw_line = lines[line_num - 1] if line_num <= len(lines) else match.group(0)
                if kind == IssueKind.PROCESS_EXIT and group_idx == 0:
                    detail = next((g for g in match.groups() if g), match.group(0)).strip()
                else:
                    try:
                        detail = match.group(group_idx).strip() if group_idx > 0 else match.group(0).strip()
                    except (IndexError, AttributeError):
                        detail = match.group(0).strip()
                ctx = lines[max(0, line_num - 1 - la._CONTEXT_LINES): min(len(lines), line_num + la._CONTEXT_LINES)]
                seen[line_num] = la.LogIssue(kind=kind, line_number=line_num, line=raw_line.strip(), detail=detail, context=ctx)
        return sorted(seen.values(), key=lambda i: i.line_number)

    return fixed_analyze, original


def run_patched(fixtures_rows, extra_rows) -> dict:
    import mcp_tools.log_analyzer as la

    fixed_analyze, _ = apply_patch()
    old = la.analyze_log_for_issues
    la.analyze_log_for_issues = fixed_analyze
    try:
        fix = PROJECT / "tests/fixtures"
        fix_ok, fix_total, fix_crash = 0, 0, 0
        for name, expected in EXPECTED.items():
            text = (fix / name).read_text(encoding="utf-8", errors="ignore")
            try:
                issues = fixed_analyze(text)
                kinds = [i.kind.value for i in issues]
                ok = (expected in kinds) if expected else (len(issues) == 0)
            except Exception:  # noqa: BLE001
                ok, fix_crash = False, fix_crash + 1
            fix_total += 1
            fix_ok += int(ok)
        clean_ok, clean_total, fail_ok, fail_total, crashed = 0, 0, 0, 0, 0
        for case_id, label, expected, content in EXTRA:
            try:
                issues = fixed_analyze(content)
                kinds = [i.kind.value for i in issues]
                ok = (expected in kinds) if expected else (len(issues) == 0)
            except Exception:  # noqa: BLE001
                ok, crashed = False, crashed + 1
            if label == "clean":
                clean_total += 1
                clean_ok += int(ok)
            else:
                fail_total += 1
                fail_ok += int(ok)
        return {
            "fixtures_pass": f"{fix_ok}/{fix_total}", "fixtures_crash": fix_crash,
            "extra_clean_pass": f"{clean_ok}/{clean_total}", "extra_failure_primary_hit": f"{fail_ok}/{fail_total}",
            "extra_crashed": crashed,
        }
    finally:
        la.analyze_log_for_issues = old


def run_scaling() -> list[dict]:
    base = (PROJECT / "tests/fixtures/test_failure.log").read_text(encoding="utf-8", errors="ignore")
    base_lines = base.splitlines()
    out = []
    for target_lines in (1_000, 5_000, 10_000, 50_000, 100_000):
        repeat = max(1, target_lines // max(1, len(base_lines)))
        text = "\n".join(base_lines * repeat)
        n_lines = text.count("\n") + 1
        # timing: best of 3 runs without tracing overhead
        best = float("inf")
        for _ in range(3):
            t0 = time.perf_counter()
            issues = analyze_log_for_issues(text)
            best = min(best, (time.perf_counter() - t0) * 1000)
        # peak memory measured in a separate traced run
        tracemalloc.start()
        analyze_log_for_issues(text)
        _, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        out.append({
            "target_lines": target_lines, "lines": n_lines, "chars": len(text),
            "issues": len(issues), "capped_at_50": len(issues) == 50,
            "elapsed_ms_best_of_3": round(best, 1), "peak_mem_mb": round(peak / 1024 / 1024, 2),
            "ms_per_10k_lines": round(best / (n_lines / 10_000), 1),
        })
    return out


def run_mcp_tools() -> dict:
    """Exercise the deterministic MCP tools against a temporary git repository."""
    from mcp_tools.git_server import get_git_blame, get_git_diff, get_recent_commits
    from mcp_tools.workspace_server import analyze_log_issues, list_workspace_files, read_build_log

    res: dict = {}
    with tempfile.TemporaryDirectory() as td:
        repo = Path(td) / "repo"
        repo.mkdir()
        env = {"GIT_AUTHOR_NAME": "tester", "GIT_AUTHOR_EMAIL": "t@example.com",
               "GIT_COMMITTER_NAME": "tester", "GIT_COMMITTER_EMAIL": "t@example.com",
               "PATH": __import__("os").environ.get("PATH", "")}
        def git(*args):
            return subprocess.run(["git", *args], cwd=repo, env=env, capture_output=True, text=True)

        git("init", "-q")
        (repo / "app.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
        git("add", ".")
        git("commit", "-q", "-m", "feat: initial app")
        (repo / "app.py").write_text("def add(a, b):\n    return a + b\n", encoding="utf-8")
        git("add", ".")
        git("commit", "-q", "-m", "fix: correct addition")
        (repo / "app.py").write_text("def add(a, b):\n    return a + b + 0\n", encoding="utf-8")
        git("add", ".")
        git("commit", "-q", "-m", "chore: noop change")
        log = repo / "build.log"
        log.write_text(
            "============================= test session starts ==============================\n"
            "tests/test_app.py::test_add FAILED\n"
            "FAILED tests/test_app.py::test_add - AssertionError: assert -1 == 3\n"
            "1 failed, 0 passed in 0.12s\n", encoding="utf-8")

        out_log = read_build_log(str(log))
        res["read_build_log"] = {"chars": len(out_log), "contains_failed_test": "test_add" in out_log}
        out_issues = analyze_log_issues(str(log))
        res["analyze_log_issues"] = {"chars": len(out_issues), "has_test_failure": "test_failure" in out_issues}
        out_files = list_workspace_files(str(repo), "**/*.py")
        res["list_workspace_files"] = {"contains_app_py": "app.py" in out_files}
        out_commits = get_recent_commits(str(repo), count=5)
        res["get_recent_commits"] = {"has_fix_commit": "fix: correct addition" in out_commits,
                                     "has_initial": "feat: initial app" in out_commits}
        out_diff = get_git_diff(str(repo), base_ref="HEAD~1")
        res["get_git_diff"] = {"has_added_line": "+    return a + b + 0" in out_diff,
                               "has_diff_stat": "Diff stat" in out_diff, "chars": len(out_diff)}
        out_blame = get_git_blame(str(repo / "app.py"), 1, 2)
        res["get_git_blame"] = {"has_author": "tester" in out_blame, "has_line2": "return a + b + 0" in out_blame}
        res["all_passed"] = all(v.get(k) for v in res.values() if isinstance(v, dict)
                                for k in v if k.startswith("has_") or k.startswith("contains_"))
    return res


def main() -> None:
    out = {
        "experiment": "opsagent deterministic triage audit (no LLM)",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "llm_agent_status": "NOT RUN - agent.py requires ANTHROPIC_API_KEY (not configured); deterministic layer only",
        "fixtures": run_fixtures(),
        "extra_corpus": run_extra(),
        "scaling": run_scaling(),
        "mcp_tools": run_mcp_tools(),
    }
    out["patched_rule_check"] = run_patched(out["fixtures"]["rows"], out["extra_corpus"]["rows"])
    path = OUT / f"exp_opsagent_{datetime.now().strftime('%Y%m%dT%H%M%SZ')}.json"
    text = json.dumps(out, ensure_ascii=False, indent=2)
    path.write_text(text, encoding="utf-8")
    (OUT / "exp_opsagent_latest.json").write_text(text, encoding="utf-8")
    print(json.dumps({k: out[k] for k in ("fixtures", "extra_corpus", "scaling", "mcp_tools")}, ensure_ascii=False, indent=1)[:6000])
    print("saved", path)


if __name__ == "__main__":
    main()
