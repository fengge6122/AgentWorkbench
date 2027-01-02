# AgentWorkbench

面向制造业信息化、企业服务、AI 应用与学习工具场景的开源项目工程集。仓库通过 `git subtree` 汇集 10 个可独立运行的项目，覆盖 RAG / Agent 应用、全栈 Web、后端服务、数据分析与可视化、实施与测试、考研英语学习等方向，用于学习、二次开发与技术验证。

## 项目清单

| 目录 | 业务场景 | 核心功能与技术栈 | 来源仓库 | 许可证 |
| --- | --- | --- | --- | --- |
| [adaptive-rag](projects/adaptive-rag/) | 电商客服知识库与多轮问答 | FastAPI + LangGraph + React/TypeScript；五路策略路由、BM25/向量/RRF/精排混合检索、工具调用与人工确认、引用与忠实度检查、离线评测 | [JEen-wang/Adaptive-rag](https://github.com/JEen-wang/Adaptive-rag) | MIT |
| [agent-service-toolkit](projects/agent-service-toolkit/) | 通用 AI Agent 服务 | LangGraph + FastAPI + Streamlit + Pydantic；流式接口、多 Agent 路由、会话历史、内容审核、RAG Agent | [JoshuaC215/agent-service-toolkit](https://github.com/JoshuaC215/agent-service-toolkit) | MIT |
| [opsagent](projects/opsagent/) | CI/CD 构建失败诊断 | LangGraph + MCP + Click；确定性日志预扫描、Git 历史/源码关联、结构化 RCA 报告 | [ChengaDev/opsagent](https://github.com/ChengaDev/opsagent) | MIT |
| [full-stack-fastapi](projects/full-stack-fastapi/) | 全栈 Web 管理后台模板 | FastAPI + SQLModel + PostgreSQL + React/TypeScript + Vite + Tailwind；JWT 登录、用户/项目管理、Alembic 迁移、Playwright E2E | [fastapi/full-stack-fastapi-template](https://github.com/fastapi/full-stack-fastapi-template) | MIT |
| [inventree](projects/inventree/) | 制造业库存与物料管理 | Django + Python；物料/库存/采购/工单/BOM 管理，支持插件扩展与多数据库 | [inventree/InvenTree](https://github.com/inventree/InvenTree) | MIT |
| [kanboard](projects/kanboard/) | 项目与任务看板 | PHP + SQLite/PostgreSQL/MySQL；看板视图、任务流转、插件与 API | [kanboard/kanboard](https://github.com/kanboard/kanboard) | MIT |
| [predictive-maintenance-analytics](projects/predictive-maintenance-analytics/) | 工业设备预测性维护分析 | Python + DuckDB + scikit-learn + Streamlit；数据校验、SQL 分析、类别不平衡建模与评估看板 | [abrahamkaunda-create/predictive-maintenance-analytics](https://github.com/abrahamkaunda-create/predictive-maintenance-analytics) | MIT |
| [sales-analytics-dashboard](projects/sales-analytics-dashboard/) | 销售经营分析 | Python + pandas + Plotly + Streamlit；多条件筛选、KPI 同环比、趋势/渠道/区域/产品下钻、CSV 导出 | [mooceanstudio/streamlit-sales-dashboard](https://github.com/mooceanstudio/streamlit-sales-dashboard) | MIT |
| [smart-facility](projects/smart-facility/) | 设备运维与工单管理 | Python + Streamlit + SQLite；设备状态与故障分析、AI 维护建议、工单与预防性维护计划 | [shreyaspatankar-07/Agentic-AI-for-Smart-Facility-Operations-and-Optimization](https://github.com/shreyaspatankar-07/Agentic-AI-for-Smart-Facility-Operations-and-Optimization) | MIT |
| [english2-review](projects/english2-review/) | 考研英语二真题复盘与备考 | 原生 HTML/CSS/JS 单文件应用（约 7 MB，可离线双击打开）+ Python 打包器 + Cloudflare Pages Functions / D1 云同步；真题做题/订正/复盘/二刷、高频词 SRS 背诵、同义替换、义项推导、作文训练、手机端适配 | 本仓库新增（无上游仓库） | 未声明 |

## 快速启动

```bash
# 1. 获取仓库
git clone https://github.com/fengge6122/AgentWorkbench.git
cd AgentWorkbench

# 2. 进入某个子项目，使用 Python 3.12 虚拟环境安装依赖并运行
# 数据分析类项目（以 sales-analytics-dashboard 为例）
python -m venv .venv && .venv/Scripts/activate   # Linux/macOS: source .venv/bin/activate
pip install -r projects/sales-analytics-dashboard/requirements.txt
cd projects/sales-analytics-dashboard && pytest -q && streamlit run app.py
```

```bash
# 预测性维护：校验 -> 分析 -> 建模 -> 看板
cd projects/predictive-maintenance-analytics
pip install -r requirements.txt
python -m src.preprocessing && python -m src.analysis && python -m src.modelling
streamlit run app.py
```

```bash
# AI 应用（adaptive-rag）：安装依赖、运行测试、启动 API
cd projects/adaptive-rag
pip install -e ".[dev]"
pytest -q
uvicorn app.main:create_app --factory --port 8000
```

其余项目请按各自目录下 `README.md` 的说明安装与启动（`inventree`、`kanboard`、`full-stack-fastapi` 等需要数据库或 Docker 环境）。子项目通过 `git subtree` 引入，更新单个项目可使用 `git subtree pull --prefix=projects/<name> <repo> main --squash`。

## 原始项目来源与许可证

各子项目均保留原仓库的 `LICENSE` 与版权声明，统一采用 MIT 许可证；项目来源见上表“来源仓库”列。`inventree`、`smart-facility` 内的数据集或第三方资源遵循其原始许可（如 AI4I 2020 数据集为 CC BY 4.0）。由本仓库新增的 `english2-review` 为自研项目，暂未声明许可证。

## 本地评测与复现实验

以下 4 个项目在复现上游代码的基础上，补充了评测脚本与逐样本结果（位于各项目目录的 `experiments/` 与 `results/`，均为上游代码之外新增，未改动上游主流程；`adaptive-rag` 另有 4 个文件的耗时 / Token 观测修改，见其 `experiments/README.md`）。每个目录的 README 说明数据来源与性质、实验口径、边界与复现命令：

| 项目 | 本地实验 | 内容 |
| --- | --- | --- |
| adaptive-rag | [experiments/](projects/adaptive-rag/experiments/) · [results/](projects/adaptive-rag/results/) | 65 条政策问答上的检索对照、规则 / LLM 五类路由、固定 vs 自适应 RAG、注入检测补丁、SSE 功能检查 |
| opsagent | [experiments/](projects/opsagent/experiments/) · [results/](projects/opsagent/results/) | 规则 / 纯 LLM / 规则 + Agent 三臂根因诊断对照（14 份夹具）、对抗日志缺陷定位 |
| predictive-maintenance-analytics | [experiments/](projects/predictive-maintenance-analytics/experiments/) · [results/](projects/predictive-maintenance-analytics/results/) | 8 模型 5 折 CV + 留出集评估、阈值与成本分析、数据泄漏审计（AI4I 2020 合成数据） |
| sales-analytics-dashboard | [experiments/](projects/sales-analytics-dashboard/experiments/) · [results/](projects/sales-analytics-dashboard/results/) | pandas vs SQLite 对账、17.5 万 / 70 万 / 140 万行性能基准、优化初始化成本（仅基准脚本，未集成到看板） |
| yolo-research | [README](projects/yolo-research/README.md) | Scientific Reports 论文说明与本人参与内容（医学图像与原始数据不公开） |
