# -*- coding: utf-8 -*-
"""build_freq.py —— 统计考研英语（二）真题语料词频，产出考频数据

用法：
    python tools/build_freq.py [--lazynote _build/lazynote] [--out _build/out/kaoyan_freq.json]

口径说明：
    read = 四篇传统阅读（Text 1-4）正文
    all  = 完形 + 阅读 + 新题型 + 翻译 全部英文正文
    papers = 出现过该词的套数（去重）

屈折归并：用 ECDICT 的 exchange 字段把 applied/applying/applies 归到 apply，
避免同一个词被拆成几份，导致频次被稀释。

输出结构：
    {
      "meta": {...},
      "words": { "apply": {"read": 3, "all": 5, "read_papers": 2, "all_papers": 3} }
    }
"""
import argparse, csv, json, os, re, glob
from collections import defaultdict

csv.field_size_limit(10 ** 9)

TOKEN = re.compile(r"[A-Za-z][A-Za-z'-]*")

# 功能词不参与"高频徽章"（没人需要背 the / of）
STOP = set("""a an the this that these those i you he she it we they me him her us them my your his its
our their mine yours hers ours theirs myself yourself himself herself itself ourselves themselves
be am is are was were been being have has had having do does did doing done
will would shall should can could may might must ought
and or but nor so yet for if because although though while whereas unless until since
of in on at to from by with about into onto over under above below between among through during
before after against along across behind beyond within without upon
up down out off away back again further then once here there when where why how
all any both each every few many much more most other some such no not none neither either
only own same very too also just even ever never always often sometimes usually still already
than as like per via
who whom whose what which whether
the a
""".split())

READ_SLUGS = {"section2-part-a-1", "section2-part-a-2", "section2-part-a-3", "section2-part-a-4"}


def load_lemma_map(ecdict_path, universe):
    """inflected form -> base。只保留能落到考研词表上的映射。"""
    m = {}
    with open(ecdict_path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            w = (r.get("word") or "").strip().lower()
            if not w or w not in universe:
                continue
            ex = (r.get("exchange") or "").strip()
            if not ex:
                continue
            for seg in ex.split("/"):
                if ":" not in seg:
                    continue
                kind, val = seg.split(":", 1)
                if kind not in ("p", "d", "i", "3", "s", "r", "t"):
                    continue
                for v in val.split(","):
                    v = v.strip().lower()
                    if v and v != w and v.isalpha():
                        m.setdefault(v, w)
    return m


def normalize(tok, lemma_map, universe):
    t = tok.lower().strip("'-")
    if not t:
        return None
    if t in universe:
        return t
    base = lemma_map.get(t)
    if base:
        return base
    # 轻量规则兜底（ECDICT 未收录的少数派生）
    for suf, rep in (("ies", "y"), ("es", ""), ("s", ""), ("ed", ""), ("ing", ""), ("ly", "")):
        if t.endswith(suf) and len(t) > len(suf) + 2:
            c = t[: -len(suf)] + rep
            if c in universe:
                return c
            if (c + "e") in universe:
                return c + "e"
            if len(c) > 2 and c[-1] == c[-2] and (c[:-1] in universe):
                return c[:-1]
    return None


def collect_text(lazynote_dir):
    """返回 [(year, slug, text)]"""
    docs = []
    for f in sorted(glob.glob(os.path.join(lazynote_dir, "*.json"))):
        b = os.path.basename(f)
        if not re.match(r"^\d{4}-", b):
            continue
        year = b[:4]
        d = json.load(open(f, encoding="utf-8"))
        for slug, sec in (d.get("sections") or {}).items():
            parts = [p.get("en", "") for p in (sec.get("paras") or []) if p.get("en")]
            if parts:
                docs.append((year, slug, "\n".join(parts)))
    return docs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lazynote", default=os.path.join(os.path.dirname(__file__), "..", "_build", "lazynote"))
    ap.add_argument("--netem", default=r"C:\Users\陈枫超\AppData\Local\Temp\netem.json")
    ap.add_argument("--ecdict", default=r"C:\Users\陈枫超\AppData\Local\Temp\ecdict.csv")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "_build", "out", "kaoyan_freq.json"))
    a = ap.parse_args()

    raw = json.load(open(a.netem, encoding="utf-8"))
    rows = raw[list(raw)[0]]
    universe = set(str(r["单词"]).strip().lower() for r in rows if str(r["单词"]).strip())
    netem_cnt = {str(r["单词"]).strip().lower(): int(r.get("真题次数") or 0) for r in rows}
    netem_rank = {str(r["单词"]).strip().lower(): int(r.get("词频") or 0) for r in rows}
    print(f"考研大纲词 {len(universe)}")

    lemma_map = load_lemma_map(a.ecdict, universe)
    print(f"屈折映射 {len(lemma_map)} 条")

    docs = collect_text(a.lazynote)
    years = sorted({y for y, _, _ in docs})
    print(f"语料 {len(docs)} 段 | 年份 {years[0]}-{years[-1]}（{len(years)} 套）")

    read_all, all_all = defaultdict(int), defaultdict(int)
    read_papers, all_papers = defaultdict(set), defaultdict(set)
    total_read_tokens = total_all_tokens = 0

    for year, slug, text in docs:
        is_read = slug in READ_SLUGS
        seen = set()
        for tok in TOKEN.findall(text):
            base = normalize(tok, lemma_map, universe)
            if not base:
                continue
            all_all[base] += 1
            all_papers[base].add(year)
            total_all_tokens += 1
            if is_read:
                read_all[base] += 1
                read_papers[base].add(year)
                total_read_tokens += 1
            seen.add(base)

    words = {}
    for w in universe:
        r = read_all.get(w, 0)
        al = all_all.get(w, 0)
        if not (r or al):
            continue
        words[w] = {
            "read": r,
            "all": al,
            "read_papers": len(read_papers.get(w, ())),
            "all_papers": len(all_papers.get(w, ())),
            "netem_ci": netem_cnt.get(w, 0),
            "netem_rank": netem_rank.get(w, 0),
        }

    # 高频判定：阅读语料 >=3 次，或全卷 >=4 次，或覆盖 >=3 套；功能词不算
    hi = [w for w, v in words.items()
          if w not in STOP and (v["read"] >= 3 or v["all"] >= 4 or v["all_papers"] >= 3)]
    hi.sort(key=lambda w: (-words[w]["read"], -words[w]["all"]))
    print(f"有频次词 {len(words)} | 高频(带考频) {len(hi)} ({len(hi) / len(words) * 100:.1f}%)")
    print(f"阅读 token {total_read_tokens} | 全卷 token {total_all_tokens}")
    print("高频 Top20:", ", ".join(f"{w}:{words[w]['read']}/{words[w]['all']}" for w in hi[:20]))

    out = {
        "meta": {
            "corpus": "考研英语(二)真题 11 套",
            "years": years,
            "rule": "阅读>=3 或 全卷>=4 或 覆盖>=3 套 记为高频",
            "read_tokens": total_read_tokens,
            "all_tokens": total_all_tokens,
            "high_freq_count": len(hi),
            "note": "read=四篇传统阅读正文；all=完形+阅读+新题型+翻译；netem_ci=NETEM 混合语料真题次数（副标）",
        },
        "high_freq": hi,
        "words": words,
    }
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"写出 {a.out}  {os.path.getsize(a.out) / 1048576:.2f} MB")


if __name__ == "__main__":
    main()
