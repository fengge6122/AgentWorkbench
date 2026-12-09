# -*- coding: utf-8 -*-
"""把两份词根 PDF（txt 提取结果）合成 app/data/roots.json

用法：
    python tools/import_roots.py

输入（先用 workbuddy-pdf 的 md-plain 模式各提取一份）：
    _tmp_pdf/roots_full/content.md    完整版（有词性、中文）
    _tmp_pdf/roots_blank/content.md   挖空版（只给拆解，用来定词序、校词头）

输出：
    app/data/roots.json

约定：
  * 以完整版为内容源，以挖空版为词序/词表源（完整版 PDF 里词与词之间没有换行，只能靠词表切）
  * 修 PDF 文字粘连：diff er→differ、suff er→suffer、similate→simulate
  * 每个例词拆成 formula（原样）+ parts（能拆则拆）+ pos[] + zh[]
"""
import io
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)          # 复盘系统/
FULL = os.path.join(ROOT, "_tmp_pdf", "roots_full", "content.md")
BLANK = os.path.join(ROOT, "_tmp_pdf", "roots_blank", "content.md")
OUT = os.path.join(ROOT, "app", "data", "roots.json")

# PDF 文字层粘连 / 拼写错误（校完就写死，重复跑不会二次损坏）
FIX = [
    ("diff er", "differ"),
    ("suff er", "suffer"),
    ("similate", "simulate"),
    ("assimil ate", "assimilate"),
]
POS = r"(adj|adv|prep|conj|pron|num|int|v|n|vt|vi)\."


def read(p):
    with io.open(p, encoding="utf-8") as f:
        return f.read()


def clean(t):
    for a, b in FIX:
        t = t.replace(a, b)
    return t


def parse_blank(t):
    """挖空版 → [{no, name, words:[...]}]，词序和词头以它为准"""
    t = clean(t)
    parts = re.split(r"词根\s*(\d+)\s*[:：]\s*([^\n]+)", t)
    out = []
    for i in range(1, len(parts), 3):
        no = int(parts[i])
        name = parts[i + 1].strip()
        body = parts[i + 2]
        # 只取本词根段落（下一个「词根 N」之前）
        body = re.split(r"词根\s*\d+\s*[:：]", body)[0]
        words = re.findall(r"(?m)^\s*\d+\.\s*([A-Za-z][A-Za-z\-]*)", body)
        out.append({"no": no, "name": name, "words": words})
    return out


def root_head(name):
    """'sens/sent = 感/感觉' → (root:'sens/sent', variants:['sens','sent'], meaning:'感/感觉')"""
    name = name.replace("＝", "=")
    if "=" in name:
        left, right = name.split("=", 1)
    else:
        left, right = name, ""
    root = left.strip()
    variants = [x.strip() for x in re.split(r"[/、,，]", root) if x.strip()]
    meaning = right.strip().replace(" ", "")
    return root, variants, meaning


def strip_notes(s):
    """去掉混进正文的 HTML 注释与【记忆口诀】（口诀不塞进释义，避免污染卡片）"""
    s = re.sub(r"<!--[\s\S]*?-->", " ", s)
    s = re.split(r"【记忆口诀】", s)[0]
    return s


def split_entry(raw):
    """'ex(向外)+pose(放)→往外放 v. 暴露/揭露/使显露'
       → {formula, arrow, pos[], zh[]}
    没有 → 的条目（如 pro(向前)+pose(放) 把想法放前面）用最后一个 ) 之后当 arrow；
    若那一段以 +xxx 开头（如 sign(标记)+ature 个人标记），说明是后缀，补进 formula。
    """
    raw = strip_notes(raw).strip()
    raw = re.sub(r"\s+", " ", raw)
    m = re.search(POS, raw)
    head = raw if not m else raw[:m.start()].strip()
    tail = "" if not m else raw[m.start():]

    if "→" in head:
        formula, arrow = head.split("→", 1)
    else:
        # 拆解公式以 ) 结尾；后面剩下的就是箭头含义（也可能先是后缀 +xxx）
        k = head.rfind(")")
        if k >= 0 and k + 1 < len(head):
            formula, arrow = head[:k + 1], head[k + 1:]
        else:
            formula, arrow = head, ""
    formula = formula.strip()
    arrow = arrow.strip().rstrip("→").strip()
    # 形如 sign(标记)+ature 个人标记：+ature 补回公式，剩下的才是含义
    m = re.match(r"^\+([A-Za-z][A-Za-z\-]*)\s+(.+)$", arrow)
    if m:
        formula += "+" + m.group(1)
        arrow = m.group(2).strip()

    pos = re.findall(POS, tail)
    zh_txt = re.sub(POS, "\n", tail)
    zh = [x.strip(" /／、,，") for x in re.split(r"[\n/／]", zh_txt) if x.strip(" /／、,，")]
    return formula, arrow, pos, zh


def parse_parts(formula):
    """'ex(向外)+pose(放)' → [{t:'ex',gloss:'向外'},{t:'pose',gloss:'放'}]"""
    out = []
    for seg in re.split(r"[+＋]", formula):
        seg = seg.strip()
        if not seg:
            continue
        m = re.match(r"^([A-Za-z][A-Za-z\-]*)\s*[(（]([^)）]*)[)）]$", seg)
        if m:
            out.append({"t": m.group(1), "gloss": m.group(2).strip()})
        else:
            m2 = re.match(r"^([A-Za-z][A-Za-z\-]*)$", seg)
            if m2:
                out.append({"t": m2.group(1), "gloss": ""})
            else:
                return []          # 拆不干净就整体放弃，别硬编
    return out


def main():
    full = clean(read(FULL)).replace("\n", " ")
    blank = parse_blank(read(BLANK))
    print("挖空版词根", len(blank), "例词", sum(len(r["words"]) for r in blank))

    # 完整版按「词根 N:」切块
    heads = list(re.finditer(r"词根\s*(\d+)\s*[:：]\s*(?=[A-Za-z])", full))
    blocks, names = {}, {}
    for i, m in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(full)
        no = int(m.group(1))
        blocks[no] = full[m.end():end]
        names[no] = full[m.end():end].split("=")[0][:40]

    roots, miss = [], []
    for r in blank:
        no, name = r["no"], r["name"]
        body = blocks.get(no, "")
        root, variants, meaning = root_head(name)
        entries = []
        # 用所有词头做一次全局扫描，按出现顺序切段（比逐个 find 稳）
        allw = r["words"]
        pos_at = []
        for w in allw:
            pat = re.compile(r"(?<![A-Za-z])" + re.escape(w) + r"\s*[:：]")
            m = pat.search(body)
            if not m:
                miss.append((no, w))
                continue
            pos_at.append((m.start(), m.end(), w))
        pos_at.sort()
        for idx, (s, e, w) in enumerate(pos_at):
            end = pos_at[idx + 1][0] if idx + 1 < len(pos_at) else len(body)
            raw = body[e:end].strip()
            formula, arrow, pos, zh = split_entry(raw)
            if not pos or not zh:
                miss.append((no, w + "（无词性/中文）"))
            entries.append({
                "w": w,
                "formula": formula,
                "arrow": arrow,
                "parts": parse_parts(formula),
                "pos": pos,
                "zh": zh,
                "sourceNo": idx + 1,
            })
        # 变体：词根名本身 + 「拆解里和词根含义对得上的那一段」
        # （her 的例词写成 here/hes/herent；astr 的例词写成 aster/astro —— PDF 只给了 astr）
        mean_tokens = [x for x in re.split(r"[/、,，]", meaning) if x]
        for e in entries:
            for p in e["parts"]:
                g = p.get("gloss") or ""
                if g and any(t and (t in g or g in t) for t in mean_tokens) and p["t"] not in variants:
                    variants.append(p["t"])
        roots.append({
            "id": "r%02d" % no, "no": no, "root": root,
            "variants": variants, "meaning": meaning,
            "words": entries,
        })

    data = {
        "v": 1,
        "source": "八哥《1小时学完60个词根》完整版（4 页）+ 挖空版（12 页）",
        "roots": roots,
    }
    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    nw = sum(len(r["words"]) for r in roots)
    print("写出", OUT, "词根", len(roots), "例词", nw,
          round(os.path.getsize(OUT) / 1024, 1), "KB")
    if miss:
        print("需要人工看的", len(miss), "处：")
        for x in miss[:20]:
            print("   ", x)


if __name__ == "__main__":
    main()
