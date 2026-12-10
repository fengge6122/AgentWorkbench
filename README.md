# 英语二复盘系统

考研英语（二）真题的做题 / 订正 / 复盘 / 二刷工具。离线优先：双击一个 HTML 就能用；登录后可与云端同步。

- 本地版：`app/index.html`（约 7.0 MB，双击打开，完全离线）
- 线上版：https://ky2-review.pages.dev （Cloudflare Pages + D1）
- 当前版本：**v1.13**（2026-12-10）

---

## 快速开始

### 只想用（不改代码）

双击 `app/index.html`。

### 改代码

```bash
cd "D:/22408/英语2/复盘系统"

# 改 app/src/*.js 或 style.css 之后，必须重新打包
python app/build.py            # → 生成 app/index.html

# 跑测试
node app/test_srs.js           # 纯逻辑单测（无需装任何东西）
python app/test_senses.py      # 义项模块验收（44 项，含两条数据硬约束）
python app/test_feat.py        # 端到端验收（103 项）
python app/test_ui.py          # UI 验收（80 项）
python app/test_mobile.py      # 手机 390×844 布局（36 项，含义项）

# 发到线上（会先重新构建，再注入 cloud-sync.js）
cd deploy/cf
python scripts/deploy_all.py --skip-secrets   # 日常发版务必带 --skip-secrets，原因见手册 5.3

# 全量备份（源码 + 数据 + 产物，约 100 MB）
python tools/snapshot.py --label 说明文字
```

---

## 目录结构

```
复盘系统/
├─ app/                       前端（单文件应用的源码与产物）
│  ├─ src/                    源码：18 个 JS 模块 + style.css + template.html
│  │  └─ vendor/              pdf.js（唯一的第三方库）
│  ├─ build.py                打包器：src + 数据 → index.html
│  ├─ index.html              产物（不入 git，由 build.py 生成）
│  ├─ test_*.js / test_*.py   单元测试与端到端验收
│  ├─ data/                   seed.json（种子题）；study.json 与 history/ 是本机学习数据，不入 git
│  └─ 使用说明.md             面向使用者的功能说明
├─ deploy/cf/                 Cloudflare 部署
│  ├─ functions/              Pages Functions：_middleware.js 门禁 + api/[[path]].js REST
│  ├─ public/                 静态目录（index.html 为生成的产物）
│  ├─ schema.sql              D1 建表语句
│  ├─ scripts/deploy_all.py   一键可重入部署
│  ├─ wrangler.toml           项目名 / D1 绑定
│  └─ .deploy-info.json       线上密钥（不入 git！）
├─ tools/                     数据管线（23 个 Python 脚本，纯标准库）
├─ docs/                      技术文档、版本计划、验收证据
├─ _build/                    构建中间产物与真题源文件（108 MB，不入 git）
└─ _backup_*/                 手工备份副本（不入 git）
```

---

## 文档索引

| 文档 | 用途 |
|---|---|
| [`docs/技术栈.md`](docs/技术栈.md) | 用了什么技术、为什么这么选、哪些明确不用 |
| [`docs/开发与发布手册.md`](docs/开发与发布手册.md) | 构建、测试、部署、回滚、排障、密钥管理 |
| [`app/使用说明.md`](app/使用说明.md) | 功能怎么用（面向使用者） |
| [`deploy/cf/README-部署.md`](deploy/cf/README-部署.md) | Cloudflare 首次部署步骤 |
| `docs/计划-v*.md` | 每个版本的需求与实现方案（按版本号递增） |
| `docs/事故分析-*.md` | 线上/数据事故复盘 |

---

## 版本历史（摘要）

| 版本 | 内容 |
|---|---|
| v0.3 – v0.4 | 试卷结构化、标注导入与持久化 |
| v0.7 | 背单词真题例句、可配置快捷键、TTS 修复 |
| v0.8 – v1.0 | 五大模块、左侧批注、词族助记 |
| v1.1 | 标签释义、全源搜索、同义替换 |
| v1.2 | 上线部署（Cloudflare Pages + D1）、多端同步 |
| v1.3 | 定位到句、标注仪表盘（含自由画笔） |
| v1.4 | 原文 ↔ 选项同屏对比面板 |
| v1.5 | 删对比小钮、对比面板常驻高亮同义替换 |
| v1.6 | 全词库查词 + AI 兜底、例句带句译、批注与对比面板布局修复、背单词点词、中文搜索 |
| v1.7 | 作文训练（2010–2026 真题、限时写作、模板库、批改报告、提示词中心） |
| v1.8 | 词根学习/背诵（60 词根 + 325 例词，例词默认一起背）、顶栏收成「真题 / 背诵 / 工具」、背诵中心 |
| v1.9 | 「背单词」三本词书（生词本 / 高频 1199 / 考研 5528，进度各自独立）、词根 R 与回车键对齐背单词 |
| v1.10 | 模板库「打包 md」（整库导出成一份可直接贴给 GPT 的整理稿） |
| v1.11 | 作文默写手感 + 模板库目录（含默写快捷键、全文默写） |
| v1.12 | **义项**（熟词僻义的推导训练：落词 + 为什么 + 触发 + 四选一练习 + 义项背诵） |
| v1.13 | 义项扩词与数据整理：**198 词 / 477 义项 / 501 句真题**，只收 1199 高频词、每个义项必有真题句（构建强制校验） |

---

## 三条铁律

1. **改完 `src/` 必须 `python app/build.py`**，否则你在浏览器里看到的还是旧代码。
2. **密钥不进 git**：`deploy/cf/.deploy-info.json`、`.dev.vars` 已在 `.gitignore` 中，别用 `git add -f` 强加。
3. **`_build/` 不在 git 里**，但重建需要它（真题 docx + 结构化 JSON）。它只存在于本机与全量备份包中，别手滑删掉。
