# 本地评测实验（opsagent）

本目录是在复现上游 [ChengaDev/opsagent](https://github.com/ChengaDev/opsagent) 后补充的评测脚本与结果。
**日志分析器、MCP 工具、LangGraph 编排、CLI 均为上游已有功能**；本地工作是评测、缺陷定位与独立补丁（补丁未合入上游，未改动 `mcp_tools/` 源码）。

## 脚本与结果

| 脚本 | 内容 | 结果文件（`../results/`） |
| --- | --- | --- |
| `exp_opsagent.py` | 确定性规则在 14 份项目夹具（13 故障 + 1 正常）上的表现；16 条对抗日志（Go / Maven / npm 报错、级联失败、重试噪声）的误报 / 崩溃测试；日志扫描性能；6 个 MCP 工具直接调用检查 | `exp_opsagent_latest.json` |
| `exp6_opsagent_llm.py` | **旧版**三臂对照（单次、4 轮重跑记录）；其评分与输入存在混杂，结论已作废，仅留作历史记录 | `exp6_opsagent_llm_latest.json` |
| `analyze_legacy_exp6.py` | 重新读取旧 exp6 的 4 轮逐条输出，按人工语义复核错误类别（基础设施异常 / 评分伪影 / 模型错误） | `exp6_legacy_forensics.json` |
| `exp9_opsagent_fair.py` | **公平三臂对照**：统一标签空间与输出格式、统一原始日志输入、中性 git 工作区；14 份标准夹具 ×3 轮 + 16 条对抗日志 ×2 轮；统计准确率、波动、Token、延迟、工具调用与工具报错 | `exp9_opsagent_fair_latest.json` |

## 关键结论

### 1. 规则层（exp_opsagent）

- 14 份项目夹具：13 条故障全部检出（宽松口径类别命中 13/13；首条 issue 类别命中 11/13），正常日志 0 误报；日志分析模块 87 项测试通过。
- 16 条对抗语料中 7 条正常日志：**2 条崩溃**（`x01_clean_pytest_zero_failed`、`x06_clean_exit_code_zero`，`Process exited with code 0` 触发 `AttributeError: 'NoneType' object has no attribute 'strip'`）+ **1 条误报**（`x04_clean_timeout_config`，`timeout=300s configured` 被 TIMEOUT 规则命中）。9 条故障日志：主类别命中 3/9。
- 内存补丁（未合入上游、未改上游文件）后：夹具 14/14、对抗正常 7/7、崩溃 0；**对抗故障主类别仍 3/9**——规则补丁只解决崩溃与误报，不能提升跨工具报错的根因定位。
- 缩放（best-of-3）：1 万行约 1.65 s、5 万行约 6.64 s，单次最多输出 50 条（`_MAX_ISSUES=50` 提前 `break`，100k 行 5.81 s 反而快于 50k，不是线性）。6 个日志/仓库工具以本地函数直接调用可用（未走 MCP 传输协议）。

### 2. 旧 exp6 为何作废（analyze_legacy_exp6）

旧记录 4 轮报告为 0/14、7/14、9/14、14/14，看似「Agent 波动 0–13/13」。逐条复核后：

- 第 1 轮 14 条全部是 `ExceptionGroup: unhandled errors in a TaskGroup`（图执行在产出 RCA 之前就失败），不是模型判断；
- 第 2–4 轮的 12 条「判错」中，**11 条是评分伪影**：Agent 的 RCA 文本事实上正确，但旧脚本只对 `**Root Cause:**` 句子做关键词正则映射，把它归到了错误类别；只有 1 条是真正的模型错误（第 3 轮 `test_failure.log` 把静态夹具说成别的）；
- 此外旧实验三臂的 prompt/截断不一致、日志文件名（`tests/fixtures/test_failure.log`）与仓库路径泄漏类别线索。
- 56 次运行归类：correct 30、infrastructure_exception 14、scoring_artifact 11、model_error 1。**「0–13/13 波动」混合了三种不同原因，不能作为 Agent 不稳定的证据，也不能作为优于纯 LLM 的证据。**

### 3. 公平三臂对照（exp9_opsagent_fair）

设计：统一 19 类标签空间（18 个 issue kind + `clean`）；三种方式拿到完全相同的原始日志文本（12000 字符截断对三臂一致，实际日志均 < 3 KB）；Agent 在 SYSTEM_PROMPT 末尾追加一行输出约定 `**RootCauseKind:** <label>` 并解析该标记（不再猜测）；夹具写入中性 git 仓库的 `logs/build_XXX.log`，任何一臂都看不到夹具名；错误分类为 `ok / model_error / parse_error / graph_exception / rule_exception / api_error`。

标准集（14 份夹具 ×3 轮 = 42 次/臂）：

| 臂 | 正确/42 | 准确率 | 逐轮准确率 | 平均 Token（中位，范围） | 平均延迟 | 其他 |
|---|---|---|---|---|---|---|
| 规则 | 36/42 | 85.7% | 0.857 / 0.857 / 0.857 | — | 0.6 ms | 漏 `health_check_failed`、`python_import_error`（各 3/3 次） |
| 纯 LLM | 39/42 | **92.9%** | 0.929 / 0.929 / 0.929 | 519（505，311–819） | 1.77 s（p50 1.34 s，p95 5.00 s） | 仅错 `k8s_image_pull_error`（3/3 次判 registry_error） |
| 规则 + Agent | 35/42 | 83.3% | 0.786 / 0.857 / 0.857 | 27,546（22,979，11,035–157,500） | 17.2 s（p50 15.7 s，p95 29.8 s） | 平均 9.76 次工具调用；1 次运行有工具报错；错 `k8s_image_pull_error`(3)、`helm_upgrade_failed`(2)、`registry_auth_error`(1)、`clean_build`(1) |

- 无 `graph_exception`、无 `parse_error`；三臂唯一共同错误是 `k8s_image_pull_error.log`（均判 registry_error，属类别边界）。
- 唯一一次工具报错发生在第 1 轮 `clean_build.log`：`analyze_log_issues` 抛出与规则层相同的 `AttributeError: 'NoneType' object has no attribute 'strip'`——上游规则缺陷通过工具层在 Agent 路径复现（该次 Agent 仍给出了答案）。
- 稳定性（30 条日志：14 标准 + 16 对抗，按各臂全部轮次）：规则 always_correct 18 / always_wrong 12 / mixed 0；纯 LLM 13 / 10 / 7；规则 + Agent 10 / 11 / 9。
- Token：Agent 平均约为纯 LLM 的 **53 倍**，延迟约 10 倍，准确率反而低 9.6 个百分点。**在「单日志、标签已明确列出」的任务上，多步工具调用没有带来准确率收益；前期「Agent 13/13 最高」的结论不可复现。**
- 对抗集（16 条 ×2 轮 = 32 次/臂）：DeepSeek 在运行中返回 **402 Insufficient Balance**，纯 LLM 23/32、Agent 25/32 次调用失败（纯 LLM 仅 9 次 ok、7/9 正确；Agent 仅 7 次 ok、6/7 正确）；**按轮与按集统计均被余额中断污染，不可引用**。规则臂不依赖 API，仍可用：ok 28 次（4 次为 `x01`/`x06` 崩溃的 rule_exception）。

### 4. 结论：是否保留 Agent

- 标准夹具上「规则 ≈ 纯 LLM ≥ 规则 + Agent」，且 Agent 成本高一个数量级以上；**没有证据支持在日志根因分类这一层用 Agent 替代规则或单次 LLM**。
- 可保留的定位：规则做零成本初筛；不确定样本升级到单次纯 LLM（92.9%、519 Token）；Agent 只在需要跨文件/跨提交取证的任务上作为可选路径，但本题未验证其增益（对抗集因余额失败，需补跑）。
- 早期「Agent 13/13」「波动 0–13/13」「3 条误报 + 1 处崩溃」等说法均已撤回：分别源自旧 exp6 的评分伪影与对规则层缺陷的误计数。

## 实验中的实现说明（均不改上游代码）

- LLM 接入：`agent._build_llm` 在进程内替换为 `ChatOpenAI(model="deepseek-chat", base_url="https://api.deepseek.com")`，密钥只从本地 `.env` 读取（脚本参数 `ADAPTIVE_RAG_ENV` 可覆盖路径）。
- MCP 客户端：环境里 `langchain-mcp-adapters`（需 mcp 1.x）与 `fastmcp 4.x`（需 mcp 2.x）存在依赖漂移，脚本用 `_LocalMCPShim` 把仓库自带的 6 个 `@mcp.tool()` 函数包成 LangChain 工具，仅替换传输层，工具实现不变。
- exp9 的上游改动仅为进程内：`agent._build_llm` 替换、SYSTEM_PROMPT 追加 `RootCauseKind` 一行、本地工具 shim（`functools.wraps` 保留函数签名）。未改动仓库文件。

## 边界

- 标准集仅 14 条（其中 `clean` 仅 1 条），×3 轮；样本小，不给出置信区间，不外推到生产流水线。
- 工作区是中性 git 仓库（`ws/logs/build_XXX.log`，2 个提交），没有真实故障项目的代码历史；这既消除了夹具名泄漏，也意味着 git 工具只能提供有限的通用上下文——Agent 的「代码关联定位」能力**未**被验证。
- temperature 0；Token / 延迟受网络波动影响；对抗集因 API 余额中断无 LLM 结论。
- 评测中的 16 条对抗日志由本地构造，规则补丁未合入上游。

## 复现

```bash
cd projects/opsagent
<venv>/python.exe experiments/exp_opsagent.py
<venv>/python.exe experiments/analyze_legacy_exp6.py          # 读取 ../results 下旧 exp6 的 4 轮 JSON
env -u DEEPSEEK_API_KEY <venv>/python.exe experiments/exp9_opsagent_fair.py   # 需在 opsagent 根目录运行
```

结果写到 `../results/`。
