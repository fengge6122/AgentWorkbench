# -*- coding: utf-8 -*-
"""用 LLM 从懒笔记「选项归因 pairs」抽取单词级同义替换

规则版（build_lazy_syn.py）只拿到 50 对，因为真题替换多是意译：
「coax the machine into producing what they want」↔「persuade」。
词面对不上 synset，只能靠理解。

抽取口径（严格）：
  - 只输出**单词级**（单个英文单词，不含短语、不含数字）
  - 两端必须是真同义/近义，能在考研语境互换
  - 原文片段与选项表述只是「同一意思的两种说法」，不是因果/指代关系
    （反例：「The crash was a major reason」↔「its drastically decreased population」
      这是原文↔答案的因果，不是同义词）
  - 不确定就返回空

产出：_build/out/lazy_synonyms.json
  {word: [{w: 同义词, gap: 原文片段, y: 年份, no: 题号}]}
"""
import json
import os
import re
import glob
import sys
import time
import urllib.request
import hashlib
from concurrent.futures import ThreadPoolExecutor

BASE = "https://api.deepseek.com/chat/completions"
KEY = os.environ.get("DS_KEY", "")
HERE = os.path.dirname(__file__)
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "_build", "out", "lazy_synonyms_llm.json")
CACHE = os.path.join(ROOT, "_build", "out", "lazysyn_cache")

SYS = """你在整理考研英语(二)真题阅读里的**同义替换**（这是命题的核心手法）。
用户给出「原文片段」和「选项表述」，它们是同一个意思的两种写法。
请找出其中**单词级**的同义替换对。

规则：
1. 只输出单个英文单词，两侧都必须是单词。短语、整句、数字一律不要。
2. 两端必须真的可以互换（近义/同义），比如 coax↔persuade、secure↔obtain、
   spread↔reach、transform↔remodel。词形请还原为原形（remodeled→remodel）。
3. 排除这些假对应：
   - 原文与选项是因果、指代、举例、范围关系，不是同义
   - 只是重复出现的同一个词
   - 一个是上位词泛称（thing / people / way），一个是具体词
4. 宁缺勿滥。找不到合格的单词对就返回空数组。

只输出 JSON：{"pairs": [["coax", "persuade"], ["produce", "make"]]}"""


def _opener():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


_op = _opener()


def call(left, right, timeout=60):
    body = json.dumps({
        "model": "deepseek-chat",
        "messages": [{"role": "system", "content": SYS},
                     {"role": "user", "content": f"原文片段：{left}\n选项表述：{right}"}],
        "temperature": 0,
        "max_tokens": 220,
        "response_format": {"type": "json_object"},
    }).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    with _op.open(req, timeout=timeout) as r:
        d = json.loads(r.read())
    j = json.loads(d["choices"][0]["message"]["content"])
    pairs = []
    for p in j.get("pairs") or []:
        if not isinstance(p, list) or len(p) != 2:
            continue
        a, b = str(p[0]).strip().lower(), str(p[1]).strip().lower()
        if not re.fullmatch(r"[a-z][a-z'-]{2,}", a) or not re.fullmatch(r"[a-z][a-z'-]{2,}", b):
            continue
        if a != b:
            pairs.append((a, b))
    return pairs


def cached_call(left, right):
    h = hashlib.md5((left + "||" + right).encode("utf-8")).hexdigest()[:16]
    p = os.path.join(CACHE, h + ".json")
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding="utf-8"))
        except Exception:
            pass
    for attempt in range(3):
        try:
            r = call(left, right)
            os.makedirs(CACHE, exist_ok=True)
            json.dump(r, open(p, "w", encoding="utf-8"), ensure_ascii=False)
            return r
        except Exception as e:
            if attempt == 2:
                print(f"  ! 失败 {left[:24]}… {type(e).__name__}", file=sys.stderr)
                return []
            time.sleep(1.5 * (attempt + 1))
    return []


POS_MAP = [("n.", "n"), ("vt.", "v"), ("vi.", "v"), ("v.", "v"), ("a.", "adj"),
           ("adj.", "adj"), ("ad.", "adv"), ("adv.", "adv"), ("prep.", "prep"),
           ("conj.", "conj"), ("pron.", "pron"), ("num.", "num")]


def load_pos():
    """从 ECDICT translation 前缀取词性集合（pos 字段大多为空）"""
    import csv
    csv.field_size_limit(10 ** 9)
    p = os.path.join(r"C:\Users\陈枫超\AppData\Local\Temp", "ecdict.csv")
    out = {}
    if not os.path.exists(p):
        return out
    for r in csv.DictReader(open(p, encoding="utf-8")):
        w = (r.get("word") or "").strip().lower()
        if not w:
            continue
        tr = r.get("translation") or ""
        s = set()
        for line in tr.split("\n"):
            head = line.strip()[:6].lower()
            for pref, tag in POS_MAP:
                if head.startswith(pref):
                    s.add(tag)
                    break
        if s:
            out[w] = s
    return out


def main():
    if not KEY:
        print("缺 DS_KEY")
        return
    vocab = json.load(open(os.path.join(ROOT, "_build", "out", "kaoyan_e2_vocab.json"),
                           encoding="utf-8"))["words"]
    UNIV = set(vocab)
    POS = load_pos()
    print(f"词性索引 {len(POS)}")

    pairs = []
    for f in sorted(glob.glob(os.path.join(ROOT, "_build", "lazynote", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            for q in sec.get("questions") or []:
                for row in q.get("rows") or []:
                    if row.get("type") != "verdicts":
                        continue
                    for it in row.get("items") or []:
                        for p in it.get("pairs") or []:
                            if isinstance(p, list) and len(p) == 2 and p[0] and p[1]:
                                pairs.append((p[0], p[1], os.path.basename(f)[:4], q.get("no")))

    # 去重（同一 pair 可能被多道题引用）
    seen, uniq = set(), []
    for l, r, y, n in pairs:
        if (l, r) in seen:
            continue
        seen.add((l, r))
        uniq.append((l, r, y, n))
    print(f"pairs {len(pairs)} → 去重 {len(uniq)}")

    results = []

    def work(t):
        l, r, y, n = t
        return t, cached_call(l, r)

    t0 = time.time()
    with ThreadPoolExecutor(max_workers=6) as ex:
        for i, (t, got) in enumerate(ex.map(work, uniq), 1):
            results.append((t, got))
            if i % 40 == 0:
                print(f"  {i}/{len(uniq)}  {time.time()-t0:.0f}s")

    out = {}
    total = 0
    dropped = []
    for (l, r, y, n), got in results:
        for a, b in got:
            for x, yy in ((a, b), (b, a)):
                if x not in UNIV or yy not in UNIV or x == yy:
                    continue
                # 词性必须有一致项：around(prep/adv) ↔ continuous(adj) 这类要剔掉
                px, py = POS.get(x), POS.get(yy)
                if px and py and not (px & py):
                    dropped.append((x, sorted(px), yy, sorted(py)))
                    continue
                out.setdefault(x, {})
                if yy not in out[x]:
                    out[x][yy] = {"gap": (l if x == a else r)[:110], "y": y, "no": n}
                    total += 1

    res = {}
    for w, m in out.items():
        items = [{"w": k, **v} for k, v in m.items()]
        items.sort(key=lambda x: (-int(x["y"] or 0), x["w"]))
        res[w] = items

    json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, sort_keys=True)
    print(f"\n词性不符剔除 {len(dropped)} 条，例：{dropped[:5]}")
    print(f"覆盖词 {len(res)}，词对 {total}，用时 {time.time()-t0:.0f}s")
    for w in ["coax", "persuade", "transform", "remodel", "spread", "secure", "inspire", "apply"]:
        if w in res:
            print(f"  {w}: {[x['w'] for x in res[w]][:8]}")


if __name__ == "__main__":
    main()
