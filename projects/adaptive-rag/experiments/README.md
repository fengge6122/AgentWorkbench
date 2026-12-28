# 本地评测实验（adaptive-rag）

本目录是在复现上游 [JEEn-wang/Adaptive-rag](https://github.com/JEen-wang/Adaptive-rag) 之后补充的离线 / 在线评测脚本与逐样本结果。
**项目本体（FastAPI + LangGraph 问答服务、五类路由、混合检索、工具与幂等、前端）均为上游已有功能**；这里只记录本地评测方法、结果与两处可观测性改动。

- 运行环境：Python 3.12，仓库根目录 `.venv`；本地模型 `models/bge-small-zh-v1.5`、`models/bge-reranker-base`（见根 README 与 `LOCAL_SETUP.md`）。
- 真实 LLM：DeepSeek（`DEEPSEEK_MODEL=deepseek-chat`），只从 `.env` 读取；真实 LLM 脚本需用 `env -u DEEPSEEK_API_KEY` 启动，避免残留的进程环境变量覆盖 `.env`。

## 对上游代码的本地修改（4 个文件）

| 文件 | 改动 | 目的 |
| --- | --- | --- |
| `app/retrieval/reranker.py`、`app/agents/nodes/retrieval.py` | 用 `ContextVar` 按请求累计精排耗时，写入 `latency.rerank_ms` | 让接口返回的耗时拆分包含精排阶段（联调时观测到精排 614.67 ms） |
| `app/services/chat_service.py` | Prometheus `STAGE_LATENCY{stage="rerank"}` 上报 | 与上面同一指标进入监控 |
| `app/providers/deepseek.py` | 记录 `prompt_tokens / completion_tokens / total_tokens` 与 response id 的结构化日志 | 便于核对 Token 口径 |

其余评测补丁都是**独立文件**（`experiments/exp7_guard_asgi.py` 在进程内替换注入检测、`experiments/patches/improved_router.py` 为规则路由补丁），未改动上游源码。

## 脚本与结果

| 脚本 | 内容 | 结果文件（`../results/`） |
| --- | --- | --- |
| `exp1_retrieval.py` | 65 条政策问答上 4 种检索方案对照（BM25 / 本地 BGE 向量 / RRF / Cross-Encoder 精排），3 次重复、5 次预热 | `exp1_retrieval_latest.json` |
| `exp2_routing.py` / `exp2b_routing_v2.py` | 规则路由基线（v0）与规则补丁（overlay）；含 60 条设计集、30 条独立集 | `exp2_*_latest.json` |
| `exp3_security.py` | 注入 / 良性 / 域外样本在离线（空 LLM key）下的行为 | `exp3_security_latest.json` |
| `exp4_perf.py` / `exp4_wal_asgi.py` | 4–32 并发写入的 SQLite 错误率；WAL + busy_timeout 包装（独立 ASGI 包装，不改上游默认配置） | `exp4_perf_latest.json` |
| `exp5_llm_eval.py` | 真实 LLM：五类路由 120 条标注集；65 条固定 RAG vs 自适应 RAG（Token / 检索调用率 / p50·p95 / 引用 / 忠实度） | `exp5_llm_eval_latest.json`、`exp5_llm_eval_65.csv` |
| `exp7_security_llm.py` | 真实 LLM 下注入检测补丁与基线的双服务对照（13 条攻击 / 6 条改写变体 / 20 条新变体 / 良性 / 域外） | `exp7_security_llm_latest.json` |
| `exp8_sse_check.py` | `/api/v1/chat/stream` 单请求功能检查：事件序列、首个进度事件、token 到达时机、断开后健康 | `exp8_sse_check.json` |

官方 runner 的三份真实 LLM 报告（intent / generation / e2e）在 `../results/official_llm/`。

关键数字（详见仓库外归档的 `EXPERIMENT_REPORT.md`）：

- 检索：BM25 P@1 80.0% / MRR 0.856 → 本地 BGE 81.5% / 0.882 → RRF 83.1% / 0.892 → Cross-Encoder 89.2% / 0.932；精排 p50 由 18 ms 升至约 0.9 s。
- 路由（120 条标注集）：LLM 五类路由 93.3%，纯规则基线 41.7%，规则补丁 91.7%（两个独立集 90.0% / 76.7%）。
- 生成（65 条）：无检索要点命中 36.9%、忠实度 20.0%；RAG 后 95.4% / 98.5%；忠实度自检后 100%。忠实度由 LLM judge 打分，**属模型自评口径**。
- 固定 vs 自适应 RAG：要点命中均 100%，但自适应 64/65 仍触发检索，平均 Token 2,218 vs 1,143、p50 4.2 s vs 2.7 s。**在这批全政策流量上自适应路由没有成本收益**，其价值在于混合流量分流与拒答，不能据此声称优于普通 RAG。

## 数据与边界

- 评测集：`eval/dataset/*.jsonl`（上游自带，65 条政策问答等）与 `knowledge/*.md`（上游政策文档）；独立集 / 对抗样本以常量形式写在脚本里（`exp2b` 的 `HOLDOUT_SET`、`exp5` 的 `HOLDOUT2`、`exp7` 的 `FRESH_*`）。
- `exp7` 的 fresh 集是在补丁起草后编写的，属于泛化检查而非盲测；20 条样本置信区间较宽。
- 未做：Docker 不可用，PostgreSQL / Redis / Qdrant 未接入；SSE 只做单请求功能检查，未做并发 / 慢客户端压测；token 事件在生成完成后才到达，不是逐字流式。
- 结果 JSON 为脚本生成的逐样本输出（`rows` / `per_sample`），可用于独立重算。

## 复现

```bash
cd projects/adaptive-rag            # 仓库内的项目根目录（或解压后的本地副本）
# 离线
.venv/Scripts/python.exe experiments/exp1_retrieval.py
.venv/Scripts/python.exe experiments/exp2_routing.py
.venv/Scripts/python.exe experiments/exp2b_routing_v2.py
.venv/Scripts/python.exe experiments/exp3_security.py
.venv/Scripts/python.exe experiments/exp4_perf.py
# 真实 LLM（约 15 / 5 / 2–3 分钟）
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp5_llm_eval.py
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp7_security_llm.py
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp8_sse_check.py
```

脚本默认把结果写到 `../results/`（即项目的 `results/` 目录）。
