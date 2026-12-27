# -*- coding: utf-8 -*-
"""senses_seed.py + exam_sentences.json + wordbank.json → app/data/senses.json

用法：
  python tools/build_senses.py            # 构建（写 app/data/senses.json）
  python tools/build_senses.py --check    # 只校验，不写文件
  python tools/build_senses.py --stat     # 打印每词的义项数 / 真题句数

两条硬约束（不满足直接报错退出，不允许「先放着」）：
  1. 词必须在 1199 高频词表里（_build/out/wordbank.json）；
  2. 每个义项必须至少挂到一句真题句——真题里没出现过的义项不许进模块。

其他要点：
- 真题句可以来自英语一（senses.json 自带句子正文与出处，前端不查 examSentences），
  排序时英语二优先、其次年份新到旧。
- 义项 id 用 <word>-<n>，前端卡 key 用 s:<word>:<id>，换数据不会串进度。
"""
import json
import os
import sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "data", "senses.json")
ES = os.path.join(ROOT, "_build", "out", "exam_sentences.json")
WB = os.path.join(ROOT, "_build", "out", "wordbank.json")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from senses_seed import SEED  # noqa: E402

MAX_EX = 2   # 每个义项最多挂几句（一义一句就够，多了反而分散）


def rj(p):
    if not os.path.exists(p):
        return {}
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def norm(s):
    return "".join(str(s or "").split())


def load_es():
    return rj(ES)


def hf_words():
    wb = rj(WB)
    return {w["word"].lower() for w in wb} if isinstance(wb, list) else set()


def match_sense(word, sense, es):
    """按 label 别名精确匹配真题句（允许别名互为包含，但不做模糊猜测）。"""
    labels = [norm(x) for x in sense.get("label", [])]
    hits = []
    for s in es.get(word, []):
        tag = norm(s.get("s"))
        if not tag:
            continue
        if any(tag == lb or lb in tag or tag in lb for lb in labels):
            hits.append(s)
    hits.sort(key=lambda x: (0 if x.get("p") == "英语二" else 1, -int(x.get("y") or 0)))
    out = []
    for s in hits[:MAX_EX]:
        out.append({
            "y": s.get("y", ""), "p": s.get("p", ""), "m": s.get("m", ""),
            "en": s.get("en", ""), "zh": s.get("zh", ""), "s": s.get("s", ""),
        })
    return out


def build():
    es = load_es()
    hf = hf_words()
    words, errors = [], []
    n_senses = n_ex = 0
    seen_words = set()

    for w, item in SEED.items():
        if w in seen_words:
            errors.append("%s: 词重复定义" % w)
        seen_words.add(w)
        if hf and w not in hf:
            errors.append("%s: 不在 1199 高频词表里（约束 1）" % w)
            continue

        pos, kind, root, senses = item
        if not str(root).strip():
            errors.append("%s: 本义锚为空" % w)
        if len(senses) < 2:
            errors.append("%s: 只有 %d 个义项，不够成卡（至少 2）" % (w, len(senses)))

        seen_land, seen_label = set(), set()
        out_senses = []
        for i, s in enumerate(senses, 1):
            labels = [x.strip() for x in s.get("label", []) if x.strip()]
            land = (s.get("land") or "").strip()
            path = (s.get("path") or "").strip()
            trig = [x.strip() for x in (s.get("trig") or []) if x.strip()]

            if not labels:
                errors.append("%s#%d: label 为空" % (w, i))
            if not land:
                errors.append("%s#%d: land 为空" % (w, i))
            if not path:
                errors.append("%s#%d: path 为空" % (w, i))
            if not trig:
                errors.append("%s#%d: trig 为空（没有搭配触发就无法出题）" % (w, i))
            if land in seen_land:
                errors.append("%s: 落词重复 %s" % (w, land))
            seen_land.add(land)
            for lb in labels:
                if lb in seen_label:
                    errors.append("%s: 标签跨义项重复 %s" % (w, lb))
                seen_label.add(lb)

            ex = match_sense(w, s, es)
            if not ex:
                errors.append("%s#%d[%s]: 一句真题句都没有（约束 2）" % (w, i, "/".join(labels)))
            n_ex += len(ex)
            n_senses += 1
            out_senses.append({
                "id": "%s-%d" % (w, i),
                "label": labels,
                "land": land,
                "path": path,
                "trig": trig,
                "ex": ex,
                "eg": [],
                "note": (s.get("note") or "").strip(),
                "sn": s.get("sn", ""),
            })

        words.append({"w": w, "pos": pos, "kind": kind, "root": str(root).strip(), "senses": out_senses})

    # 没有义项的词（全被约束卡掉）不留空卡
    words = [x for x in words if x["senses"]]
    data = {
        "meta": {
            "ver": 2,
            "built": date.today().isoformat(),
            "total": len(words),
            "senses": n_senses,
            "ex": n_ex,
            "src": "tools/senses_seed.py + exam_sentences.json + wordbank.json（1199 高频词）",
            "rule": "词必须在 1199 高频词表内；每个义项至少 1 句真题句（英语一/二都算真题）。",
        },
        "words": words,
    }
    return data, errors


def main():
    check = "--check" in sys.argv
    stat = "--stat" in sys.argv
    data, errors = build()
    m = data["meta"]

    if stat:
        for x in data["words"]:
            e2 = sum(1 for s in x["senses"] for e in s["ex"] if e["p"] == "英语二")
            ex = sum(len(s["ex"]) for s in x["senses"])
            print("%-14s %d 义 %d 真题句（英二 %d）" % (x["w"], len(x["senses"]), ex, e2))
    print("词 %d / 义项 %d / 真题句 %d" % (m["total"], m["senses"], m["ex"]))

    if errors:
        print("\n!! 校验失败 %d 处：" % len(errors))
        for e in errors[:60]:
            print("  -", e)
        return 1

    if check:
        print("校验通过（未写文件）")
        return 0

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("写入", OUT, round(os.path.getsize(OUT) / 1024), "KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
