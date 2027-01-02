# -*- coding: utf-8 -*-
"""校验 app/data/roots.json：数量、字段、重复、与现有词库/例句/生词本是否对得上

用法：python tools/check_roots.py
全部通过时退出码 0；有问题打印出来并以 1 退出。
"""
import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ROOTS = os.path.join(ROOT, "app", "data", "roots.json")
STUDY = os.path.join(ROOT, "app", "data", "study.json")
KV = os.path.join(ROOT, "_build", "out", "kaoyan_e2_vocab.json")
WB = os.path.join(ROOT, "_build", "out", "wordbank.json")
ES = os.path.join(ROOT, "_build", "out", "exam_sentences.json")

errs, warns = [], []


def err(msg):
    errs.append(msg)


def load(p, default=None):
    if not os.path.exists(p):
        return default
    with io.open(p, encoding="utf-8") as f:
        return json.load(f)


def main():
    d = load(ROOTS)
    if not d:
        print("! 缺少", ROOTS, "先跑 tools/import_roots.py")
        return 1
    roots = d.get("roots") or []

    # 1. 60 个词根，编号 1-60 不缺
    if len(roots) != 60:
        err("词根数量 %d，应为 60" % len(roots))
    nos = sorted(r.get("no") for r in roots)
    if nos != list(range(1, 61)):
        err("词根编号不连续：缺 %s" % [i for i in range(1, 61) if i not in nos])

    # 2. 例词 325 个且不重复
    words = [e["w"] for r in roots for e in r.get("words") or []]
    if len(words) != 325:
        err("例词数量 %d，应为 325" % len(words))
    dup = sorted({w for w in words if words.count(w) > 1})
    if dup:
        err("例词重复：%s" % dup[:10])

    # 3. 每个例词字段完整
    for r in roots:
        if not r.get("root") or not r.get("meaning"):
            err("词根 %s 缺 root/meaning" % r.get("id"))
        if not r.get("words"):
            err("词根 %s 没有例词" % r.get("id"))
        for e in r["words"]:
            if not e.get("formula"):
                err("%s 缺 formula" % e.get("w"))
            if not e.get("pos"):
                err("%s 缺词性" % e.get("w"))
            if not e.get("zh"):
                err("%s 缺中文" % e.get("w"))

    # 4. 已知错词已修
    joined = json.dumps(d, ensure_ascii=False)
    for bad in ("diff er", "suff er", "similate", "<!--"):
        if bad in joined:
            err("仍残留 %r" % bad)
    for good in ("differ", "suffer", "simulate", "assimilate"):
        if good not in words:
            warns.append("词表里没有 %s（若原文没有可忽略）" % good)

    # 5. 与现有词库/例句/生词本对得上
    kv = load(KV, {}).get("words", {})
    wb = load(WB, [])
    wbset = {x["word"].lower() for x in wb}
    es = load(ES, {})
    esset = {w for w, arr in es.items() if any(s.get("p") == "英语二" for s in arr)}
    st = load(STUDY, {})
    cards = set(((st.get("srs") or {}).get("cards") or {}).keys())

    in_kv = [w for w in words if w.lower() in kv]
    in_wb = [w for w in words if w.lower() in wbset]
    in_es = [w for w in words if w.lower() in esset]
    in_book = [w for w in words if w.lower() in cards]
    print("词根 %d / 例词 %d（去重 %d）" % (len(roots), len(words), len(set(words))))
    print("在考研词库 %d · 在高频词单 %d · 有英语二例句 %d · 已在生词本 %d"
          % (len(in_kv), len(in_wb), len(in_es), len(in_book)))
    if in_kv and len(in_kv) < 200:
        err("考研词库命中只有 %d，明显偏低（预期约 269）" % len(in_kv))

    # 6. 每个例词的 formula 里应能看到本词根或某个变体
    miss = []
    for r in roots:
        variants = [v.lower() for v in (r.get("variants") or [r["root"]])]
        for e in r["words"]:
            f = (e.get("formula") or "").lower()
            if not any(v and v in f for v in variants):
                miss.append((r["no"], e["w"], e["formula"]))
    if miss:
        warns.append("%d 条例词的拆解里看不到本词根（可能是变体写法，抽查）" % len(miss))
        for x in miss[:5]:
            print("   ·", x)

    for w in warns:
        print("· 提示:", w)
    if errs:
        print("\n✗ 未通过 %d 项：" % len(errs))
        for x in errs:
            print("   -", x)
        return 1
    print("\n✓ 全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
