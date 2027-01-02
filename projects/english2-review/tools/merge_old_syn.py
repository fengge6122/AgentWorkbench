# -*- coding: utf-8 -*-
"""把旧真题（2010-2015）同义对并入主数据 syn_pairs.json

口径说明：
  - 新数据来自 tools/extract_syn_v2.py --years 2010..2015（src=t-old）+ filter_syn 质检
  - 词级的 k=0（只在原句成立）再补一道中文交集过滤：
    释义一个共同字都没有的（affect/问题、firm/员工）属于抽取噪声，直接丢
  - 短语级全部保留（原文片段 ↔ 选项片段，本身就是「同义改写」）
"""
import json
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_build", "out")
MAIN = os.path.join(OUT, "syn_pairs.json")
OLD = os.path.join(OUT, "syn_pairs_old.json")        # 整句口径（题干+选项+定位句）
FRAG = os.path.join(OUT, "syn_pairs_old_frag.json")  # 片段口径（懒笔记人工标注片段）
BAK = os.path.join(OUT, "syn_pairs_2016_2026.json")

PUNCT = set("、，；。：的之了和与或")


def zh_overlap(p):
    a = set(p.get("a_zh") or "") - PUNCT
    b = set(p.get("b_zh") or "") - PUNCT
    return len(a & b)


def main():
    d = json.load(open(MAIN, encoding="utf-8"))
    pairs = d["pairs"]
    if not any(p.get("src") == "t-old" for p in pairs):
        shutil.copy(MAIN, BAK)
        print("备份 →", BAK)

    pairs = [p for p in pairs if p.get("src") != "t-old"]
    frag = json.load(open(FRAG, encoding="utf-8"))["pairs"] if os.path.exists(FRAG) else []
    sent = json.load(open(OLD, encoding="utf-8"))["pairs"]
    # 两路口径合并：片段版对齐更准，优先；k=1 优先于 k=0
    old, seen = [], set()
    for p in sorted(frag + sent, key=lambda x: (-int(bool(x.get("k"))), 0 if x in frag else 1)):
        key = (p["a"], p["b"])
        rkey = (p["b"], p["a"])
        if key in seen or rkey in seen:
            continue
        seen.add(key)
        old.append(p)
    keep, drop = [], []
    for p in old:
        # 词级：不 k 的要中文有交集；短语级同样要求中文沾边（否则是整句抽取的错位）
        if not p["k"] and zh_overlap(p) < 1:
            drop.append(p)
            continue
        keep.append(p)

    # 去单复数重复：makes fun of / make fun of 只留一条
    kept = set()
    uniq = []
    for p in keep:
        a2, b2 = p["a"], p["b"]
        la, lb = a2[:-1], b2[:-1]
        if (a2.endswith("s") and (la, b2) in kept) or ((a2 + "s", b2) in kept):
            continue
        if (b2.endswith("s") and (a2, lb) in kept) or ((a2, b2 + "s") in kept):
            continue
        kept.add((a2, b2))
        uniq.append(p)
    keep = uniq

    for p in keep:
        p["src"] = "t-old"
    allp = pairs + keep
    allp.sort(key=lambda x: (-(1 if x.get("src") in ("t-item", "t-lazy") else 0), -(int(x.get("y") or 0)), x["a"]))
    d["pairs"] = allp
    d["meta"] = dict(d.get("meta") or {})
    d["meta"]["old"] = len(keep)
    d["meta"]["old_dropped"] = len(drop)
    json.dump(d, open(MAIN, "w", encoding="utf-8"), ensure_ascii=False, indent=0)

    kb = [p for p in keep if p["kind"] == "word"]
    print("近11年", len(pairs), "| 旧真题", len(keep),
          f"（词级 {len(kb)}，其中可速记 {sum(1 for p in kb if p['k'])}；短语 {len(keep)-len(kb)}）",
          "| 丢弃噪声", len(drop))
    print("合计", len(allp), "对")


if __name__ == "__main__":
    main()
