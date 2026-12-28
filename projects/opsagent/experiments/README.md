# 本地评测实验（opsagent）

本目录是在复现上游 [ChengaDev/opsagent](https://github.com/ChengaDev/opsagent) 后补充的评测脚本与结果。
**日志分析器、MCP 工具、LangGraph 编排、CLI 均为上游已有功能**；本地工作是评测、缺陷定位与独立补丁（补丁未合入上游，未改动 `mcp_tools/` 源码）。

## 脚本与结果

| 脚本 | 内容 | 结果文件（`../results/`） |
| --- | --- | --- |
| `exp_opsagent.py` | 确定性规则在 14 份项目夹具（13 故障 + 1 正常）上的表现；16 条对抗日志（Go / Maven / npm 报错、级联失败、重试噪声）的误报 / 崩溃测试；日志扫描性能 | `exp_opsagent_latest.json` |
| `exp6_opsagent_llm.py` | 三臂对照：确定性规则 / 纯 LLM / 规则 + Agent（LangGraph 工具循环），在相同夹具上比较根因类别准确率、Token、延迟 | `exp6_opsagent_llm_latest.json` |

关键数字：

- 13 份故障夹具根因类别准确率：规则 11/13、纯 LLM 11/13、规则 + Agent 13/13；正常日志三臂均判对。
- 成本：Agent 平均 27,592 Token / 11.3 s，纯 LLM 453 Token / 0.73 s，规则 0.7 ms。
- 16 条对抗日志发现规则 3 条误报与 1 处崩溃（`Process exited with code 0` 触发空值解引用）；独立补丁后夹具 14/14、正常日志 7/7、崩溃 0，但对抗故障的**主类别**仍只有 3/9 —— 规则难以覆盖跨工具报错，这正是需要 LLM / Agent 的依据。

## 实验中的实现说明（均不改上游代码）

- LLM 接入：`agent._build_llm` 在进程内替换为 `ChatOpenAI(model="deepseek-chat", base_url="https://api.deepseek.com")`，密钥只从本地 `.env` 读取（脚本参数 `ADAPTIVE_RAG_ENV` 可覆盖路径）。
- MCP 客户端：环境里 `langchain-mcp-adapters`（需 mcp 1.x）与 `fastmcp 4.x`（需 mcp 2.x）存在依赖漂移，脚本用 `_LocalMCPShim` 把仓库自带的 6 个 `@mcp.tool()` 函数包成 LangChain 工具，仅替换传输层，工具实现不变。
- 根因类别归类口径：纯 LLM 取其 JSON 的 `root_cause_kind`；Agent 只对报告的 `**Root Cause:**` 句子做规则归类（句子未命中再退回全文）；规则取 analyzer 的 kind。

## 边界

- 单次运行、仅 14 条夹具，样本量小；Token / 延迟受网络波动影响。
- 夹具工作区指向 opsagent 仓库本身，因此「证据路径」不等于代码级关联定位；不能等同于生产环境根因诊断。
- 评测中的 16 条对抗日志由本地构造，规则补丁未合入上游。

## 复现

```bash
cd projects/opsagent
<venv>/python.exe experiments/exp_opsagent.py
env -u DEEPSEEK_API_KEY <venv>/python.exe experiments/exp6_opsagent_llm.py   # 需在 opsagent 根目录运行，约 3 分钟
```

结果写到 `../results/`。
