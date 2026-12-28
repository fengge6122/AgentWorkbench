# yolo-research（Scientific Reports 论文相关，仅说明）

本目录不是代码项目，只用于说明一篇已发表论文及本人在其中的参与内容；**论文原始数据（胎盘病理切片图像）、标注、训练权重、审稿材料均不随本仓库分发**。

## 论文

- 标题：Automated detection of fetal vascular malperfusion via data augmentation and algorithm improvement
- 期刊：Scientific Reports（2026）
- DOI：<https://doi.org/10.1038/s41598-026-39942-1>
- 作者排序：第三作者（团队成果，非个人独立完成）

## 研究内容与本人参与

- 研究对象：胎儿血管灌注不良（FVM）的显微图像检测；310 例患者胎盘、1,892 / 234 / 242 张图像（按患者 8:1:1 划分），MONAI 数据增强后训练集 3,784 张，7 类病灶。
- 本人参与：YOLO 系列与非 YOLO 检测模型（RT-DETR、Faster R-CNN、RTMDet 等）对比实验的数据整理、指标统计与结果复核；MONAI 增强 × LocalWindow 注意力模块 4 组消融实验的结果核对；熵权 TOPSIS 综合评分与 Wilcoxon 符号秩检验（7 类病灶）的统计核对；WPS / Origin 论文图表绘制；审稿阶段实验数据与图表（表 7、图 11 等）核对。
- 论文报告（团队整体结果）：最终模型 Precision 0.6716、Recall 0.7516、F1 0.7094、mAP50 0.7582、mAP50-95 0.4759，较 YOLOv11 基线 Recall +9.77%、mAP50 +6.53%。

## 数据与代码可获取性

- 医学图像涉及患者隐私与机构授权，**不可公开**；分析脚本、统计表格与实验图表保存在作者本地归档中。
- 论文与补充材料以期刊官网为准：<https://doi.org/10.1038/s41598-026-39942-1>
