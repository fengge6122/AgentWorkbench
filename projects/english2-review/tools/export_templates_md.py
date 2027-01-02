# -*- coding: utf-8 -*-
"""把「我的模板库」整理成一份可读 md（发给人 / 给 GPT 看）

和 app 里「模板库 → 打包 md」是同一份格式，两边输出应逐字一致：
    python tools/export_templates_md.py                 # 写到 exports/
    python tools/export_templates_md.py --out 某路径.md
    python tools/export_templates_md.py --data app/data/study.json

规则：
- 已剔除（status=rejected）不收录，只在页首计数里提一句；
- 目录顺序沿用 templates_bank.json 的 nodes（= 原文标题顺序），主区按深度优先；
- 每条写：英文（加粗）+ 中文 + 备注 / 备选 / 来源（只在非《英语作文.md》时写）；
- 末尾附「未配成模板的原文块」，标清是参考不是模板。
"""
import argparse
import io
import json
import os
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                       # 复盘系统/
DATA = os.path.join(ROOT, "app", "data")
BANK = os.path.join(DATA, "templates_bank.json")
STUDY = os.path.join(DATA, "study.json")

DEFAULT_SOURCE = "英语作文.md"


def rj(p):
    with io.open(p, encoding="utf-8") as f:
        return json.load(f)


def one_line(s):
    return " ".join(str(s or "").split())


def junk_note(txt):
    """原文残片（「重点：」「例如：」这种只剩标签的）不进附录"""
    s = (txt or "").strip()
    if len(s) < 6:
        return True
    if len(s) <= 8 and s[-1] in "：:":
        return True
    return s in ("➕", "-")


def path_key(p):
    return " / ".join(p or []) or "（未分类）"


# ---------- 目录树顺序（与 comp.js 的 tplTree / tplPathOrder 同口径） ----------

def tree(nodes, templates):
    root = {"name": "", "path": [], "kids": [], "map": {}, "ord": 0}
    counter = [0]

    def ensure(cur, nm, order):
        if nm not in cur["map"]:
            cur["map"][nm] = {"name": nm, "path": cur["path"] + [nm], "kids": [], "map": {},
                              "ord": order, "seq": counter[0]}
            counter[0] += 1
            cur["kids"].append(cur["map"][nm])
        return cur["map"][nm]

    o = 0
    for nd in nodes or []:
        parts = [x for x in (nd.get("path") or []) if x]
        if not parts:
            continue
        cur = root
        for nm in parts:
            cur = ensure(cur, nm, o)
            o += 1
    for t in templates:
        parts = [x for x in (t.get("category_path") or []) if x]
        if not parts:
            continue
        cur = root
        for nm in parts:
            cur = ensure(cur, nm, 1e9 + (t.get("createdAt") or 0))
    return root


def sort_kids(node):
    node["kids"].sort(key=lambda k: (k["ord"], k["seq"]))
    for k in node["kids"]:
        sort_kids(k)


def path_order(root):
    m = {}
    i = [0]

    def walk(n):
        for k in n["kids"]:
            m[" / ".join(k["path"])] = i[0]
            i[0] += 1
            walk(k)

    walk(root)
    return m


# ---------- md ----------

def build_md(templates, nodes, notes, when=None):
    when = when or time.localtime()
    stamp = time.strftime("%Y-%m-%d %H:%M", when)

    ver = [t for t in templates if t.get("status") == "verified"]
    pend = [t for t in templates if t.get("status") == "pending"]
    rej = [t for t in templates if t.get("status") == "rejected"]
    keep = [t for t in templates if t.get("status") != "rejected"]

    out = []
    out.append("# 考研英语二作文 · 模板积累")
    out.append("")
    out.append("> 个人模板库整理稿，导出于 " + stamp)
    line = "> 共 " + str(len(templates)) + " 条，收录 " + str(len(keep)) + " 条（已确认 " + str(len(ver))
    if pend:
        line += " · 待校对 " + str(len(pend))
    line += "）"
    if rej:
        line += "，已剔除 " + str(len(rej)) + " 条不收录"
    out.append(line)
    out.append("> 英文可直接用在作文里；`____`、`A`、`B`、`某活动`、`sth.` 是刻意留的占位符，不是错误。")
    out.append("")
    out.append("---")

    order = path_order(tree(nodes, templates))
    groups = {}
    for t in keep:
        k = path_key(t.get("category_path"))
        groups.setdefault(k, []).append(t)
    keys = list(groups.keys())
    keys.sort(key=lambda k: order.get(k, 1e9))

    # 小标题里写「本组及其子组一共几条」
    def subtotal(k):
        n = 0
        for kk, vv in groups.items():
            if kk == k or kk.startswith(k + " / "):
                n += len(vv)
        return n

    shown = []
    for k in keys:
        parts = k.split(" / ") if k != "（未分类）" else ["（未分类）"]
        common = 0
        while common < len(parts) and common < len(shown) and shown[common] == parts[common]:
            common += 1
        for d in range(common, len(parts)):
            lv = min(d + 2, 6)
            out.append("")
            out.append("#" * lv + " " + parts[d] + "（" + str(subtotal(" / ".join(parts[:d + 1]))) + " 条）")
        shown = parts

        out.append("")
        items = sorted(groups[k], key=lambda t: (t.get("seq") if isinstance(t.get("seq"), int)
                                                else 1e9 + (t.get("createdAt") or 0)))
        for i, t in enumerate(items, 1):
            out.extend(item_lines(t, i))

    # 附录：原文里没配成模板的块（按分类归拢，滤掉「重点：」这类残片）
    by = {}
    for n in notes:
        txt = one_line(n.get("text"))
        if junk_note(txt):
            continue
        arr = by.setdefault(path_key(n.get("category_path")), [])
        if txt not in arr:
            arr.append(txt)
    total = sum(len(v) for v in by.values())
    if total:
        out.append("")
        out.append("---")
        out.append("")
        out.append("## 附：原文里没配成模板的要点与例句（" + str(total) + " 段）")
        out.append("")
        out.append("> 来自《英语作文》原文的讲解、提示、多选项混写，解析时没有硬拆成模板，留作参考，不是可直接套用的模板。")
        for k, arr in by.items():
            out.append("")
            out.append("### " + " › ".join(k.split(" / ")) + "（" + str(len(arr)) + " 段）")
            out.append("")
            for txt in arr:
                out.append("- " + txt)

    return "\n".join(out).rstrip() + "\n"


def item_lines(t, i):
    en = one_line(t.get("english"))
    cues = one_line(t.get("cue_zh"))
    lines = []
    head = "%d. **%s**" % (i, en)
    if t.get("type") == "phrase":
        head += "（词组）"
    if t.get("status") == "pending":
        head += " · 待校对"
    lines.append(head)
    if cues:
        lines.append("   - 中文：" + cues)
    note = one_line(t.get("usage_notes"))
    if note:
        lines.append("   - 备注：" + note)
    # 备选只在「确实挑过一个候选」时才列：英文本身带 / 的那是原始写法，不重复抄一遍
    vp = t.get("vparts") or {}
    alts = [x for x in (vp.get("alts") or []) if x]
    pick = vp.get("pick") or 0
    if alts and 0 <= pick < len(alts) and alts[pick] == t.get("english"):
        others = [x for i2, x in enumerate(alts) if i2 != pick]
        if others:
            lines.append("   - 备选：" + " ／ ".join(others))
    src = (t.get("source") or "").strip()
    if src and src != DEFAULT_SOURCE:
        lines.append("   - 来源：" + src)
    return lines


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=STUDY)
    ap.add_argument("--out", default="")
    a = ap.parse_args()

    study = rj(a.data)
    templates = ((study.get("comp") or {}).get("templates")) or []
    bank = rj(BANK)
    md = build_md(templates, bank.get("nodes") or [], bank.get("notes") or [])

    out = a.out or os.path.join(ROOT, "exports",
                                "作文模板-积累-" + time.strftime("%Y%m%d") + ".md")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with io.open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(md)
    print("已导出 %d 条 / %d 字符 → %s" % (len(templates), len(md), out))


if __name__ == "__main__":
    main()
