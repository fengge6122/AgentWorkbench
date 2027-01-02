# -*- coding: utf-8 -*-
"""把《八哥老师 阅读同义替换》的词对并入 syn_pairs.json（src=t-bage）

- 词级对 k=1（可进速记），短语对 k=0（只做学习视图）
- 英语二排前面、英语一排后面，卡片上标「英语二 / 英语一」
- PDF 提取丢掉了撇号（EPA s / can t），这里补回来
"""
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_build", "out")
MAIN = os.path.join(OUT, "syn_pairs.json")
BAGE = os.path.join(OUT, "syn_bage.json")


def fix_apos(s):
    s = s.replace("’", "'").replace("´", "'").replace("‘", "'")
    s = re.sub(r"(\w) ([ts])(?=\s|$)", r"\1'\2", s)
    s = re.sub(r"(\w) (re|ve|ll|d)(?=\s)", r"\1'\2", s)
    return re.sub(r"\s+", " ", s).strip()


def main():
    d = json.load(open(MAIN, encoding="utf-8"))
    pairs = [p for p in d["pairs"] if p.get("src") != "t-bage"]
    if not any(p.get("src") == "t-bage" for p in d["pairs"]):
        shutil.copy(MAIN, MAIN.replace(".json", ".before-bage.json"))

    bg = json.load(open(BAGE, encoding="utf-8"))["pairs"]
    have = {(p["a"].lower(), p["b"].lower()) for p in pairs}
    added = 0
    for p in bg:
        a, b = fix_apos(p["a"]), fix_apos(p["b"])
        if len(a) > 60 or len(b) > 70:
            continue
        key = (a.lower(), b.lower())
        if key in have:
            continue
        have.add(key)
        pairs.append({
            "a": a, "b": b,
            "a_zh": p.get("a_zh", ""), "b_zh": p.get("b_zh", ""),
            "kind": p["kind"],
            "src": "t-bage",
            "paper": p["paper"], "y": p["y"], "no": p["qno"],
            "text": p.get("text", 0), "dir": p.get("dir", ""), "topic": p.get("topic", ""),
            "gap_src": "", "gap_opt": "", "psg_zh": "", "opt_zh": "",
            "note": "%s %d 年 Text %d Q%s · 八哥替换词" %
                    (p["paper"], p["y"], p.get("text", 0), p["qno"]),
            "k": 1 if p["kind"] == "word" else 0,
        })
        added += 1

    d["pairs"] = pairs
    d["meta"] = dict(d.get("meta") or {})
    d["meta"]["bage"] = added
    json.dump(d, open(MAIN, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    e2 = sum(1 for p in bg if p["paper"] == "英语二")
    print("八哥并入", added, "对（英语二", e2, "英语一", len(bg) - e2, "）| 合计", len(pairs))


if __name__ == "__main__":
    main()
