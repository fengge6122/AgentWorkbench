# -*- coding: utf-8 -*-
"""解析《八哥老师 阅读同义替换》讲义 → 结构化词对

来源：D:\\BaiduNetdiskDownload\\八哥老师 阅读同义替换.pdf（2011-2025 英语一/英语二阅读）
PDF 里「英文对」和「中文对」是两栏，文字提取后会粘成一行，还常与页眉粘在一起：
    get → obtain 获得 → 获得 英语二 2024 年 Text 4 Q38 定位句 → 正确选项
    我希望你学好英语……smile） 第 2 个 上升 / 增加 / 扩大 / 扩张
    crash → its drastically decreased population      ← 也可能是 ### 标题行
    数量骤减 → 它急剧减少的种群数量 英语二 2016 年 Text 2 Q26
所以：先洗页眉，按「→」切段，再把每段里的拉丁/中文分开，按出现顺序配对。

产出 _build/out/syn_bage.json
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MD = os.path.join(ROOT, "_build", "bage", "content.md")
OUT = os.path.join(ROOT, "_build", "out", "syn_bage.json")

CJK = re.compile(r"[\u4e00-\u9fa5]")
LAT = re.compile(r"[A-Za-z]")
META = re.compile(r"(英语[一二])?\s*(\d{4})\s*年\s*Text\s*(\d+)\s*Q\s*(\d+)")
TOPIC = re.compile(r"第\s*(\d+)\s*个\s*([\u4e00-\u9fa5/／、（） ]{2,30})")
HEADER = re.compile(r"我希望你学好英语.*?smile）?")
DIRW = ("定位句", "题干", "正确选项", "选项", "原文")


def norm(s):
    s = HEADER.sub("", s.replace("\u3000", " ").replace("**", ""))
    return re.sub(r"\s+", " ", s).strip().lstrip("#").strip()


def bits(tok):
    """'obtain 获得' → ('obtain', '获得')"""
    tok = norm(tok)
    if not tok or tok in DIRW:
        return "", ""
    en = " ".join(m.group(0).strip() for m in
                  re.finditer(r"[A-Za-z][A-Za-z'’\- ]*?[A-Za-z](?![A-Za-z])|[A-Za-z]", tok))
    zh = "".join(m.group(0) for m in re.finditer(r"[\u4e00-\u9fa5；，、。：（）]+", tok))
    return en.strip(" ，、；"), zh.strip(" ，、；")


def main():
    raw = open(MD, encoding="utf-8").read().splitlines()
    s0 = next(i for i, l in enumerate(raw) if l.strip().startswith("## 第三部分"))
    s1 = next((i for i, l in enumerate(raw) if l.strip().startswith("## 附录")), len(raw))
    lines = [norm(l) for l in raw[s0:s1]]
    lines = [l for l in lines if l and not l.startswith("<!--")]

    topic, pending, out = "", [], []
    for ln in lines:
        mt = TOPIC.search(ln)
        if mt and "→" not in ln:
            topic = re.sub(r"\s+", " ", mt.group(2)).strip(" /／、")
            continue
        if "→" not in ln:
            if LAT.search(ln) and not CJK.search(ln) and len(ln) < 90:
                pending = (pending + [ln])[-3:]      # 可能是下一条的英文对
            continue

        mm = META.search(ln)
        if not mm:
            # 「定位句 → 正确选项」这种没有出处；若含英文则是下一对的英文对
            if LAT.search(ln) and norm(ln) not in DIRW:
                pending = (pending + [ln])[-3:]
            continue
        body = ln[:mm.start()].strip()
        ens, zhs, dirs = [], [], []
        for t in body.split("→"):
            e, z = bits(t)
            if e:
                ens.append(e)
            if z:
                zhs.append(z)
            if norm(t) in DIRW:
                dirs.append(norm(t))

        if len(ens) < 2:
            for cand in reversed(pending):
                pe = [bits(x)[0] for x in cand.split("→")]
                pe = [x for x in pe if x]
                if len(pe) >= 2:
                    ens = pe[-2:] + ens
                    break
        if len(ens) < 2:
            continue

        a, b = ens[0], ens[1]
        if not a or not b or a.lower() == b.lower():
            continue
        out.append({
            "a": a, "b": b,
            "a_zh": (zhs[0] if zhs else "")[:14],
            "b_zh": (zhs[1] if len(zhs) > 1 else "")[:14],
            "kind": "phrase" if (" " in a or " " in b) else "word",
            "paper": mm.group(1) or "英语二",
            "y": int(mm.group(2)), "text": int(mm.group(3)), "qno": int(mm.group(4)),
            "dir": " → ".join(dirs), "topic": topic, "src": "t-bage",
        })
        pending = []

    seen, uniq = {}, []
    for p in out:
        k = (p["a"].lower(), p["b"].lower())
        if k in seen:
            if p["paper"] == "英语二" and seen[k]["paper"] != "英语二":
                uniq[uniq.index(seen[k])] = p
                seen[k] = p
            continue
        seen[k] = p
        uniq.append(p)

    uniq.sort(key=lambda x: (0 if x["paper"] == "英语二" else 1, -x["y"], x["topic"], x["a"]))
    json.dump({"pairs": uniq, "meta": {"n": len(uniq)}}, open(OUT, "w", encoding="utf-8"),
              ensure_ascii=False, indent=0)
    e2 = sum(1 for p in uniq if p["paper"] == "英语二")
    print("词对", len(uniq), "| 英语二", e2, "英语一", len(uniq) - e2,
          "| 词", sum(1 for p in uniq if p["kind"] == "word"),
          "短语", sum(1 for p in uniq if p["kind"] == "phrase"),
          "| 专题", len({p["topic"] for p in uniq}))
    for p in uniq[:10]:
        print("  %-4s %d T%d Q%-3d %-26s → %-30s | %s / %s" %
              (p["paper"], p["y"], p["text"], p["qno"], p["a"][:26], p["b"][:30], p["a_zh"][:10], p["b_zh"][:10]))


if __name__ == "__main__":
    main()
