# -*- coding: utf-8 -*-
"""L2 扩充：从「题干 + 正确选项 + 原文定位句」抽真题同义替换

为什么不用现有 pairs：那只是人工标出的片段对（整句级），单词级信息稀疏，
严格抽取只出 140 对。定位句 + 正确选项 + 题干三者对照，才看得出命题人改了哪里。

产出 _build/out/syn_pairs.json：
  {pairs: [{a, b, kind, a_zh, b_zh, src, y, no, gap_src, gap_opt, note}]}
  a = 原文用词，b = 题干/选项用词

用法：
  DS_KEY=sk-xxx python tools/extract_syn_v2.py [--workers 6]
"""
import json, os, re, glob, sys, time, hashlib, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
LZ = os.path.join(ROOT, "_build", "lazynote")
OUT = os.path.join(ROOT, "_build", "out", "syn_pairs.json")
CACHE = os.path.join(ROOT, "_build", "out", "syn2_cache")
VOCAB = os.path.join(ROOT, "_build", "out", "kaoyan_e2_vocab.json")
LEGACY = os.path.join(ROOT, "_build", "out", "lazy_synonyms_llm.json")

BASE = "https://api.deepseek.com/chat/completions"
KEY = os.environ.get("DS_KEY", "")

SYS = """你在整理考研英语(二)阅读真题的**同义替换**——这是命题人制造正确选项的核心手法。
用户给出：题型、题干、正确选项、原文定位句（含中文译文）。

请找出「题干 + 正确选项」相对「原文定位句」做的同义改写点。

规则：
1. a = 原文里的用词，b = 题干或正确选项里的用词。两者在句中充当同一成分、意思相同。
2. 优先**单个单词**。确实只有短语能对应时，允许一条短语（≤4 词），kind 填 phrase。
3. 必须是真同义/近义，能互换。词形一律还原原形（tested→test, adapted→adapt）。
4. 排除这些假替换：
   - 同一个词原样复现（没有改写）
   - 上下位关系（thing↔computer、people↔students）
   - 因果、指代、举例、范围扩大
   - 题干里的泛指成分（researchers / passage / author）
5. 每对给中文：a_zh、b_zh（各 ≤8 字，写该词在此句中的意思）。
6. 宁缺勿滥。没有合格替换就返回空数组。

只输出 JSON：
{"pairs":[{"a":"conduct","b":"conduct","kind":"word","a_zh":"进行","b_zh":"进行"}]}
（上面只是格式示例，不要照抄）"""


def opener():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


_OP = opener()


def ask(payload, timeout=70):
    body = json.dumps({
        "model": "deepseek-chat",
        "messages": [{"role": "system", "content": SYS},
                     {"role": "user", "content": payload}],
        "temperature": 0, "max_tokens": 400,
        "response_format": {"type": "json_object"},
    }).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    with _OP.open(req, timeout=timeout) as r:
        d = json.loads(r.read())
    return json.loads(d["choices"][0]["message"]["content"])


WORD_OK = re.compile(r"^[a-z][a-z'-]{1,}$")


def norm_word(s):
    s = str(s or "").strip().lower().strip(".,;:()\"'")
    return s


def cached(y, no, payload):
    h = hashlib.md5(f"{y}-{no}-{payload}".encode("utf-8")).hexdigest()[:16]
    p = os.path.join(CACHE, h + ".json")
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding="utf-8"))
        except Exception:
            pass
    for i in range(3):
        try:
            got = ask(payload)
            os.makedirs(CACHE, exist_ok=True)
            json.dump(got, open(p, "w", encoding="utf-8"), ensure_ascii=False)
            return got
        except Exception as e:
            if i == 2:
                print("  ! fail", y, no, type(e).__name__, file=sys.stderr)
                return {"pairs": []}
            time.sleep(1.2 * (i + 1))
    return {"pairs": []}


def collect(only_years=None):
    """每题一条：题干 + 正确选项 + 定位句"""
    jobs = []
    for f in sorted(glob.glob(os.path.join(LZ, "*.json"))):
        if os.path.basename(f).startswith("_"):
            continue
        y = os.path.basename(f)[:4]
        if only_years and y not in only_years:
            continue
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            for q in sec.get("questions") or []:
                if q.get("kind") != "reading":
                    continue
                loc = next((r for r in (q.get("rows") or []) if r.get("type") == "locate"), None)
                if not loc or not loc.get("en"):
                    continue
                opts = q.get("options") or []
                good = next((o for o in opts if o.get("key") == q.get("answer")), None)
                if not good or not good.get("text"):
                    continue
                # 正确选项的归因片段（人工标注），给模型当提示
                pairs = []
                for r in (q.get("rows") or []):
                    if r.get("type") != "verdicts":
                        continue
                    for it in (r.get("items") or []):
                        if it.get("ok") or it.get("key") == q.get("answer"):
                            for p in (it.get("pairs") or []):
                                if isinstance(p, list) and len(p) == 2:
                                    pairs.append(p)
                jobs.append({
                    "y": y, "no": q.get("no"), "type": (q.get("type") or "").strip("（）() "),
                    "stem": q.get("stem", ""), "stemZh": q.get("stemZh", ""),
                    "opt": good.get("text", ""), "optZh": good.get("zh", ""),
                    "psg": loc.get("en", ""), "psgZh": loc.get("zh", ""),
                    "para": loc.get("p", ""), "hint": pairs,
                })
    return jobs


def payload_of(j):
    hint = ""
    if j["hint"]:
        hint = "\n人工标注的对应片段：" + "；".join(f"「{a}」↔「{b}」" for a, b in j["hint"][:3])
    return (f"题型：{j['type']}\n"
            f"题干：{j['stem']}\n"
            f"正确选项：{j['opt']}\n"
            f"原文定位句：{j['psg']}\n"
            f"原文译文：{j['psgZh']}{hint}")


def main():
    if not KEY:
        print("缺 DS_KEY")
        return
    # 可选：只跑指定年份 / 写另一个文件 / 换来源标记（用于旧真题 2010-2015 单独成板块）
    argv = sys.argv[1:]
    only_years, out_path, tag = None, OUT, "t-item"
    for i, a in enumerate(argv):
        if a == "--years":
            only_years = {y.strip() for y in argv[i + 1].split(",")}
        elif a == "--out":
            out_path = os.path.join(ROOT, argv[i + 1]) if not os.path.isabs(argv[i + 1]) else argv[i + 1]
        elif a == "--src":
            tag = argv[i + 1]
    vocab = json.load(open(VOCAB, encoding="utf-8"))["words"]
    UNIV = set(vocab)
    jobs = collect(only_years)
    print(f"阅读题 {len(jobs)} 道（有定位句+正确选项）" + (f"，年份 {sorted(only_years)}" if only_years else ""))

    def work(j):
        return j, cached(j["y"], j["no"], payload_of(j))

    res, t0 = [], time.time()
    with ThreadPoolExecutor(max_workers=int(os.environ.get("W", "6"))) as ex:
        for i, (j, got) in enumerate(ex.map(work, jobs), 1):
            res.append((j, got))
            if i % 40 == 0:
                print(f"  {i}/{len(jobs)} {time.time()-t0:.0f}s")

    out, stat = [], {"word": 0, "phrase": 0, "drop": 0}
    seen = set()
    for j, got in res:
        for p in (got.get("pairs") or []):
            if not isinstance(p, dict):
                continue
            a, b = norm_word(p.get("a")), norm_word(p.get("b"))
            kind = "phrase" if (p.get("kind") == "phrase" or " " in a or " " in b) else "word"
            if not a or not b or a == b:
                stat["drop"] += 1
                continue
            if kind == "word":
                if not (WORD_OK.match(a) and WORD_OK.match(b)):
                    stat["drop"] += 1
                    continue
                if a not in UNIV or b not in UNIV:        # 只留大纲词
                    stat["drop"] += 1
                    continue
            elif len(a.split()) > 4 or len(b.split()) > 4:
                stat["drop"] += 1
                continue
            key = (a, b)
            if key in seen:
                continue
            seen.add(key)
            stat[kind] += 1
            out.append({
                "a": a, "b": b, "kind": kind,
                "a_zh": (p.get("a_zh") or "").strip()[:10],
                "b_zh": (p.get("b_zh") or "").strip()[:10],
                "src": tag, "y": int(j["y"]), "no": j["no"],
                "gap_src": j["psg"][:160], "gap_opt": j["opt"][:160],
                "psg_zh": j["psgZh"][:160], "opt_zh": j["optZh"][:160],
                "note": f"{j['type']} · {j['y']} 年 第 {j['no']} 题 · {'P'+str(j['para']) if j['para'] else ''}",
            })

    # 并入 L1（上一轮已跑的 140 对），补中文；旧年份单独出文件时不并入
    n1 = 0
    if os.path.exists(LEGACY) and out_path == OUT:
        old = json.load(open(LEGACY, encoding="utf-8"))
        for a, items in old.items():
            for it in items:
                b = it["w"]
                if (a, b) in seen:
                    continue
                seen.add((a, b))
                n1 += 1
                out.append({
                    "a": a, "b": b, "kind": "word",
                    "a_zh": (vocab.get(a) or {}).get("zh_brief", ""),
                    "b_zh": (vocab.get(b) or {}).get("zh_brief", ""),
                    "src": "t-lazy", "y": int(it.get("y") or 0), "no": it.get("no"),
                    "gap_src": it.get("gap", "")[:160], "gap_opt": "",
                    "psg_zh": "", "opt_zh": "",
                    "note": f"{it.get('y','')} 年 第 {it.get('no','')} 题 · 人工标注片段",
                })

    out.sort(key=lambda x: (-int(x["y"] or 0), x["a"]))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    json.dump({"pairs": out, "meta": {"n1": n1, **stat, "src": tag}},
              open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"\n新增 {stat['word']} 词级 + {stat['phrase']} 短语级，并入 L1 {n1} 条")
    print(f"合计 {len(out)} 对，覆盖 "
          f"{len({x['a'] for x in out} | {x['b'] for x in out})} 词，用时 {time.time()-t0:.0f}s")
    print(f"写出 {out_path} {os.path.getsize(out_path)/1024:.0f} KB")


if __name__ == "__main__":
    main()
