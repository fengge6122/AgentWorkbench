# -*- coding: utf-8 -*-
"""build_relations.py —— 为考研词表生成四类关联关系（同根 / 派生 / 形近 / 同义）

用法：
    python tools/build_relations.py --data-dir "C:/tmp/dictdata" \
        [--out "_build/out/word_relations.json"]

需要放在 --data-dir 下的文件：
    netem.json          exam-data/NETEMVocabulary 的 netem_full_list.json
    ecdict.csv          skywind3000/ECDICT 的 ecdict.csv（约 63 MB）
    engra_roots.json    engra 词根家族树（见 tools/README-dict.md 的生成方法）
    engra_words.json    engra 词条级信息（含 mnemonic / meaning / phonetic）
    oewn/               Open English WordNet 2025 JSON 解压目录（en-word.net）

设计原则：
    1. 关系成员必须是考研大纲词（NETEM 5528），非考研词一律不出现
    2. 同根词族成员只来自 engra 的确定性边，不让 LLM 判定
    3. 派生词来自 WordNet 的 derivation 字段（真派生），屈折另标 inflection
    4. 形近词纯计算（SymSpell 删除邻域 + Levenshtein<=2），不依赖外部数据
    5. 同义词按义项分组，同词性 + 必须是考研词
    6. 考频只挂高频词（英语二真题语料 >=3 次 / >=3 套），低频不挂
"""
import argparse, csv, glob, json, os, statistics, sys
from collections import defaultdict

csv.field_size_limit(10 ** 9)

STOP = set("""be a to of and in have that for on they you with as their by he from at do we this i
people what about than his which it not but or an are was were is been has had will would can could
may might must should shall there here these those them us our your my me him her its who whom whose
when where why how all any both each few more most other some such no nor only own same so too very
just now then once if because while during before after above below up down out off over under again
further""".split())


def load_netem(path):
    raw = json.load(open(path, encoding="utf-8"))
    rows = raw[list(raw)[0]]
    words = list(dict.fromkeys(str(r["单词"]).strip().lower() for r in rows if str(r["单词"]).strip()))
    return words


def load_ecdict(path, wset):
    """返回：命中行 / 全部词集合 / 考研标签词集合 / 词频 / 屈折形式表"""
    ec, allwords, ky, frq, infl = {}, set(), set(), {}, defaultdict(set)
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            w = (r.get("word") or "").strip().lower()
            if not w:
                continue
            allwords.add(w)
            if "ky" in (r.get("tag") or "").split():
                ky.add(w)
            try:
                f1 = int(r.get("frq") or 0)
                f2 = int(r.get("bnc") or 0)
            except ValueError:
                f1 = f2 = 0
            ranks = [x for x in (f1, f2) if x > 0]
            if ranks:
                frq[w] = min(ranks)
            if w in wset:
                ec[w] = r
                ex = (r.get("exchange") or "").strip()
                for seg in ex.split("/"):
                    if ":" not in seg:
                        continue
                    kind, val = seg.split(":", 1)
                    if kind in ("p", "d", "i", "3", "s", "r", "t"):
                        for v in val.split(","):
                            v = v.strip().lower()
                            if v and v != w:
                                infl[w].add(v)
    return ec, allwords, ky, frq, infl


def load_engra(roots_path, words_path):
    roots = json.load(open(roots_path, encoding="utf-8"))
    words = json.load(open(words_path, encoding="utf-8"))
    fam_members, fam_edges = {}, defaultdict(set)
    for famid, v in roots.items():
        mem = list(dict.fromkeys(v["members"]))
        fam_members[famid] = mem
        for a, b in v["edges"]:
            if a != b:
                fam_edges[a].add(b)
    fam_of = defaultdict(list)
    for famid, mem in fam_members.items():
        for m in mem:
            fam_of[m].append(famid)
    return roots, words, fam_of, fam_members, fam_edges


def load_wordnet(oewn_dir):
    syn_members, entries, deriv, pos_of = {}, {}, defaultdict(set), {}
    for f in glob.glob(os.path.join(oewn_dir, "*.json")):
        b = os.path.basename(f)
        if b.startswith("entries") or b == "frames.json":
            continue
        for sid, v in json.load(open(f, encoding="utf-8")).items():
            syn_members[sid] = v.get("members", [])
    for f in glob.glob(os.path.join(oewn_dir, "entries-*.json")):
        for w, posmap in json.load(open(f, encoding="utf-8")).items():
            wl = w.lower()
            sids = []
            for pos, v in posmap.items():
                pos_of.setdefault(wl, pos)
                for s in v.get("sense", []):
                    if s.get("synset"):
                        sids.append(s["synset"])
                    for d in s.get("derivation", []) or []:
                        src = d.split("%")[0].lower()
                        if src and src != wl:
                            deriv[wl].add(src)
                            deriv[src].add(wl)
            if sids:
                entries[wl] = sids
    return syn_members, entries, deriv, pos_of


def del1(w):
    return {w[:i] + w[i + 1:] for i in range(len(w))}


def del2(w):
    d1 = del1(w)
    out = {w} | d1
    for x in d1:
        out |= del1(x)
    return out


def lev(a, b, cap=3):
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
        if min(prev) > cap:
            return cap + 1
    return prev[-1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=os.path.join(os.path.dirname(__file__), "..", "_build", "dict"))
    ap.add_argument("--freq", default=os.path.join(os.path.dirname(__file__), "..", "_build", "out", "kaoyan_freq.json"))
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "_build", "out", "word_relations.json"))
    a = ap.parse_args()
    D = a.data_dir

    words = load_netem(os.path.join(D, "netem.json"))
    WSET = set(words)
    ec, ALLWORDS, KY, FRQ, INFL = load_ecdict(os.path.join(D, "ecdict.csv"), WSET)

    # 硬约束：同根 / 派生 / 同义 / 形近 的成员必须落在考研大纲词表内。
    # 不再用"词频够低就放行"的软过滤——那会把 lotion / coating 这类非考研词带进来。
    UNIV = WSET
    print(f"词表 {len(words)} | ECDICT-ky {len(KY)}（已剔除） | 关系成员宇宙 {len(UNIV)}")

    # 英语(二)真题考频：只给高频词挂，低频不挂
    FREQ, HI = {}, set()
    if a.freq and os.path.exists(a.freq):
        fj = json.load(open(a.freq, encoding="utf-8"))
        FREQ = fj.get("words", {})
        HI = set(fj.get("high_freq", []))
        print(f"考频数据 {len(FREQ)} 词 | 高频 {len(HI)} 词")

    roots, ewords, fam_of, fam_members, fam_edges = load_engra(
        os.path.join(D, "engra_roots.json"), os.path.join(D, "engra_words.json"))
    syn_members, entries, deriv, pos_of = load_wordnet(os.path.join(D, "oewn"))
    print(f"engra 家族 {len(roots)} | WordNet entries {len(entries)} | synsets {len(syn_members)}")

    # 形近索引
    DELS = {w: del2(w) for w in words}
    index = defaultdict(set)
    for w, ks in DELS.items():
        for k in ks:
            index[k].add(w)

    def synonyms(word):
        pos = pos_of.get(word, "")
        cand = []
        for sid in entries.get(word, []):
            for m in syn_members.get(sid, []):
                m2 = m.lower()
                if m2 == word or " " in m2 or "_" in m2 or len(m2) < 3:
                    continue
                if m2 not in UNIV:  # 只保留考研词，非考研同义词一律丢弃
                    continue
                if pos and pos_of.get(m2) and pos_of[m2] != pos:
                    continue
                cand.append(m2)
        cand = list(dict.fromkeys(cand))
        cand.sort(key=lambda x: (0 if x in UNIV else 1, len(x)))
        return cand

    def alike(word, limit=8):
        cand = set()
        for k in DELS[word]:
            cand |= index.get(k, set())
        sc = []
        for c in cand:
            if c == word:
                continue
            d = lev(word, c)
            if d <= 2 and abs(len(c) - len(word)) <= 2 and (c[0] == word[0] or c[-2:] == word[-2:]):
                sc.append((d, -len(set(c) & set(word)), c))
        sc.sort()
        return [c for _, _, c in sc[:limit]]

    out, st = {}, defaultdict(int)
    for w in words:
        fams = fam_of.get(w, [])
        peers, root, root_meaning, kids = [], "", "", []
        if fams:
            famid = fams[0]
            mem = fam_members[famid]
            peers = [m for m in mem if m != w and m in UNIV]
            root = roots[famid]["root"]
            root_meaning = roots[famid].get("meaning", "")
            # engra 父子边也必须落在考研词表内，否则 macroeconomy 这类会漏进来
            kids = [c for c in fam_edges.get(w, ()) if c != w and c in UNIV]
            # root 等于单词本身时不是真词根（engra 把它当家族入口），清掉免得误导
            if root.lower() == w:
                root, root_meaning = "", ""
        ew = ewords.get(w, {})
        # 派生词排除屈折（applied / applying / applies 不是新词）
        dv = [d for d in deriv.get(w, ()) if d in UNIV and d not in INFL[w] and w not in INFL.get(d, ())]
        kids = [k for k in kids if k not in INFL[w]]
        dv.sort(key=lambda x: (0 if x in UNIV else 1, len(x)))
        syn = synonyms(w)
        al = alike(w)

        # 考频只挂高频词；低频词 freq 为 None，前端不渲染徽章
        fq = None
        if w in HI and w in FREQ:
            v = FREQ[w]
            fq = {
                "e2_read": v["read"],
                "e2_all": v["all"],
                "e2_papers": v["all_papers"],
                "netem_ci": v.get("netem_ci", 0),
            }

        out[w] = {
            "word": w,
            "tier": "e2" if w in FREQ else "outline",
            "root": root,
            "root_meaning": root_meaning or ew.get("root_meaning", ""),
            "mnemonic": ew.get("mnemonic", ""),
            "family": peers[:12], "family_n": len(peers),
            "deriv": list(dict.fromkeys(kids + dv))[:12], "deriv_n": len(set(kids) | set(dv)),
            "syn": syn[:8], "syn_n": len(syn),
            "alike": al, "alike_n": len(al),
            "freq": fq,
        }
        if root:
            st["有词根"] += 1
        if peers:
            st["有同根考研词"] += 1
        if dv or kids:
            st["有派生词"] += 1
        if syn:
            st["有同义词"] += 1
        if al:
            st["有形近词"] += 1
        if peers and (dv or kids) and syn and al:
            st["四类齐全"] += 1

    n = len(words)
    print(f"\n=== 覆盖率（分母 {n}）===")
    for k, v in sorted(st.items(), key=lambda x: -x[1]):
        print(f"{k:12s}{v:5d}  {v / n * 100:5.1f}%")
    for f in ["family_n", "deriv_n", "syn_n", "alike_n"]:
        vals = [r[f] for r in out.values()]
        print(f"  {f:10s} 均值 {statistics.mean(vals):.2f} 中位 {statistics.median(vals)} 为0 {sum(1 for v in vals if v == 0)}")

    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"\n写出 {a.out}  {os.path.getsize(a.out) / 1048576:.2f} MB")


if __name__ == "__main__":
    main()
