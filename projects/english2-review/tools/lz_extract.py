# -*- coding: utf-8 -*-
"""把懒笔记的题型页（Astro 静态页）抽成结构化 JSON。

用法：
  python lz_extract.py <html文件> <sectionKind>
输出：stdout JSON
"""
import json
import re
import sys

sys.path.insert(0, __file__.rsplit("\\", 1)[0] if "\\" in __file__ else ".")
from lz_dom import parse, strip_scripts, Node  # noqa


def clean(s):
    s = (s or "").replace("\u00a0", " ").replace("\u200b", "")
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def norm_paras(root):
    """段落：div#p-N → {no, en, zh}"""
    out = []
    for d in root.find_all("div"):
        pid = d.get("id")
        if not re.fullmatch(r"p-\d+", pid or ""):
            continue
        zh = ""
        pzh = d.first("p", cls="lt-zh")
        if pzh is not None:
            zh = clean(pzh.text())
        # 去掉段号标签与译文，剩下的就是原文
        parts = []
        for c in d.children:
            if isinstance(c, str):
                parts.append(clean(c))
            elif c.tag == "p" and c.has_cls("lt-zh"):
                continue
            elif c.tag == "span" and (c.has_cls("exam-pno") or c.has_cls("select-none")):
                continue
            else:
                parts.append(clean(c.text()))
        en = clean(" ".join(x for x in parts if x))
        out.append({"no": int(pid.split("-")[1]), "en": en, "zh": zh})
    out.sort(key=lambda x: x["no"])
    return out


def read_rows(ana):
    """rp-ana 里的每一行 → {'tag': ..., 'type': 'text|reason|locate|verdicts|opts', ...}"""
    rows = []
    answer = {"answer": "", "answerWord": "", "type": ""}
    for row in ana.children_nodes("div"):
        if not row.has_cls("rp-row"):
            continue
        tagN = row.child("span", cls="rp-tag")
        tag = clean(tagN.text()) if tagN is not None else ""
        tag = tag.strip("【】 ")
        if row.has_cls("rp-row--answer"):
            ansN = row.first("strong", cls="rp-ans")
            qt = row.first("span", cls="rp-qtype")
            a = clean(ansN.text()) if ansN is not None else ""
            m = re.match(r"\[\s*([A-G])\s*\]\s*(.*)", a)
            if m:
                answer["answer"] = m.group(1)
                answer["answerWord"] = clean(m.group(2))
            else:
                answer["answer"] = a
            answer["type"] = clean(qt.text()) if qt is not None else ""
            continue
        if row.has_cls("rp-row") and tag:
            pass
        # 定位
        loc = row.child("div", cls="rp-locate")
        if loc is not None:
            pN = loc.first("a", cls="rp-locate-p")
            enN = loc.first("p", cls="rp-locate-en")
            zhN = loc.first("p", cls="rp-locate-zh")
            rows.append({
                "tag": tag or "定位",
                "type": "locate",
                "p": clean(pN.text()) if pN is not None else "",
                "en": clean(enN.text()) if enN is not None else "",
                "zh": clean(zhN.text()) if zhN is not None else "",
            })
            continue
        # 选项归因（阅读）
        ul = row.child("ul", cls="rp-verdicts")
        if ul is not None:
            items = []
            for li in ul.children_nodes("li"):
                key = ""
                head = li.child("div", cls="rp-verdict-head")
                flag = ""
                if head is not None:
                    lN = head.child("span", cls="rp-verdict-letter")
                    fN = head.child("span", cls="rp-flag")
                    key = clean(lN.text()).rstrip(")").strip() if lN is not None else ""
                    flag = clean(fN.text()) if fN is not None else ""
                pairs = []
                pul = li.child("ul", cls="rp-pairs")
                if pul is not None:
                    for pli in pul.children_nodes("li"):
                        o = pli.child("span", cls="rp-pair-orig")
                        t = pli.child("span", cls="rp-pair-opt")
                        pairs.append([clean(o.text()) if o else "", clean(t.text()) if t else ""])
                noteN = li.child("p", cls="rp-verdict-note")
                items.append({
                    "key": key,
                    "ok": li.has_cls("is-ok"),
                    "flag": flag,
                    "pairs": pairs,
                    "note": clean(noteN.text()) if noteN is not None else "",
                })
            rows.append({"tag": tag or "选项", "type": "verdicts", "items": items})
            continue
        # 完形选项
        oul = row.child("ul", cls="rp-opts")
        if oul is not None:
            items = []
            for li in oul.children_nodes("li"):
                head = li.child("p", cls="rp-opt-head")
                key = word = judge = ""
                if head is not None:
                    lN = head.child("span", cls="rp-opt-letter")
                    wN = head.child("span", cls="rp-opt-word")
                    jN = head.child("span", cls="rp-opt-judge")
                    key = clean(lN.text()).rstrip(")").strip() if lN is not None else ""
                    word = clean(wN.text()) if wN is not None else ""
                    judge = clean(jN.text()) if jN is not None else ""
                    if jN is not None:
                        mk = jN.child("span", cls="rp-opt-mark")
                        mkTxt = clean(mk.text()) if mk is not None else ""
                        judge = clean(judge[len(mkTxt):]) if mkTxt and judge.startswith(mkTxt) else judge
                        if mkTxt:
                            judge = (mkTxt + " " + judge).strip()
                dN = li.child("p", cls="rp-opt-detail")
                items.append({
                    "key": key,
                    "ok": li.has_cls("rp-opt--correct"),
                    "flag": judge,
                    "pairs": [],
                    "word": word,
                    "note": clean(dN.text()) if dN is not None else "",
                })
            rows.append({"tag": tag or "选项", "type": "verdicts", "items": items})
            continue
        # 线索（core + detail）
        reason = row.child("div", cls="rp-reason")
        if reason is not None:
            coreN = reason.child("p", cls="rp-reason-core")
            detN = reason.child("p", cls="rp-reason-detail")
            rows.append({
                "tag": tag or "线索",
                "type": "reason",
                "core": clean(coreN.text()) if coreN is not None else "",
                "detail": clean(detN.text()) if detN is not None else "",
            })
            continue
        pN = row.child("p", cls="rp-text")
        txt = clean(pN.text()) if pN is not None else clean(row.text())
        for pref in (tag, "【" + tag + "】"):
            if pref and txt.startswith(pref):
                txt = clean(txt[len(pref):])
                break
        rows.append({"tag": tag, "type": "text", "text": txt})
    return answer, rows


def extract_questions(root):
    qs = []
    # 候选库（新题型 7 选 5）：div#choice-A ...
    cands = []
    for d in root.find_all("div"):
        cid = d.get("id") or ""
        if re.fullmatch(r"choice-[A-G]", cid):
            fl = d.child("div", cls="flex")
            spans = fl.children_nodes("span") if fl is not None else []
            if len(spans) >= 2:
                cands.append({
                    "key": cid.split("-")[1],
                    "text": clean(spans[-1].text()),
                })
    cands.sort(key=lambda x: x["key"])
    for unit in root.find_all("div"):
        uid = unit.get("id") or ""
        m = re.fullmatch(r"q-(\d+)", uid)
        if not m:
            continue
        no = int(m.group(1))
        cloze = unit.has_cls("rp-unit")
        stem = stem_zh = ""
        options = []
        if True:
            qp = root.first("div", id="qp-%d" % no)
            if qp is not None:
                holder = qp.child("div", cls="flex-c")
                if holder is not None:
                    sp = holder.child("span")
                    if sp is not None:
                        stem = clean(sp.text())
                    optwrap = holder.child("div", cls="flex-c")
                    if optwrap is not None:
                        for box in optwrap.children_nodes("div", cls="flex-1"):
                            fl = box.child("div", cls="flex")
                            if fl is None:
                                continue
                            spans = fl.children_nodes("span")
                            if len(spans) >= 2:
                                k = clean(spans[0].text()).strip("[] ").strip()
                                options.append({"key": k, "text": clean(spans[-1].text()), "zh": ""})
            sz = unit.child("p", cls="lqp-stem")
            if sz is not None:
                stem_zh = clean(sz.text())
            tul = unit.child("ul", cls="lqp-trans-choices")
            if tul is not None:
                for i, li in enumerate(tul.children_nodes("li")):
                    txt = clean(li.text())
                    lN = li.child("span", cls="lqp-trans-letter")
                    if lN is not None:
                        txt = clean(txt[len(clean(lN.text())):])
                    if i < len(options):
                        options[i]["zh"] = txt
        ana = unit.first(None, cls="rp-ana")
        answer, rows = (read_rows(ana) if ana is not None else ({"answer": "", "type": ""}, []))
        if not options and cands:
            options = [dict(c, zh="") for c in cands]
        qs.append({
            "no": no,
            "kind": "cloze" if cloze else "reading",
            "answer": answer.get("answer", ""),
            "answerWord": answer.get("answerWord", ""),
            "type": answer.get("type", ""),
            "stem": stem,
            "stemZh": stem_zh,
            "options": options,
            "rows": rows,
        })
    qs.sort(key=lambda x: x["no"])
    return qs, cands


def extract(html, kind=""):
    root = parse(strip_scripts(html))
    main = root.first("main") or root
    qs, cands = extract_questions(main)
    return {
        "paras": norm_paras(main),
        "questions": qs,
        "candidates": cands,
        "title": (main.first("h1").text() if main.first("h1") else ""),
    }


if __name__ == "__main__":
    html = open(sys.argv[1], encoding="utf-8").read()
    out = extract(html)
    print(json.dumps(out, ensure_ascii=False, indent=1)[:6000])
    print("--- paras", len(out["paras"]), "questions", len(out["questions"]))
