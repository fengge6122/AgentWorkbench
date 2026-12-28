# 本地评测实验（sales-analytics-dashboard）

本目录是在复现上游 [mooceanstudio/streamlit-sales-dashboard](https://github.com/mooceanstudio/streamlit-sales-dashboard) 后补充的数据核对、性能基准与优化初始化开销检查脚本。
**看板页面与指标实现为上游已有功能**；下方性能优化只存在于基准脚本 `exp_sales.py` 中，**未改动 `app.py` 与 `src/` 的主流程**。

## 数据

- 无外部数据文件：`src/sales_dashboard` 按固定随机种子合成，生成 175,204 行（2022–2024）订单级数据（**合成数据**，不来自任何真实企业）。
- 因此这里的经营洞察（营收 280.88M、利润 111.18M、客单价 1,603.15、利润率 39.58% 等）只用于验证计算与看板口径，不代表真实业务收益。

## 脚本与结果

| 脚本 | 内容 | 结果文件（`../results/`） |
| --- | --- | --- |
| `exp_sales.py` | pandas 结果与 SQLite SQL 在 21 个切片、36 个月度桶上逐项对账；三档规模（17.5 万 / 70 万 / 140 万行）筛选与月度趋势的性能基准（category 编码 + 预排序二分、日汇总预聚合 vs 基线） | `exp_sales_latest.json` |
| `init_cost_check.py` | 上述优化结构的初始化耗时、峰值内存、各维度筛选正确性（8 组筛选与基线 KPI 最大绝对差） | `init_cost_check.json` |

关键数字：

- 对账：pandas vs SQLite 最大绝对差 5.96e-8。
- 性能（独立基准脚本）：组合筛选 42.5 / 107.5 / 508.8 ms → 2.9 / 6.8 / 31.7 ms（约 15×）；140 万行月度趋势 989 ms → 8.6 ms。
- 初始化开销（17.5 万行）：基线内存 25.85 MB → 优化结构 14.54 MB；初始化 48.4 ms / 峰值 19.1 MB；8/8 筛选的 KPI 与基线差为 0。
- SQLite 加索引在 140 万行上退化到 0.77×，因此保留 pandas 路径。

## 边界

- 优化没有集成到看板应用，简历与文档中均按「基准脚本中验证」表述，不能声称线上优化。
- 性能依赖本机 CPU 与单线程环境，只保证同条件对比；未做预热以外的多次重复统计说明见 `exp_sales_latest.json`。
- 合成数据的同比、利润率、贡献度等只验证口径，不是经营结论。

## 复现

```bash
cd projects/sales-analytics-dashboard
<venv>/python.exe experiments/exp_sales.py
<venv>/python.exe experiments/init_cost_check.py
```

结果写到 `../results/`。
