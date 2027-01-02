# -*- coding: utf-8 -*-
"""旧真题同义替换（英语二 2010-2015）：从懒笔记的人工标注片段里对齐出词级对

为什么单独做：懒笔记只有 2016-2026 的 11 套是「近 11 年」，2010-2015 属于旧真题，
用户要求单独成板块。旧年份没有跑过 LLM 抽取，这里不烧钱，改用
「人工标注片段 + WordNet + 中文释义」三重约束对齐，宁可少不要错。

输入  _build/lazynote/201[0-5]-english-two.json
      _build/out/kaoyan_e2_vocab.json（大纲词 5528 + 中文）
      C:\\Users\\...\\Temp\\oewn（Open English WordNet 2025）
输出  _build/out/syn_pairs_old.json  {pairs:[...]}

判定：
  k=1  两端在 WordNet 同一 synset（或直接同义/一跳上下位）→ 脱语境也成立，可进速记
  k=0  仅靠中文义项有交集（≥2 字）→ 只在原句语境成立，只进学习视图
硬约束：两端必须在大纲 5528 内、都有中文释义、长度≥3、不是包含关系的派生词。
"""
import glob
import json
import os
import re
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LZ = os.path.join(ROOT, "_build", "lazynote")
OUT = os.path.join(ROOT, "_build", "out")
OEWN = os.path.join(os.environ.get("TEMP", r"C:\Users\陈枫超\AppData\Local\Temp"), "oewn")

STOP = set("""a an the and or but if while when where which who whom whose that this these those
of in on at to for from by with without as into onto over under about than then so such not no
it its they them their he she his her we our you your i me my one ones also more most much many
some any all both each other another own same very too only just can could may might must should
would will shall do does did done be is are was were been being have has had having there here
what how why because although though while since until after before during between among across
per via than up down out off again further once ever never always often still yet even
""".split())

TOKEN = re.compile(r"^[a-z][a-z'\-]{2,}$")


def load_wn():
    """复用 filter_syn 的口径：同 synset = syn，一跳上下位/相似 = near"""
    sys.path.insert(0, HERE)
    from filter_syn import load_wn as _lw  # noqa
    w2s, s2m, anto, nbr = _lw()
    close = {}
    for sid, nb in nbr.items():
        ws = set(s2m.get(sid, []))
        for t in nb:
            ws.update(s2m.get(t, []))
        close[sid] = ws
    return w2s, s2m, close


def wn_kind(a, b, w2s, close):
    if a == b:
        return None
    sa, sb = w2s.get(a, set()), w2s.get(b, set())
    if not sa or not sb:
        return None
    if sa & sb:
        return "syn"
    for sid in sa:
        if b in close.get(sid, ()):
            return "near"
    return None


def zh_set(x):
    z = x.get("zh_brief") or ""
    return set(c for c in z if c not in "、，；的之了和与或")


def tokens(text, vocab):
    out = []
    for t in re.findall(r"[A-Za-z][A-Za-z'\-]+", str(text or "").lower()):
        t = t.strip("'-")
        if t in STOP or not TOKEN.match(t) or t not in vocab:
            continue
        if t not in out:
            out.append(t)
    return out


def main():
    V = json.load(open(os.path.join(OUT, "kaoyan_e2_vocab.json"), encoding="utf-8"))["words"]
    w2s, s2m, close = load_wn()
    print("WordNet", len(w2s), "词 /", len(s2m), "synset")

    files = sorted(glob.glob(os.path.join(LZ, "201[0-5]-english-two.json")))
    print("旧年份卷", len(files))
    pairs, seen = [], set()
    stat = defaultdict(int)

    for f in files:
        y = int(os.path.basename(f)[:4])
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            if not slug.startswith("section2"):
                continue
            for q in sec.get("questions") or []:
                if q.get("kind") != "reading":
                    continue
                rows = q.get("rows") or []
                loc = next((r for r in rows if r.get("type") == "locate"), None)
                opts = q.get("options") or []
                good = next((o for o in opts if o.get("key") == q.get("answer")), None)
                frags = []
                for r in rows:
                    if r.get("type") != "verdicts":
                        continue
                    for it in (r.get("items") or []):
                        for p in (it.get("pairs") or []):
                            if isinstance(p, list) and len(p) == 2:
                                frags.append((str(p[0]), str(p[1])))
                if not frags and loc and good:
                    frags.append((loc.get("en") or "", good.get("text") or ""))
                got = 0
                for lf, rf in frags:
                    L, R = tokens(lf, V), tokens(rf, V)
                    cand = []
                    for a in L:
                        for b in R:
                            if a == b or (a, b) in seen or (b, a) in seen:
                                continue
                            # 排除派生/包含
                            if a.startswith(b) or b.startswith(a):
                                continue
                            va, vb = V.get(a) or {}, V.get(b) or {}
                            if not va.get("zh_brief") or not vb.get("zh_brief"):
                                continue
                            kd = wn_kind(a, b, w2s, close)
                            if kd:
                                score = 3 if kd == "syn" else 2
                            else:
                                inter = (zh_set(va) & zh_set(vb)) - set("的了和")
                                if len(inter) < 2:
                                    continue
                                score = 1
                            cand.append((score, a, b))
                    cand.sort(key=lambda x: -x[0])
                    for score, a, b in cand[:2]:
                        seen.add((a, b))
                        stat["k1" if score >= 2 else "k0"] += 1
                        got += 1
                        va, vb = V[a], V[b]
                        pairs.append({
                            "a": a, "b": b, "kind": "word",
                            "a_zh": va["zh_brief"], "b_zh": vb["zh_brief"],
                            "src": "t-old", "y": y, "no": q.get("no"),
                            "gap_src": lf[:160], "gap_opt": rf[:160],
                            "psg_zh": (loc.get("zh") if loc else "")[:160],
                            "opt_zh": (good.get("zh") if good else "")[:160],
                            "note": "%d 年 第 %s 题 · 人工标注片段（旧真题）" % (y, q.get("no")),
                            "wn": "syn" if score == 3 else ("near" if score == 2 else "none"),
                            "k": 1 if score >= 2 else 0,
                        })
                stat["q_with_pairs"] += 1 if got else 0

    pairs.sort(key=lambda x: (-int(x["y"]), x["a"]))
    json.dump({"pairs": pairs, "meta": dict(stat)}, open(os.path.join(OUT, "syn_pairs_old.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=0)
    print("旧真题对", len(pairs), "其中可速记", sum(1 for p in pairs if p["k"]), "|", dict(stat))
    print("样例：", [(p["a"], p["b"], p["k"]) for p in pairs[:12]])
    print("覆盖年份：", sorted({p["y"] for p in pairs}))


if __name__ == "__main__":
    main()
