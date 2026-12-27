# -*- coding: utf-8 -*-
"""同义对定向与补全：用真题原文/正确选项校正 a/b、补齐两侧译文

背景（2026-11-26 用户反馈）：
  - 有的卡片「选项」是空的（t-lazy 来自人工标注，只存了原文片段）
  - 有的卡片「原文里找不到 a」（automatic↔convenience），甚至 a/b 是反的
    （adjust↔evolve：adjust 其实是选项里的词，原文是 evolve）

做法：对每对有年份的条目，回查懒笔记该题：
  psg = 定位句原文 / opt = 正确选项原文
  1) a 在 psg 且 b 在 opt          → 方向对，补两侧译文
  2) b 在 psg 且 a 在 opt          → 方向反了，交换 a/b 与两侧中文
  3) 只有一侧落得上                → 多半是抽取错位，剔除
  4) 两边都落不上                  → 剔除
八哥板块（t-bage）里英语二的条目同样按题号回查；英语一无真题库，保持原样。

用法：python tools/normalize_pairs.py [--dry]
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
    if not a or not text:
        return False
    low = text.lower()
    if a.lower() in low:
        return True
    ka = key5(a)
    if len(ka) < 4:
        return False
    return any(key5(w) == ka for w in re.findall(r"[a-z][a-z'\-]+", low))


def index():
    idx = {}
    for f in sorted(glob.glob(os.path.join(LZ, "*.json"))):
        if os.path.basename(f).startswith("_"):
            continue
        y = int(os.path.basename(f)[:4])
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            for q in sec.get("questions") or []:
                if q.get("kind") != "reading":
                    continue
                loc = next((r for r in (q.get("rows") or []) if r.get("type") == "locate"), None)
                opts = q.get("options") or []
                good = next((o for o in opts if o.get("key") == q.get("answer")), None)
                idx[(y, str(q.get("no")))] = {
                    "psg": (loc or {}).get("en", "")[:170],
                    "psg_zh": (loc or {}).get("zh", "")[:170],
                    "opt": (good or {}).get("text", "")[:170],
                    "opt_zh": (good or {}).get("zh", "")[:170],
                }
    return idx


def main():
    dry = "--dry" in sys.argv
    idx = index()
    d = json.load(open(MAIN, encoding="utf-8"))
    keep, stat = [], {"ok": 0, "swap": 0, "drop": 0, "skip": 0}
    dropped = []
    for p in d["pairs"]:
        if not p.get("y") or p["src"] == "d-dic":
            keep.append(p)
            stat["skip"] += 1
            continue
        if p["src"] == "t-bage" and p.get("paper") != "英语二":
            keep.append(p)
            stat["skip"] += 1
            continue
        e = idx.get((int(p["y"]), str(p.get("no"))))
        if not e or not e["psg"] or not e["opt"]:
            keep.append(p)
            stat["skip"] += 1
            continue

        a, b = p["a"], p["b"]
        a_in_psg, b_in_opt = anchored(a, e["psg"]), anchored(b, e["opt"])
        b_in_psg, a_in_opt = anchored(b, e["psg"]), anchored(a, e["opt"])

        if not (a_in_psg and b_in_opt) and (b_in_psg and a_in_opt):
            p["a"], p["b"] = b, a
            p["a_zh"], p["b_zh"] = p.get("b_zh", ""), p.get("a_zh", "")
            p["kind"] = "phrase" if (" " in p["a"] or " " in p["b"]) else "word"
            a, b = p["a"], p["b"]
            a_in_psg, b_in_opt = b_in_psg, a_in_opt
            stat["swap"] += 1

        if a_in_psg and b_in_opt:
            if p["src"] != "t-bage" or True:
                stat["ok"] += 1
                p["gap_src"] = e["psg"]
                p["psg_zh"] = e["psg_zh"]
                p["gap_opt"] = e["opt"]
                p["opt_zh"] = e["opt_zh"]
            keep.append(p)
            continue

        if p["src"] == "t-bage":
            # 讲义词对本身可信，只是找不到对应句子：清掉不一致的现场字段，保留词对
            p["gap_src"] = ""
            p["psg_zh"] = ""
            p["gap_opt"] = ""
            p["opt_zh"] = ""
            keep.append(p)
            stat["skip"] += 1
            continue

        stat["drop"] += 1
        dropped.append((p["src"], p["y"], a, b, a_in_psg, b_in_opt, b_in_psg, a_in_opt))
        continue

    print("校验：方向正确 %d · 交换 %d · 剔除 %d · 跳过 %d · 保留 %d" %
          (stat["ok"], stat["swap"], stat["drop"], stat["skip"], len(keep)))
    for x in dropped[:10]:
        print("   drop", x)
    if not dry:
        shutil.copy(MAIN, MAIN.replace(".json", ".before-norm.json"))
        d["pairs"] = keep
        d["meta"] = dict(d.get("meta") or {})
        d["meta"].update({"norm_ok": stat["ok"], "norm_swap": stat["swap"], "norm_drop": stat["drop"]})
        json.dump(d, open(MAIN, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
        print("写出", MAIN)


if __name__ == "__main__":
    main()
