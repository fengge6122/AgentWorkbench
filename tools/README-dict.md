# 词库构建：数据准备

`build_relations.py` 需要的四份数据，一次性拉齐即可。全部公开可下载，建议统一放
`C:/tmp/dictdata/`（约 100 MB），不要放进项目目录（避免每次打包都被扫）。

```bash
mkdir -p /c/tmp/dictdata && cd /c/tmp/dictdata

# 1) NETEM 考研大纲 5530 词（CC BY-NC-SA 4.0，禁商用）
curl -L -o netem.json \
  https://raw.githubusercontent.com/exam-data/NETEMVocabulary/master/netem_full_list.json

# 2) ECDICT 77 万词（MIT，可商用）—— 约 63 MB
curl -L -o ecdict.csv \
  https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv

# 3) Open English WordNet 2025（CC BY 4.0）
curl -L -o oewn.zip https://en-word.net/static/english-wordnet-2025-json.zip
unzip -q oewn.zip -d oewn

# 4) engra 词根词缀（MIT）—— 注意必须 --no-checkout，
#    否则 Windows 上会因 dict/roots/con.yml 撞系统保留名而失败
git clone --no-checkout --depth 1 https://github.com/eslsoft/engra.git engra-repo
python ../../path/to/复盘系统/tools/parse_engra.py \
  --repo engra-repo --out "C:/tmp/dictdata"
```

国内网络如果 GitHub 直连超时，走本机代理：

```bash
export ALL_PROXY=http://127.0.0.1:7897   # curl 用 -x，git 用这个环境变量
```

## 跑构建（三条命令，顺序固定）

```bash
cd "D:/22408/英语2/复盘系统"

# 1) 英语二真题考频（读 _build/lazynote 下 11 套 json）
python tools/build_freq.py

# 2) 四类关系（成员严格限定在考研大纲词内）
python tools/build_relations.py --data-dir "C:/tmp/dictdata"

# 3) 合并成最终词表（释义 + 考频 + 关系 + 英语二例句）
python tools/build_vocab.py
```

主释义单独一条链路（可单独重跑，有缓存不会重复计费）：

```bash
python tools/rewrite_main_sense.py --source exam                       # 真题投票，免费
DS_KEY=sk-xxx python tools/rewrite_main_sense.py --source llm --only-missing   # 补缺口
DS_KEY=sk-xxx python tools/rewrite_main_sense.py --source llm --redo-low       # 重跑低置信
```

`build_vocab.py` 会自动读取 `main_sense.json`（存在才生效），所以顺序是
**freq → relations → main_sense → vocab**。改完主释义要重跑 `build_vocab.py` 才会写进词表。

生成抽检页：

```bash
python tools/make_preview.py          # → docs/词表抽检-v1.0.html
```

预期输出（2026-11 实测，口径为「只留考研词」）：

```
# build_freq.py
考研大纲词 5528 | 屈折映射 10240 条 | 语料 77 段（11 套）
有频次词 2505 | 高频(带考频) 1008 (40.2%)

# build_relations.py
词表 5528 | ECDICT-ky 4801（已剔除） | 关系成员宇宙 5528
有形近词 4415  79.9%
有同义词 3417  61.8%
有词根   2990  54.1%
有同根考研词 2951  53.4%
有派生词 1544  27.9%

# build_vocab.py
词表 5528 | 英语二出现 2505 | 大纲扩展 3023
有释义 5528 | 带考频(高频) 1008 | 有英语二例句 1323
```

## 字段说明（`kaoyan_e2_vocab.json`）

```jsonc
{
  "apply": {
    "word": "apply",
    "phonetic": "ә'plai",
    "tier": "e2",                    // e2=英语二真题出现过；outline=大纲内但 11 套未出现
    "zh": [{"p": "vt.", "g": ["应用"]}, {"p": "vi.", "g": ["申请"]}],
    "zh_brief": "应用、申请",         // NETEM 极简释义
    "zh_main": "应用",               // 英语二语境主释义（高频 1005/1008）
    "main_src": "mid",               // exam=真题投票 / llm=模型判定 / mid=义项聚类
    "main_conf": "mid",              // high 有真题例句支撑；low 无例句推测；mid 聚类层
    "freq": {"e2_read": 4, "e2_all": 5, "e2_papers": 4},  // 仅高频词有，低频为 null
    "root": "", "root_meaning": "", "mnemonic": "",   // apply 不在 engra 家族里，故为空（engra 缺口）
    "family": ["comply", "imply"],   // 同根考研词
    "deriv": ["applicable", "application"],   // 真派生（已剔除屈折 + 非考研词）
    "syn": ["utilise", "enforce"],   // 同义（未按义项分组）
    "alike": ["apple", "ally", "ample", "imply", "reply"],
    "ex": [{"y": "2014", "m": "阅读理解（四选一）", "en": "...", "zh": "..."}]
  }
}
```

## 已知待补（下一步）

1. `root_meaning` 空值 → LLM 生成，限定只能从 engra 已有 2 233 个词根里选
2. `mnemonic` 空值 ≈ 3 200 词 → LLM 按「前缀+词根+后缀」三段格式补
3. `syn` 尚未按义项分组（`application` 会把"涂抹/涂剂"混进来）→ LLM 做义项对齐
4. 形近的「音近」维度未接入 CMUdict
5. 派生词受「只留考研词」约束，≥2 个派生只剩 5.5%（`applicant` 不在大纲）——若接受大纲外常见派生，可放宽

## 同义替换数据的生成链路（2026-11-26）

```
fetch_lazynote.py 2010..2015          # 旧年份 6 套（原来只有 2016-2026）
  → extract_syn_v2.py --years ... --out _build/out/syn_pairs_old.json --src t-old
  → extract_old_syn_llm.py            # 片段口径（懒笔记人工标注的原文片段↔选项片段）
  → filter_syn.py --file ...          # WordNet + LLM 二判，打 k=1 / k=0
  → merge_old_syn.py                  # 两路口径合并去重 + 中文交集过滤，并回 syn_pairs.json
```

- `k=1`（可脱语境）才进速记题库；`k=0` 只在学习视图当「命题人改写」看。
- 旧真题最终 99 对（词级 35 / 可速记 22、短语 64）。近 11 年 322 对，词典补 272 对。
- 缓存：`_build/out/syn2_cache`、`synold_cache`、`synjudge_cache`，重跑不花钱。
- 备份：`_build/out/syn_pairs_2016_2026.json`（并入旧真题前的 594 对）。

## 八哥讲义与数据修正（2026-11-26 下午）

```
# 1. PDF → 词对（14 专题 / 2011-2025 英语一+英语二）
workbuddy-pdf 提取 "八哥老师 阅读同义替换.pdf" → _build/bage/content.md
python tools/parse_bage.py          # → _build/out/syn_bage.json（109 对）
python tools/merge_bage.py          # 并入 syn_pairs.json，src=t-bage

# 2. 真题对照数据修正（补选项、纠方向、剔错位）
python tools/normalize_pairs.py     # 用定位句 + 正确选项双向校验：
                                    # 通过 293 / 交换 26 / 剔除 59
```
- 旧脚本 `fix_syn_pairs.py` 是这一轮的前身（只补选项 + 单侧锚点），已被 `normalize_pairs.py` 取代。
- 备份：`syn_pairs.before-bage.json`、`syn_pairs.before-norm.json`。
