# -*- coding: utf-8 -*-
"""旧真题（2010-2015）同义替换：片段级抽取

为什么不用整句版：旧年份的定位句经常跨两三个分句，模型容易错位配对
（extend↔stop、firm↔employee）。懒笔记本身对每道题都标了
「原文片段 ↔ 正确选项片段」，把抽取范围锁死在这对片段里，错位会少很多。

输入 _build/lazynote/201[0-5]-english-two.json（verdicts.items[].pairs）
输出 _build/out/syn_pairs_old_frag.json  src=t-old
用法 DS_KEY=sk-xxx python tools/extract_old_syn_llm.py
"""
import glob
import hashlib
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LZ = os.path.join(ROOT, "_build", "lazynote")
OUT = os.path.join(ROOT, "_build", "out")
CACHE = os.path.join(OUT, "synold_cache")
VOCAB = os.path.join(OUT, "kaoyan_e2_vocab.json")
KEY = os.environ.get("DS_KEY", "")
BASE = "https://api.deepseek.com/chat/completions"

SYS = """你在整理考研英语(二)真题阅读的同义替换：命题人把原文的某个说法改写成正确选项里的说法。
用户给一对「原文片段 / 选项片段」，请只在这一对片段内找词级或短语级的同义替换。

规则：
1. a 必须出自原文片段，b 必须出自选项片段，两者指同一意思、充当同一成分。
2. 只提真正的近义改写，能互换才算。反义、上下位（thing→computer）、因果、举例、泛指都不算。
3. 优先单个单词（还原原形）；只有词组才能对应时才给短语（≤4 词）。
4. 片段里没有合格替换就返回空数组，不要硬凑。每题最多 2 对。
5. a_zh / b_zh 各 ≤6 字，写它在这一对片段里的意思。
只输出 JSON：{"pairs":[{"a":"...","b":"...","kind":"word","a_zh":"...","b_zh":"..."}]}"""

_op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
WORD_OK = re.compile(r"^[a-z][a-z'\-]{1,}$")


def ask(lf, rf):
    body = json.dumps({
        "model": "deepseek-chat",
        "messages": [{"role": "system", "content": SYS},
                     {"role": "user", "content": "原文片段：%s\n选项片段：%s" % (lf[:320], rf[:320])}],
        "temperature": 0, "max_tokens": 300,
        "response_format": {"type": "json_object"},
    }).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    with _op.open(req, timeout=60) as r:
        d = json.loads(r.read())
    return json.loads(d["choices"][0]["message"]["content"])


def cached(lf, rf):
    h = hashlib.md5((lf + "|" + rf).encode("utf-8")).hexdigest()[:16]
    p = os.path.join(CACHE, h + ".json")
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding="utf-8"))
        except Exception:
            pass
    for i in range(3):
        try:
            got = ask(lf, rf)
            os.makedirs(CACHE, exist_ok=True)
            json.dump(got, open(p, "w", encoding="utf-8"), ensure_ascii=False)
            return got
        except Exception as e:      # noqa
            if i == 2:
                print("  ! fail", type(e).__name__, file=sys.stderr)
                return {"pairs": []}
            time.sleep(1.2 * (i + 1))
    return {"pairs": []}


def jobs_of(files):
    out = []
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
                for r in rows:
                    if r.get("type") != "verdicts":
                        continue
                    for it in (r.get("items") or []):
                        for p in (it.get("pairs") or []):
                            if isinstance(p, list) and len(p) == 2:
                                out.append({"y": y, "no": q.get("no"), "lf": str(p[0]), "rf": str(p[1]),
                                            "psg_zh": (loc.get("zh") if loc else "")[:160],
                                            "opt_zh": (good.get("zh") if good else "")[:160],
                                            "type": (q.get("type") or "").strip("（）() ")})
    return out


def main():
    if not KEY:
        print("缺 DS_KEY")
        return
    V = json.load(open(VOCAB, encoding="utf-8"))["words"]
    files = sorted(glob.glob(os.path.join(LZ, "201[0-5]-english-two.json")))
    jobs = jobs_of(files)
    print("片段对", len(jobs))

    with ThreadPoolExecutor(max_workers=6) as ex:
        res = list(ex.map(lambda j: (j, cached(j["lf"], j["rf"])), jobs))

    out, seen, drop = [], set(), 0
    for j, got in res:
        for p in (got.get("pairs") or []):
            if not isinstance(p, dict):
                continue
            a = str(p.get("a") or "").strip().lower().strip(".,;:\"'")
            b = str(p.get("b") or "").strip().lower().strip(".,;:\"'")
            kind = "phrase" if (p.get("kind") == "phrase" or " " in a or " " in b) else "word"
            if not a or not b or a == b:
                drop += 1
                continue
            if kind == "word":
                if not (WORD_OK.match(a) and WORD_OK.match(b)) or a not in V or b not in V:
                    drop += 1
                    continue
            elif len(a.split()) > 4 or len(b.split()) > 4:
                drop += 1
                continue
            if (a, b) in seen:
                continue
            seen.add((a, b))
            out.append({
                "a": a, "b": b, "kind": kind,
                "a_zh": (p.get("a_zh") or "").strip()[:8],
                "b_zh": (p.get("b_zh") or "").strip()[:8],
                "src": "t-old", "y": j["y"], "no": j["no"],
                "gap_src": j["lf"][:160], "gap_opt": j["rf"][:160],
                "psg_zh": j["psg_zh"], "opt_zh": j["opt_zh"],
                "note": "%d 年 第 %s 题 · 人工标注片段" % (j["y"], j["no"]),
            })

    out.sort(key=lambda x: (-int(x["y"]), x["a"]))
    p = os.path.join(OUT, "syn_pairs_old_frag.json")
    json.dump({"pairs": out, "meta": {"src": "t-old", "dropped": drop}}, open(p, "w", encoding="utf-8"),
              ensure_ascii=False, indent=0)
    print("词级", sum(1 for x in out if x["kind"] == "word"), "短语", sum(1 for x in out if x["kind"] == "phrase"),
          "丢弃", drop, "→", p)


if __name__ == "__main__":
    main()
