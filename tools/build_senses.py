# -*- coding: utf-8 -*-
"""senses_seed.py + exam_sentences.json → app/data/senses.json

用法：
  python tools/build_senses.py            # 构建（写 app/data/senses.json）
  python tools/build_senses.py --check    # 只校验，不写文件
  python tools/build_senses.py --stat     # 打印每词的义项数 / 真题句数

设计要点：
1. 真题句「有就挂，没有就不挂」——实测英语二里 lift / address / weather / subject 一句都没有，
   所以每个义项必须自带 1 条 eg 兜底，不能依赖真题密度。
2. 只挂英语二的句子：build.py 会把 examSentences 过滤成只留英语二，
   这里若挂了英语一，前端会查不到，出现「有出处却没句子」的空卡。
3. 义项 id 用 <word>-<n>，前端卡 key 用 s:<word>:<id>，换数据不会串进度。
"""
import json
import os
import sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "data", "senses.json")
ES = os.path.join(ROOT, "_build", "out", "exam_sentences.json")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from senses_seed import SEED  # noqa: E402


def load_es():
    if not os.path.exists(ES):
        return {}
    with open(ES, encoding="utf-8") as f:
        return json.load(f)


def norm(s):
    return "".join(str(s or "").split())


def match_sense(word, sense, es):
    """按 label 别名匹配真题句：句子的 s 字段等于或包含任一别名。"""
    labels = [norm(x) for x in sense.get("label", [])]
    hits = []
    for s in es.get(word, []):
        if s.get("p") != "英语二":
            continue
        tag = norm(s.get("s"))
        if not tag:
            continue
        if any(tag == lb or lb in tag or tag in lb for lb in labels):
            hits.append(s)
    hits.sort(key=lambda x: -int(x.get("y") or 0))
    out = []
    for s in hits[:2]:
        out.append({
            "y": s.get("y", ""), "p": s.get("p", ""), "m": s.get("m", ""),
            "en": s.get("en", ""), "zh": s.get("zh", ""), "s": s.get("s", ""),
        })
    return out


def build():
    es = load_es()
    words, errors, n_senses, n_ex, n_words_with_ex = [], [], 0, 0, 0

    for w, item in SEED.items():
        senses = item.get("senses") or []
        if not senses:
            errors.append("%s: 没有义项" % w)
            continue
        seen_land, seen_label = set(), set()
        out_senses = []
        got_ex = 0
        for i, s in enumerate(senses, 1):
            land = (s.get("land") or "").strip()
            path = (s.get("path") or "").strip()
            trig = [x.strip() for x in (s.get("trig") or []) if x.strip()]
            eg = [x for x in (s.get("eg") or []) if x and len(x) == 2 and x[0].strip()]
            labels = [x.strip() for x in (s.get("label") or []) if x.strip()]

            if not land:
                errors.append("%s#%d: land 为空" % (w, i))
            if not path:
                errors.append("%s#%d: path 为空" % (w, i))
            if not trig:
                errors.append("%s#%d: trig 为空（没有搭配触发条件就无法出题）" % (w, i))
            if not eg:
                errors.append("%s#%d: eg 为空（真题句没有时就没有语境）" % (w, i))
            if not labels:
                errors.append("%s#%d: label 为空" % (w, i))
            if land in seen_land:
                errors.append("%s: 落词重复 %s" % (w, land))
            seen_land.add(land)
            for lb in labels:
                if lb in seen_label:
                    errors.append("%s: 标签跨义项重复 %s" % (w, lb))
                seen_label.add(lb)

            ex = match_sense(w, s, es)
            got_ex += len(ex)
            n_senses += 1
            out_senses.append({
                "id": "%s-%d" % (w, i),
                "label": labels,
                "land": land,
                "path": path,
                "trig": trig,
                "ex": ex,
                "eg": [[a.strip(), b.strip()] for a, b in eg],
                "note": (s.get("note") or "").strip(),
                "sn": s.get("sn", ""),          # 可选：义项速记
            })
        n_ex += got_ex
        if got_ex:
            n_words_with_ex += 1

        words.append({
            "w": w,
            "pos": item.get("pos", ""),
            "kind": item.get("kind", ""),
            "root": (item.get("root") or "").strip(),
            "senses": out_senses,
        })

    data = {
        "meta": {
            "ver": 1,
            "built": date.today().isoformat(),
            "total": len(words),
            "senses": n_senses,
            "ex": n_ex,
            "wordsWithEx": n_words_with_ex,
            "src": "tools/senses_seed.py + exam_sentences.json（英语二）",
            "note": "真题句有就挂、没有就只用 eg；每个义项必须自带例证。",
        },
        "words": words,
    }
    return data, errors, (n_senses, n_ex, n_words_with_ex)


def main():
    check = "--check" in sys.argv
    stat = "--stat" in sys.argv
    data, errors, (n_senses, n_ex, n_wex) = build()

    if stat:
        for x in data["words"]:
            ex = sum(len(s["ex"]) for s in x["senses"])
            print("%-12s %d 义 %d 真题句" % (x["w"], len(x["senses"]), ex))
    print("词 %d / 义项 %d / 真题句 %d（%d 词有句）" % (len(data["words"]), n_senses, n_ex, n_wex))

    if errors:
        print("\n!! 校验失败 %d 处：" % len(errors))
        for e in errors[:40]:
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
