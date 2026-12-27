# -*- coding: utf-8 -*-
"""senses_pool.py —— 按两条硬约束算出「能进义项模块」的词池

约束：
  1. 词必须在这 1199 个高频词里（wordbank.json）——义项模块只做高频词；
  2. 每个义项必须至少有一句真题句。所以「义项」直接以真题里出现过的义项标签为准，
     没在真题里出现过的词典义不进模块（不进 = 不显示，不是显示成「暂无例句」）。

用法：
    python tools/senses_pool.py                  # 概况 + 前 N 个候选
    python tools/senses_pool.py --dump power issue case   # 打印某些词的义项与真题句（写 seed 用）
    python tools/senses_pool.py --dump-top 20 --limit-sent 2
    python tools/senses_pool.py --json           # 写 _build/out/senses_pool.json
"""
import argparse
import collections
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "_build", "out")

# 纯功能词 / 屈折形式：不是「熟词僻义」，做义项卡没意义（高频但内容空）
SKIP = {
    "would", "less", "least", "later", "following", "states", "related", "reading",
    "writing", "learning", "following", "given", "based", "according", "including",
    "used", "known", "called", "expected", "increased", "compared", "likely",
    "such", "same", "other", "only", "also", "even", "still", "much", "many",
    "more", "most", "first", "last", "next", "own", "says", "said", "does",
}


def load():
    wb = json.load(io.open(os.path.join(OUT, "wordbank.json"), encoding="utf-8"))
    es = json.load(io.open(os.path.join(OUT, "exam_sentences.json"), encoding="utf-8"))
    sm = json.load(io.open(os.path.join(OUT, "sense_map.json"), encoding="utf-8"))
    return wb, es, sm


def build_pool():
    wb, es, sm = load()
    freq = {w["word"].lower(): w["freq"] for w in wb}
    cefr = {w["word"].lower(): w.get("cefr", "") for w in wb}
    pool = []
    for w, arr in es.items():
        if w in SKIP:
            continue
        by_lab = collections.OrderedDict()
        for s in arr:
            lab = (s.get("s") or "").strip()
            if not lab:
                continue
            by_lab.setdefault(lab, []).append(s)
        # 硬约束 2：只有「真题里真出现过、且有句子」的义项才算义项
        senses = [{"label": k, "sent": v} for k, v in by_lab.items() if v]
        if len(senses) < 2:
            continue
        e2 = sum(1 for s in arr if s.get("p") == "英语二")
        smlabs = {x["label"] for x in sm.get(w, [])}
        pool.append({
            "w": w, "freq": freq.get(w, 0), "cefr": cefr.get(w, ""),
            "n": len(senses), "nSent": len(arr), "nE2": e2,
            "allInSenseMap": all(s["label"] in smlabs for s in senses),
            "senses": senses,
        })
    pool.sort(key=lambda x: (-x["freq"], x["w"]))
    return pool, freq


def dump(pool, words, limit):
    idx = {p["w"]: p for p in pool}
    for w in words:
        p = idx.get(w)
        if not p:
            print("### %s —— 不在池里（不在 1199 / 义项 <2 / 被 SKIP）" % w)
            continue
        print("### %s  freq=%d %s  义项=%d 句=%d 英二=%d" % (w, p["freq"], p["cefr"], p["n"], p["nSent"], p["nE2"]))
        for s in p["senses"]:
            print("  [%s] %d 句" % (s["label"], len(s["sent"])))
            for x in s["sent"][:limit]:
                print("     %s %s | %s" % (x.get("y"), x.get("p"), (x.get("en") or "")[:120]))
                print("       → %s" % (x.get("zh") or "")[:120])
        print()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dump", nargs="*", default=None)
    ap.add_argument("--dump-top", type=int, default=0)
    ap.add_argument("--todo", type=int, default=0, help="打印还没写进 seed 的前 N 个词（含真题句），续写用")
    ap.add_argument("--todo-list", action="store_true", help="只列还没写的词，不打印句子")
    ap.add_argument("--limit-sent", type=int, default=2)
    ap.add_argument("--limit", type=int, default=40)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    pool, freq = build_pool()
    if a.dump is not None:
        dump(pool, a.dump, a.limit_sent)
        return
    if a.dump_top:
        dump(pool, [p["w"] for p in pool[:a.dump_top]], a.limit_sent)
        return

    sys.path.insert(0, HERE)
    from senses_seed import SEED
    todo = [p for p in pool if p["w"] not in SEED]
    if a.todo or a.todo_list:
        if a.todo_list:
            for i, p in enumerate(todo, 1):
                print("%3d %-14s f%-4d %d义  %s" % (
                    i, p["w"], p["freq"], p["n"], " / ".join(s["label"] for s in p["senses"])[:50]))
            print("\n共 %d 词待写" % len(todo))
        else:
            dump(pool, [p["w"] for p in todo[:a.todo]], a.limit_sent)
        return

    print("1199 高频词里，真题出现过 ≥2 个义项且每义都有句子的：%d 词" % len(pool))
    print("  其中 ≥3 义：%d；≥4 义：%d" % (
        sum(1 for p in pool if p["n"] >= 3), sum(1 for p in pool if p["n"] >= 4)))
    print("  义项合计：%d 条；真题句合计：%d 句" % (
        sum(p["n"] for p in pool), sum(p["nSent"] for p in pool)))
    print("  标签全部能在 sense_map 里找到的：%d / %d" % (
        sum(1 for p in pool if p["allInSenseMap"]), len(pool)))
    print()
    print("%-12s %5s %4s %5s %4s  %s" % ("word", "freq", "义", "句", "英二", "labels"))
    for p in pool[:a.limit]:
        print("%-12s %5d %4d %5d %4d  %s" % (
            p["w"], p["freq"], p["n"], p["nSent"], p["nE2"],
            " / ".join(s["label"] for s in p["senses"])[:60]))

    if a.json:
        os.makedirs(OUT, exist_ok=True)
        dst = os.path.join(OUT, "senses_pool.json")
        io.open(dst, "w", encoding="utf-8").write(json.dumps(pool, ensure_ascii=False, indent=1))
        print("\n→ %s" % dst)


if __name__ == "__main__":
    main()
