# -*- coding: utf-8 -*-
"""同义对数据修整：补选项片段 + 校验「原文里真的有这个词」

要解决三件事（2026-11-26 用户反馈）：
  1. 有的卡片只有「原文」没有「选项」——因为 t-lazy 来自懒笔记人工标注，只存了原文片段。
     这里用 (年份, 题号) 回查懒笔记，把该题的**正确选项**和**定位句译文**补回去。
  2. 「原文找不到同义词」——t-item 整句抽取偶尔会产出没落在原文里的词（automatic↔convenience）。
     这里逐条校验 a 是否出现在原文片段里（带简单词形还原），找不到的直接剔除。
  3. d-dic（词典同义）本来就没有真题选项，不补也不删，前端不渲染空的「选项」行即可。

用法：python tools/fix_syn_pairs.py [--dry]
"""
import glob
import json
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_build", "out")
MAIN = os.path.join(OUT, "syn_pairs.json")
LZ = os.path.join(ROOT, "_build", "lazynote")

SUF = ("ingly", "edly", "ing", "ies", "ied", "ed", "es", "s", "ly", "er", "est")


def stem(w):
    w = re.sub(r"[^a-z]", "", w.lower())
    for suf in SUF:
        if len(w) - len(suf) >= 3 and w.endswith(suf):
            return w[: -len(suf)]
    return w


def key5(w):
    s = stem(w)
    return s[:5] if len(s) >= 5 else s


def anchored(a, text):
    """a 是否出现在 text 里（词形宽松匹配）"""
    if not a or not text:
        return False
    low = text.lower()
    if a.lower() in low:
        return True
    ka = key5(a)
    if len(ka) < 4:
        return False
    for w in re.findall(r"[a-z][a-z'\-]+", low):
        if key5(w) == ka:
            return True
    return False


def lazy_index():
    idx = {}
    for f in sorted(glob.glob(os.path.join(LZ, "*.json"))):
        if os.path.basename(f).startswith("_"):
            continue
        y = int(os.path.basename(f)[:4])
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            paras = " ".join((x.get("en") or "") for x in (sec.get("paras") or []))
            for q in sec.get("questions") or []:
                if q.get("kind") != "reading":
                    continue
                loc = next((r for r in (q.get("rows") or []) if r.get("type") == "locate"), None)
                opts = q.get("options") or []
                good = next((o for o in opts if o.get("key") == q.get("answer")), None)
                idx[(y, str(q.get("no")))] = {
                    "text": paras[:6000],
                    "psg": (loc or {}).get("en", "")[:160],
                    "psg_zh": (loc or {}).get("zh", "")[:160],
                    "opt": (good or {}).get("text", "")[:160],
                    "opt_zh": (good or {}).get("zh", "")[:160],
                }
    return idx


def main():
    dry = "--dry" in sys.argv
    idx = lazy_index()
    d = json.load(open(MAIN, encoding="utf-8"))
    pairs = d["pairs"]
    filled = dropped = 0
    keep = []
    drop_detail = []

    for p in pairs:
        src = p.get("src")
        if p.get("y"):
            e = idx.get((int(p["y"]), str(p.get("no"))))
            if e:
                # 1) 补选项 / 译文（t-lazy 这类人工标注片段缺选项）
                if not p.get("gap_opt") and e["opt"]:
                    p["gap_opt"] = e["opt"]
                    p["opt_zh"] = p.get("opt_zh") or e["opt_zh"]
                    filled += 1
                if not p.get("psg_zh") and e["psg_zh"]:
                    p["psg_zh"] = e["psg_zh"]
                # 2) 校验原文锚点：原句找不到 a 就用定位句覆盖，仍找不到则剔除
                text = e["psg"] or p.get("gap_src") or ""
                # 卡片上展示的是这段原文，所以必须在**这段**里找得到 a；找不到就剔
                if not anchored(p["a"], text):
                    if anchored(p["a"], p.get("gap_src") or ""):
                        text = p["gap_src"]
                    else:
                        dropped += 1
                        drop_detail.append((src, p["y"], p["a"], p["b"], (text or "")[:60]))
                        continue
                elif e["psg"]:
                    p["gap_src"] = e["psg"]
        keep.append(p)

    print("补选项", filled, "| 剔除（原文找不到 a）", dropped, "| 保留", len(keep))
    for x in drop_detail[:20]:
        print("   drop", x)
    if not dry:
        shutil.copy(MAIN, MAIN.replace(".json", ".before-fix.json"))
        d["pairs"] = keep
        d["meta"] = dict(d.get("meta") or {})
        d["meta"]["fixed_filled"] = filled
        d["meta"]["fixed_dropped"] = dropped
        json.dump(d, open(MAIN, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
        print("写出", MAIN)
    else:
        print("dry run，未写盘")


if __name__ == "__main__":
    main()
