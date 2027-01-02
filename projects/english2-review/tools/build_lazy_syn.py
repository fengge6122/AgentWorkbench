# -*- coding: utf-8 -*-
"""从懒笔记的「选项归因 pairs」里抽取真题同义替换

pairs 是 (原文片段, 选项表述) 的形式，多为短语/整句级。要拿到单词级同义对，
采用「词面差异 + WordNet 义项交叉验证」：

1. 两端 tokenize、去停用词、词形归并，取内容词集合
2. 若某端只有 1 个内容词，另一端有 N 个，尝试把该词与另一端每个词比对
3. 只有两端词在 OEWN 同一个 synset 里（或同义/上下位一层内）才算同义对
   —— 这一步保证准确率，避免把 "The crash was a major reason" ↔
   "its drastically decreased population" 这种「原文↔答案」关系误判成同义词

输出 {word: [{w: 同义词, from: "lazy", gap: 原文片段}]}
"""
import json
import os
import re
import sys
import glob
from collections import defaultdict

DATA = os.path.join(os.path.dirname(__file__), "..", "_build", "lazynote")
OEWN = r"C:\Users\陈枫超\AppData\Local\Temp\oewn"
OUT = os.path.join(os.path.dirname(__file__), "..", "_build", "out", "lazy_synonyms.json")

STOP = set("""a an the and or but if while when where why how what which who whom whose that this these those
i you he she it we they me him her us them my your his its our their mine yours hers ours theirs
is am are was were be been being do does did done have has had having will would shall should can could
may might must ought to of in on at by for with from into onto about above below over under between among
through during before after since until as than so such very more most less least much many few little
some any no not nor only own same too also just even still then there here now
s t re ve ll d m don isn aren wasn weren doesn didn won couldn wouldn shouldn mustn can't cannot
one two three four five six seven eight nine ten first second third
according author passage text paragraph sentence word line study research researchers
""".split())

WORD = re.compile(r"[A-Za-z][A-Za-z'-]+")


def norm(w):
    w = w.lower().strip("'-")
    if len(w) <= 3:
        return w
    for suf, rep in (("ies", "y"), ("ing", ""), ("ied", "y"), ("ed", ""), ("es", ""),
                     ("ly", ""), ("s", ""), ("er", ""), ("est", "")):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            base = w[: -len(suf)] + rep
            # 双写辅音还原：running -> run
            if len(base) > 3 and base[-1] == base[-2] and base[-1] not in "aeiou":
                base = base[:-1]
            return base
    return w


def content_words(text):
    out = []
    for m in WORD.finditer(text or ""):
        w = m.group(0).lower()
        if w in STOP or len(w) < 3:
            continue
        n = norm(w)
        if n in STOP or len(n) < 3:
            continue
        if w not in out:
            out.append(w)
    return out


def load_synsets():
    """返回 word -> set(synset_id)，以及 synset_id -> members"""
    w2s = defaultdict(set)
    s2m = {}
    if not os.path.isdir(OEWN):
        return w2s, s2m
    for f in glob.glob(os.path.join(OEWN, "*.json")):
        base = os.path.basename(f)
        if base.startswith("entries") or base == "frames.json":
            continue
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        for sid, v in d.items():
            mem = v.get("members") or []
            s2m[sid] = mem
            for m in mem:
                w2s[m.lower()].add(sid)
    return w2s, s2m


def main():
    w2s, s2m = load_synsets()
    print(f"WordNet 索引：{len(w2s)} 词 / {len(s2m)} synset")

    # 词表（只用考研词做端点）
    vocab = json.load(open(os.path.join(os.path.dirname(__file__), "..",
                                        "_build", "out", "kaoyan_e2_vocab.json"),
                           encoding="utf-8"))["words"]
    UNIV = set(vocab)
    # 词形 -> 原词（walking -> walk，若 walk 在大纲里）
    form2word = {}
    for w in UNIV:
        form2word.setdefault(norm(w), w)

    def to_vocab(tok):
        """把任意词形映射到考研词表内的原词，映射不到返回 None"""
        cands = [tok, norm(tok)]
        for c in cands:
            if c in UNIV:
                return c
            if c in form2word:
                return form2word[c]
        return None

    files = sorted(glob.glob(os.path.join(DATA, "*.json")))
    pairs = []
    for f in files:
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            for q in sec.get("questions") or []:
                for row in q.get("rows") or []:
                    if row.get("type") != "verdicts":
                        continue
                    for it in row.get("items") or []:
                        for p in it.get("pairs") or []:
                            if isinstance(p, list) and len(p) == 2:
                                pairs.append((p[0], p[1], os.path.basename(f)[:4], q.get("no")))
    print(f"懒笔记 pairs：{len(pairs)}")

    out = defaultdict(dict)      # word -> {syn: {gap, year}}
    stat = {"clean_pair": 0, "verified": 0, "rejected": 0}

    for left, right, year, qno in pairs:
        lw, rw = content_words(left), content_words(right)
        if not lw or not rw:
            continue
        # 候选：两端词面不同的组合，且至少一侧是考研词
        for a in lw:
            for b in rw:
                if a == b or norm(a) == norm(b):
                    continue
                A, B = to_vocab(a), to_vocab(b)
                if not A or not B or A == B:
                    continue
                sa, sb = w2s.get(a, set()) | w2s.get(A, set()), w2s.get(b, set()) | w2s.get(B, set())
                if not (sa & sb):
                    stat["rejected"] += 1
                    continue
                stat["verified"] += 1
                # 记录：A->B 与 B->A 都加，但 gap 保留原文，便于溯源
                for x, y in ((A, B), (B, A)):
                    rec = out[x][y] if y in out[x] else None
                    if rec is None:
                        out[x][y] = {"gap": (left if x == A else right)[:120],
                                     "year": year, "no": qno}
    print(f"校验通过词对 {stat['verified']}，被否 {stat['rejected']}")

    res = {}
    for w, m in out.items():
        items = [{"w": k, "gap": v["gap"], "y": v["year"]} for k, v in m.items()]
        items.sort(key=lambda x: (-len(x["gap"]), x["w"]))
        res[w] = items

    json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, sort_keys=True, indent=0)
    print(f"写出 {OUT}")
    print(f"覆盖词 {len(res)}，总词对 {sum(len(v) for v in res.values())}")

    # 抽检
    for w in ["coax", "transform", "remodel", "persuade", "spread", "secure", "start", "inspire"]:
        if w in res:
            print(f"  {w}: {[x['w'] for x in res[w]][:8]}")


if __name__ == "__main__":
    main()
