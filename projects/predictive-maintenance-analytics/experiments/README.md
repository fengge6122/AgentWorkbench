# 本地评测实验（predictive-maintenance-analytics）

本目录是在复现上游 [abrahamkaunda-create/predictive-maintenance-analytics](https://github.com/abrahamkaunda-create/predictive-maintenance-analytics) 后补充的模型评估与数据泄漏审计脚本。
**看板、数据校验、建模与 SQL 分析均为上游已有功能**；未改动 `app.py` 与 `src/`。

## 数据

- `data/raw/ai4i2020.csv`：UCI AI4I 2020 Predictive Maintenance 数据集（**公开的合成数据**，10,000 行、14 字段、故障 339 条 = 3.39%），随上游仓库分发。
- 原始来源：UCI Machine Learning Repository, AI4I 2020 (Matzka, 2020)，特征为空气/过程温度、转速、扭矩、工具磨损、设备类型；目标 `Machine failure` 与 5 个故障模式列。
- 本实验的派生特征只由允许的输入列计算，训练/测试无重复行；全部结论只针对该合成数据，不代表真实设备工况。

## 脚本与结果

| 脚本 | 内容 | 结果文件（`../results/`） |
| --- | --- | --- |
| `exp_pm.py` | 8 个模型 5 折交叉验证 + 独立测试集（2,000 条 / 68 故障）；PR-AUC、阈值与成本分析、置换重要性 | `exp_pm_latest.json`、`exp_pm_test_predictions.csv`（逐样本概率） |
| `leakage_audit.py` | 泄漏审计：特征排除清单、派生特征重算、训练/测试重复行与特征重叠、单特征 AUC、OOF 阈值、Bootstrap 复核 | `leakage_audit.json` |

关键数字：

- CV PR-AUC：逻辑回归 0.459、随机森林 0.897、HGB 0.889；测试集 HGB PR-AUC 0.901、精确率 0.950、召回 0.838、F1 0.891；Bootstrap 1,000 次 PR-AUC 95% CI 0.825–0.954。
- 逻辑回归（平衡权重）召回 0.882 但精确率仅 0.180。
- 成本分析（合成数据的假设成本）：漏检:误报 = 20:1 时 RF 阈值优化后成本 322 → 183（全量巡检 1,932）；5–100:1 下 RF 1,602 → 599。
- 泄漏审计：无重复行 / 无目标泄漏；单特征最高 AUC 0.77（扭矩），派生特征与已报告指标重算一致。

## 边界

- 成本比是假设值，不是真实维修成本；数据为合成数据。
- PR-AUC 按 `average_precision_score`（AP）口径；OOF 阈值选择在交叉验证预测上完成，测试集只用于最终报告。
- 置换重要性只说明模型行为，不等价于因果。

## 复现

```bash
cd projects/predictive-maintenance-analytics
<venv>/python.exe experiments/exp_pm.py
<venv>/python.exe experiments/leakage_audit.py
```

结果写到 `../results/`。
