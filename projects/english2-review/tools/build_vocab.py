# -*- coding: utf-8 -*-
"""build_vocab.py —— 合并出「考研英语(二)词表」：中文释义 + 考频 + 词族关系 + 英语二例句

用法：
    python tools/build_vocab.py

输入：
    netem.json              词表底座（考研大纲 5528）
    ecdict.csv              中文释义 + 音标 + 屈折
    _build/out/kaoyan_freq.json     英语二真题考频
    _build/out/word_relations.json  同根/派生/形近/同义（成员均已限定为考研词）
    _build/out/exam_sentences.json  真题例句（只取 p == "英语二"）
    _build/out/sense_map.json       英语二语境义项（用于把考过的义项排到最前）

输出：
    _build/out/kaoyan_e2_vocab.json

分层：
    tier = "e2"       在英语二 11 套真题里出现过（有真实考频）
    tier = "outline"  大纲内但 11 套未出现（作为扩展词，不显示考频）
"""
import argparse, csv, json, os, re

csv.field_size_limit(10 ** 9)

# ECDICT 释义里的词性标记
POS_RE = re.compile(r"^(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|art|num|int|aux)\.")


def clean_glosses(translation):
    """把 ECDICT 的 translation 拆成 [{p, m}] —— 去掉专业领域义、生僻义，只留常用"""
    groups = []
    for line in (translation or "").replace("\\n", "\n").split("\n"):
        line = line.strip()
        if not line:
            continue
        if line.startswith("["):       # [计] [医] [化] 这类专业领域义，考研不考
            continue
        pos, body = "", line
        m = POS_RE.match(line)
        if m:
            pos = m.group(1) + "."
            body = line[m.end():].strip()
        # 有些条目正文里还嵌着 [xx]
        body = re.sub(r"\[[^\]]*\]", "", body)
        items = []
        for x in re.split(r"[,，;；]", body):
            x = x.strip().strip(".")
            if not x or len(x) > 18:
                continue
            if x in items:
                continue
            items.append(x)
        if not items:
            continue
        groups.append({"p": pos, "g": items})

    # 合并同词性、限长
    merged = []
    for g in groups:
        for m2 in merged:
            if m2["p"] == g["p"]:
                for x in g["g"]:
                    if x not in m2["g"]:
                        m2["g"].append(x)
                break
        else:
            merged.append({"p": g["p"], "g": list(g["g"])})

    out, total = [], 0
    for g in merged:
        if total >= 6:
            break
        keep = g["g"][: max(1, min(3, 6 - total))]
        total += len(keep)
        out.append({"p": g["p"], "g": keep})
    return out


def order_by_exam_sense(groups, labels, src=""):
    """按 labels 的**优先级**排词典义项（不是按词典顺序取第一个命中的）。

    labels 来自真题投票或 LLM 判定，顺序本身就是重要性排序。
    词典里对不上的 label（address: 应对 vs 词典「对付」）就地生成一个合成义项，
    插在它该在的位置上——既不能丢，也不能盖住真正的主释义。
    """
    if not labels:
        return groups, ""
    flat = [(gi, x) for gi, g in enumerate(groups) for x in g["g"]]
    used, seq = set(), []
    for lab in labels:
        hit = None
        for gi, x in flat:
            if (gi, x) in used:
                continue
            if lab and (lab in x or x in lab):
                hit = (gi, x)
                used.add(hit)
                break          # 一个 label 只认第一个匹配，避免吞掉同义项
        seq.append(hit if hit else (None, lab))
    seq += [(gi, x) for gi, x in flat if (gi, x) not in used]

    out, cur_key, cur_g = [], None, []
    for gi, x in seq:
        p = groups[gi]["p"] if gi is not None else ""
        key = (p, gi is None)
        if cur_g and key == cur_key:
            cur_g.append(x)
        else:
            if cur_g:
                out.append({"p": cur_key[0], "g": cur_g, **({"src": src or "sense"} if cur_key[1] else {})})
            cur_key, cur_g = key, [x]
    if cur_g:
        out.append({"p": cur_key[0], "g": cur_g, **({"src": src or "sense"} if cur_key[1] else {})})
    return out, labels[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=r"C:\Users\陈枫超\AppData\Local\Temp")
    ap.add_argument("--out-dir", default=os.path.join(os.path.dirname(__file__), "..", "_build", "out"))
    a = ap.parse_args()
    D, O = a.data_dir, a.out_dir

    raw = json.load(open(os.path.join(D, "netem.json"), encoding="utf-8"))
    rows = raw[list(raw)[0]]
    univ = []
    netem_meta = {}
    for r in rows:
        w = str(r.get("单词") or "").strip().lower()
        if not w or w in netem_meta:
            continue
        univ.append(w)
        netem_meta[w] = {
            "netem_ci": int(r.get("真题次数") or 0),
            "netem_rank": int(r.get("词频") or 0),
            "level": (r.get("词汇级别") or r.get("CEFR等级") or "").strip(),
            "zh_brief": (r.get("释义") or "").strip(),
            "ex": (r.get("例句") or "").strip(),
            "ex_zh": (r.get("例句翻译") or "").strip(),
            "ex_src": (r.get("例句来源") or "").strip(),
        }

    freq = json.load(open(os.path.join(O, "kaoyan_freq.json"), encoding="utf-8"))
    FREQ, HI = freq["words"], set(freq["high_freq"])
    rel = json.load(open(os.path.join(O, "word_relations.json"), encoding="utf-8"))
    sent = json.load(open(os.path.join(O, "exam_sentences.json"), encoding="utf-8"))
    sense = json.load(open(os.path.join(O, "sense_map.json"), encoding="utf-8"))
    # 主释义（真题投票 / LLM 判定），优先级高于 sense_map
    ms_path = os.path.join(O, "main_sense.json")
    MS = json.load(open(ms_path, encoding="utf-8")) if os.path.exists(ms_path) else {}

    # 例句只保留英语二
    s2 = {}
    for w, arr in sent.items():
        keep = [x for x in arr if x.get("p") == "英语二"]
        if keep:
            keep.sort(key=lambda x: -int(x.get("y") or 0))
            s2[w] = [{"y": x.get("y", ""), "m": x.get("m", ""), "en": x.get("en", ""),
                      "zh": x.get("zh", ""), "s": x.get("s", ""), "pos": x.get("pos", "")}
                     for x in keep[:3]]

    ec = {}
    with open(os.path.join(D, "ecdict.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            w = (r.get("word") or "").strip().lower()
            if w in netem_meta and w not in ec:
                ec[w] = r

    words = {}
    stat = {"e2": 0, "outline": 0, "hf": 0, "zh": 0, "ex": 0, "rel": 0, "ex_fallback": 0}
    for w in univ:
        r = ec.get(w, {})
        labels = [g["label"] for g in sense.get(w, []) or []]
        ms = MS.get(w)
        main_src, main_conf = "", ""
        if ms and ms.get("main"):
            labels = list(ms["main"])
            main_src = ms.get("src", "")
            main_conf = ms.get("conf", "high")
            # brief 是模型给的精炼主释义（address: main=对付 / brief=应对），更贴词卡
            brief = (ms.get("brief") or "").strip().replace("；", "、").replace(";", "、")
            if brief and 1 < len(brief) <= 8 and brief not in labels:
                labels = [brief] + labels
        elif labels:
            main_conf = "mid"          # sense_map 层，来自真题本句释义聚类
        groups = clean_glosses(r.get("translation", ""))
        br = netem_meta[w]["zh_brief"]
        # ECDICT 缺失时用 NETEM 的释义兜底（laptop / internet 这类新词）
        if not groups and br:
            groups = [{"p": "", "g": [x for x in re.split(r"[、,，;；]", br) if x][:3]}]
        # 顺序：labels[0] 为唯一主释义；词典里没有的义项自动插到最前
        groups, main_label = order_by_exam_sense(groups, labels, main_src)
        # 同一中文义项在不同词性下重复出现（travel: n.旅行 / v.旅行）→ 只留第一次
        seen_gl, dedup = set(), []
        for g in groups:
            g["g"] = [x for x in g["g"] if not (x in seen_gl or seen_gl.add(x))]
            if g["g"]:
                dedup.append(g)
        groups = dedup
        if groups:
            stat["zh"] += 1
        if main_label:
            stat["main"] = stat.get("main", 0) + 1

        rr = rel.get(w, {})
        tier = "e2" if w in FREQ else "outline"
        stat[tier] += 1

        fq = None
        if w in HI and w in FREQ:
            v = FREQ[w]
            fq = {"e2_read": v["read"], "e2_all": v["all"], "e2_papers": v["all_papers"]}
            stat["hf"] += 1

        exs = s2.get(w, [])
        if not exs:
            mm = re.search(r"真题\s*(\d{4})\s*英语(一|二)", netem_meta[w]["ex_src"])
            en = netem_meta[w]["ex"]
            ok_sentence = (len(en) >= 30 and en.rstrip()[-1:] in '.!?"' and "选项" not in netem_meta[w]["ex_src"])
            if mm and mm.group(2) == "二" and ok_sentence:
                exs = [{
                    "y": mm.group(1),
                    "m": netem_meta[w]["ex_src"].split("·")[1] if "·" in netem_meta[w]["ex_src"] else "真题",
                    "en": netem_meta[w]["ex"],
                    "zh": netem_meta[w]["ex_zh"],
                    "s": "",
                    "pos": "",
                    "from": "netem",
                }]
                stat["ex_fallback"] += 1

        item = {
            "word": w,
            "phonetic": (r.get("phonetic") or "").strip(),
            "tier": tier,
            "zh": groups,
            "zh_brief": br,
            "zh_main": main_label,
            "main_src": main_src,
            "main_conf": main_conf if main_label else "",
            "freq": fq,
            "netem_ci": netem_meta[w]["netem_ci"],
            "root": rr.get("root", ""),
            "root_meaning": rr.get("root_meaning", ""),
            "mnemonic": rr.get("mnemonic", ""),
            "family": rr.get("family", []),
            "deriv": rr.get("deriv", []),
            "syn": rr.get("syn", []),
            "alike": rr.get("alike", []),
            "ex": exs[:3],
        }
        if item["ex"]:
            stat["ex"] += 1
        if item["family"] or item["deriv"] or item["syn"] or item["alike"]:
            stat["rel"] += 1
        words[w] = item

    out = {
        "meta": {
            "name": "考研英语(二)词表",
            "total": len(words),
            "corpus": "英语(二)真题 2016-2026 共 11 套",
            "rule": "关系成员仅限考研大纲词；考频只在 read>=3 或 all>=4 或 覆盖>=3 套时给出；例句仅英语二",
            "stat": stat,
        },
        "words": words,
    }
    os.makedirs(O, exist_ok=True)
    p = os.path.join(O, "kaoyan_e2_vocab.json")
    json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False)
    print("词表", len(words), "| 英语二出现", stat["e2"], "| 大纲扩展", stat["outline"])
    print("有释义", stat["zh"], "| 带考频(高频)", stat["hf"], "| 有英语二例句", stat["ex"], "| 有任一类关系", stat["rel"])
    print(f"写出 {p}  {os.path.getsize(p) / 1048576:.2f} MB")


if __name__ == "__main__":
    main()
