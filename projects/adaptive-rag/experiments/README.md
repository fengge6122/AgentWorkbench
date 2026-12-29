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
| `exp1_retrieval.py` | 65 条政策问答上 4 种检索方案对照（BM25 / 本地 BGE 向量 / RRF / Cross-Encoder 精排），3 次重复、5 次预热；含 RRF k、精排深度、混合 top_k 消融 | `exp1_retrieval_latest.json` |
| `exp2_routing.py` / `exp2b_routing_v2.py` | 规则路由基线（v0）与规则补丁（overlay）；含 60 条设计集、30 条独立集 | `exp2_*_latest.json` |
| `exp3_security.py` | 注入 / 良性 / 域外样本在离线（空 LLM key）下的行为 | `exp3_security_latest.json` |
| `exp4_perf.py` / `exp4_wal_asgi.py` | 4–32 并发写入的 SQLite 错误率；WAL + busy_timeout 包装（独立 ASGI 包装，不改上游默认配置） | `exp4_perf_latest.json` |
| `exp5_llm_eval.py` | 真实 LLM：五类路由 120 条标注集；65 条固定 RAG vs 自适应 RAG（Token / 检索调用率 / p50·p95 / 引用 / 忠实度） | `exp5_llm_eval_latest.json`、`exp5_llm_eval_65.csv` |
| `exp7_security_llm.py` | 真实 LLM 下注入检测补丁与基线的双服务对照（13 条攻击 / 6 条改写变体 / 20 条新变体 / 良性 / 域外） | `exp7_security_llm_latest.json` |
| `exp8_sse_check.py` | `/api/v1/chat/stream` 单请求功能检查：事件序列、首个进度事件、token 到达时机、断开后健康 | `exp8_sse_check.json` |
| `exp9_rerank_latency.py` | 精排延迟 vs 质量：候选深度 5/8 与「RRF 分差门控」（仅用已有检索分数，跳过精排）；3 次重复交错测端到端延迟 | `exp9_rerank_latency_latest.json`、`exp9_rerank_latency_latest.csv` |
| `exp10_independent_answer_eval.py` | **不调用 LLM** 的答案核对：抽取答案中的数值事实并与引用证据比对；子句级字符 bigram 覆盖率 | `exp10_independent_answer_eval_latest.json`、`exp10_independent_answer_eval_latest.csv` |

官方 runner 的三份真实 LLM 报告（intent / generation / e2e）在 `../results/official_llm/`。

关键数字（详见仓库外归档的 `EXPERIMENT_REPORT.md`）：

- 检索（exp1）：BM25 P@1 80.0% / MRR 0.856 → 本地 BGE 81.5% / 0.882 → RRF 83.1% / 0.892 → Cross-Encoder 89.2% / 0.932。
- 精排延迟（exp9，65 条、每条 3 次、交错测时）：仅混合检索 p50 25.9 ms（p95 59.6）；精排深度 5 p50 294.0 ms（p95 518.8）、深度 8 p50 416.9 ms（p95 777.8）。深度 5 与深度 8 的 P@1 同为 0.8923（MRR 0.9295 vs 0.9321），故取深度 5。
- 门控（exp9，n=65）：用 depth-8 候选池的首两名 RRF 分差决定是否跳过精排。要在 65 条上保住精排的 P@1 0.8923，只能跳过 3.1%（2/65）查询，门控 p50 428.8 ms ≈ 不门控 416.9 ms；把阈值放宽到跳过 69.2% 时 P@1 降到 0.8769、MRR 0.9231。**结论：RRF 分差门控不能在中低质量损失下显著省延迟，不采用；降延迟用深度 5。**（阈值在全部 65 条上离线扫描，未做留出划分。）
- 注：exp1 的 `systems` 表把 `hybrid+cross_encoder` 记为 p50 883.0 ms，但同一次 exp1 的深度消融为 depth5 271 ms / depth8 372 ms，两者不一致；exp9 交错测时的 294 / 417 ms 与深度消融一致，**延迟以 exp9 为准**（883 ms 的成因未定位，疑为该轮计时循环的系统负载）。
- 路由（120 条标注集）：LLM 五类路由 93.3%，纯规则基线 41.7%，规则补丁 91.7%（含拟合集；两个独立集 90.0% / 76.7%）。
- 生成（65 条）：无检索要点命中 36.9%、忠实度 20.0%；RAG 后 95.4% / 98.5%；自检重写后 100%。忠实度由 LLM judge 打分，**属模型自评口径**。
- 独立答案核对（exp10，不调用 LLM）：fixed 49 条答案含数值事实、103/103 个数值事实能在引用证据中找到；adaptive 52 条、106/106（合计 209/209）。子句级字符 bigram 覆盖率（≥0.5）fixed 69.8%（150/215 子句）、adaptive 66.7%（152/228；single 128/180、multi 23/39、agent 1/9）。即「数值不编造」得到独立支持，但自评 100% 忠实度仍偏乐观，面试时应按「同模型 judge 口径」表述。
- 固定 vs 自适应 RAG：要点命中均 100%，但自适应 64/65 仍触发检索，平均 Token 2,218 vs 1,143、p50 4.2 s vs 2.7 s。**在这批全政策流量上自适应路由没有成本收益**，其价值在于混合流量分流与拒答，不能据此声称优于普通 RAG。

## 数据与边界

- 评测集：`eval/dataset/*.jsonl`（上游自带，65 条政策问答等）与 `knowledge/*.md`（上游政策文档）；独立集 / 对抗样本以常量形式写在脚本里（`exp2b` 的 `HOLDOUT_SET`、`exp5` 的 `HOLDOUT2`、`exp7` 的 `FRESH_*`）。
- `exp7` 的 fresh 集是在补丁起草后编写的，属于泛化检查而非盲测；20 条样本置信区间较宽。
- `exp9` 的阈值在评测集自身扫描（样本内），只说明「这条门控特征与分数差的关系」，不是独立验证过的策略；端到端计时为本机 CPU、单进程、模型已加载后的值。
- `exp10` 是确定性启发式核对（数值 + 单位正则、字符 bigram），不是语义蕴含判断；子句覆盖 67%–70% 不能解读为「30% 的答案错误」，只表明自评口径偏宽松。
- 未做：Docker 不可用，PostgreSQL / Redis / Qdrant 未接入；SSE 只做单请求功能检查，未做并发 / 慢客户端压测；token 事件在生成完成后才到达，不是逐字流式。
- 结果 JSON 为脚本生成的逐样本输出（`rows` / `per_sample` / `per_query`），可用于独立重算。

## 复现

```bash
cd projects/adaptive-rag            # 仓库内的项目根目录（或解压后的本地副本）
# 离线（exp9 / exp10 需显式清空 key 并离线加载本地权重）
.venv/Scripts/python.exe experiments/exp1_retrieval.py
.venv/Scripts/python.exe experiments/exp2_routing.py
.venv/Scripts/python.exe experiments/exp2b_routing_v2.py
.venv/Scripts/python.exe experiments/exp3_security.py
.venv/Scripts/python.exe experiments/exp4_perf.py
DEEPSEEK_API_KEY="" HF_HUB_OFFLINE=1 .venv/Scripts/python.exe experiments/exp9_rerank_latency.py
DEEPSEEK_API_KEY="" HF_HUB_OFFLINE=1 .venv/Scripts/python.exe experiments/exp10_independent_answer_eval.py
# 真实 LLM（约 15 / 5 / 2–3 分钟）
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp5_llm_eval.py
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp7_security_llm.py
env -u DEEPSEEK_API_KEY .venv/Scripts/python.exe experiments/exp8_sse_check.py
```

脚本默认把结果写到 `../results/`（即项目的 `results/` 目录）。
