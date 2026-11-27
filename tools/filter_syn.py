# -*- coding: utf-8 -*-
"""同义对质检：WordNet 关系校验 + LLM 二判，剔除「反义 / 语境偶然对应」

背景：L2 从整句里抽词对，会抽到语境偶然对应（good ↔ harm 在
"do more good than harm" 里位置对应，但语义相反）。这类题在速记里
会成为废题，必须剔掉。

判定顺序（省成本）：
  1. WordNet 同义（同 synset / 直接同义 / 一跳上下位）→ 通过
  2. WordNet 反义 → 直接剔除
  3. 其余交 LLM 二判：给两个词的中文义 + 真题句子，问「不看原句，这两个词
     是否通用近义，能否互换」。只认 yes。
"""
import csv, glob, json, os, re, sys, time, urllib.request, hashlib
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "_build", "out")
OEWN = r"C:\Users\陈枫超\AppData\Local\Temp\oewn"
ECDICT = r"C:\Users\陈枫超\AppData\Local\Temp\ecdict.csv"
CACHE = os.path.join(OUT, "synjudge_cache")
BASE = "https://api.deepseek.com/chat/completions"
KEY = os.environ.get("DS_KEY", "")

SYS = """你在审核一条「考研英语同义替换」是否成立。
用户给你两个英文单词、各自的中文义，以及它们出现的真题句子。

请判断：**脱离这个句子**，这两个词是否算近义、在多数语境下可以互换？

判 yes 的例子：obtain / get、process / procedure、shortage / lack、transform / remodel
判 no 的例子：
- 反义或对立：good / harm、increase / reduce、cause / prevent
- 上位词与具体词：thing / computer、people / students、way / method（太泛）
- 只是同一句里位置对应，实际意思不同：pick / detect（pick 是挑，detect 是察觉）
- 一个词在该句里是比喻/特殊用法，脱句后不通
- 词性完全不同（名词 vs 动词）

只输出 JSON：{"ok": true, "why": "两者都是「获得」"}"""

_op = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def load_wn():
    w2s, s2m, anto = defaultdict(set), {}, defaultdict(set)
    for f in glob.glob(os.path.join(OEWN, "*.json")):
        b = os.path.basename(f)
        if b.startswith("entries") or b == "frames.json":
            continue
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        for sid, v in d.items():
            mem = [m.lower() for m in (v.get("members") or [])]
            s2m[sid] = mem
            for m in mem:
                w2s[m].add(sid)
            for a, targets in (v.get("antonym") or {}).items():
                for t in targets:
                    anto[a.lower()].add(t.lower())
    # synset -> 邻居（上下位/相似）
    nbr = defaultdict(set)
    for f in glob.glob(os.path.join(OEWN, "*.json")):
        b = os.path.basename(f)
        if b.startswith("entries") or b == "frames.json":
            continue
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        for sid, v in d.items():
            for k in ("hypernym", "hyponym", "similar", "also"):
                for t in (v.get(k) or []):
                    nbr[sid].add(t)
    return w2s, s2m, anto, nbr


def load_zh(words):
    csv.field_size_limit(10 ** 9)
    out = {}
    for r in csv.DictReader(open(ECDICT, encoding="utf-8")):
        w = (r.get("word") or "").strip().lower()
        if w in words:
            t = (r.get("translation") or "").replace("\n", " ").strip()
            out.setdefault(w, t[:60])
    return out


def wn_verdict(a, b, w2s, anto, nbr):
    """返回 syn / anto / none"""
    if b in anto.get(a, ()) or a in anto.get(b, ()):
        return "anto"
    sa, sb = w2s.get(a, set()), w2s.get(b, set())
    if sa & sb:
        return "syn"
    for sid in sa:
        if nbr.get(sid, set()) & sb:
            return "syn"
    for sid in sb:
        if nbr.get(sid, set()) & sa:
            return "syn"
    return "none"


def judge(a, b, azh, bzh, ctx):
    h = hashlib.md5(f"{a}|{b}".encode()).hexdigest()[:16]
    p = os.path.join(CACHE, h + ".json")
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding="utf-8"))
        except Exception:
            pass
    user = f"单词 A：{a}（{azh or '无'}）\n单词 B：{b}（{bzh or '无'}）\n真题句子：{ctx[:200]}"
    body = json.dumps({"model": "deepseek-chat",
                       "messages": [{"role": "system", "content": SYS},
                                    {"role": "user", "content": user}],
                       "temperature": 0, "max_tokens": 120,
                       "response_format": {"type": "json_object"}}).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    for i in range(3):
        try:
            with _op.open(req, timeout=45) as r:
                d = json.loads(r.read())
            j = json.loads(d["choices"][0]["message"]["content"])
            os.makedirs(CACHE, exist_ok=True)
            json.dump(j, open(p, "w", encoding="utf-8"), ensure_ascii=False)
            return j
        except Exception:
            if i == 2:
                return {"ok": False, "why": "err"}
            time.sleep(1)
    return {"ok": False, "why": "err"}


def main():
    # 允许指定文件：python filter_syn.py --file _build/out/syn_pairs_old.json
    path = os.path.join(OUT, "syn_pairs.json")
    if "--file" in sys.argv:
        path = sys.argv[sys.argv.index("--file") + 1]
        if not os.path.isabs(path):
            path = os.path.join(ROOT, path)
    d = json.load(open(path, encoding="utf-8"))
    pairs = d["pairs"]
    print("候选", len(pairs))
    w2s, s2m, anto, nbr = load_wn()
    zh = load_zh({p["a"] for p in pairs} | {p["b"] for p in pairs})
    print("WordNet", len(w2s), "词 /", len(s2m), "synset")

    keep, drop, stat = [], [], defaultdict(int)
    need_llm = []
    for p in pairs:
        v = wn_verdict(p["a"], p["b"], w2s, anto, nbr)
        p["wn"] = v
        stat[v] += 1
        if v == "syn":
            keep.append(p)
        elif v == "anto":
            drop.append(p)
        else:
            need_llm.append(p)

    print(f"WordNet 判同义 {stat['syn']}，反义 {stat['anto']}，无关系 {stat['none']}")

    if KEY and need_llm:
        def work(p):
            j = judge(p["a"], p["b"], zh.get(p["a"], p.get("a_zh", "")),
                      zh.get(p["b"], p.get("b_zh", "")),
                      p.get("gap_src") or "")
            return p, j
        t0 = time.time()
        with ThreadPoolExecutor(max_workers=8) as ex:
            for i, (p, j) in enumerate(ex.map(work, need_llm), 1):
                p["llm_ok"] = bool(j.get("ok"))
                p["llm_why"] = j.get("why", "")[:40]
                if i % 60 == 0:
                    print(f"  LLM {i}/{len(need_llm)} {time.time()-t0:.0f}s")
        print(f"LLM 二判通过 {sum(1 for p in need_llm if p.get('llm_ok'))}")

    # 不删数据：打 k=1 标记（通用近义，可脱语境考），其余留作学习视图用
    for p in pairs:
        p["k"] = 1 if (p.get("wn") == "syn" or p.get("llm_ok")) else 0
        p.pop("llm_why", None)

    pairs.sort(key=lambda x: (-x["k"], -int(x.get("y") or 0), x["a"]))
    keep = [p for p in pairs if p["k"]]
    drop = [p for p in pairs if not p["k"]]
    json.dump({"pairs": pairs, "meta": {**d.get("meta", {}), "strict": len(keep), "weak": len(drop)}},
              open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    json.dump(drop, open(os.path.join(OUT, "syn_pairs_weak.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    kw = len({p["a"] for p in keep} | {p["b"] for p in keep})
    print(f"\n通用近义（可速记）{len(keep)} 对，覆盖 {kw} 词；语境对应（仅学习视图）{len(drop)} 对")
    print("速记池样例：", [(p["a"], p["b"]) for p in keep[:10]])
    print("仅学习视图：", [(p["a"], p["b"]) for p in drop[:6]])


if __name__ == "__main__":
    main()
