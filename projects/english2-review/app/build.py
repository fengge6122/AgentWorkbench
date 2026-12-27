# -*- coding: utf-8 -*-
"""把 src/* + 多卷数据（答案库 + 真题 docx + 种子）打包成一个单文件 index.html"""
import base64, json, os

ROOT = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.dirname(ROOT)          # 复盘系统/
SRC_DIR = os.path.dirname(os.path.dirname(ROOT))   # D:\22408\英语2\


def rj(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def b64(p):
    with open(p, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


# 卷定义：id -> (真题 docx 相对 SRC_DIR, 答案库 json 相对 BUILD, 种子 json 相对 app)
PAPERS = {
    "2026-english-two": {
        "docx": "考研英语二2026年真题（整卷）_clear.docx",
        "answer": os.path.join(BUILD, "_build", "out", "answer_key.json"),
        "seed": os.path.join(ROOT, "data", "seed.json"),
    },
    "2025-english-two": {
        "docx": "考研英语二2025年真题（整卷）.docx",
        "answer": os.path.join(BUILD, "_build", "out2025", "answer_key.json"),
        "seed": None,   # 2025 无标注，无种子
    },
}

# 追加：从 _build/papers 里自动收集下载来的年份（2016-2024）
_PAPERS_DIR = os.path.join(BUILD, "_build", "papers")
if os.path.isdir(_PAPERS_DIR):
    for fn in sorted(os.listdir(_PAPERS_DIR)):
        if not fn.endswith(".docx"):
            continue
        year = fn[:-5]
        keyf = os.path.join(_PAPERS_DIR, year + ".key.json")
        if not os.path.exists(keyf):
            continue
        PAPERS["%s-english-two" % year] = {
            "docx": os.path.join(_PAPERS_DIR, fn),
            "answer": keyf,
            "seed": None,
        }


def safe_js(js):
    r"""内联进 <script> 前把会打乱 HTML 解析器的序列转义掉。
    实测 annot.js 里有 /^<!--\s*Page...-->/ 这种正则，会被 HTML 解析器当成注释起点，
    导致后面的 app.js 被当成脚本外的文本，整页 JS 全废（控制台只报一行 Invalid token）。"""
    return (js.replace("</script", "<\\/script")
              .replace("<!--", "<\\!--"))


def slim_lazy(d):
    """懒笔记结构化数据 → 前端紧凑格式（键名缩写，省体积）"""
    out = {"secs": {}, "q": {}}
    for slug, s in (d.get("sections") or {}).items():
        qs = s.get("questions") or []
        out["secs"][slug] = {
            "t": s.get("title", ""),
            "n": [q["no"] for q in qs],
            "p": [[p.get("en", ""), p.get("zh", "")] for p in (s.get("paras") or [])],
        }
        for q in qs:
            out["q"][str(q["no"])] = {
                "a": q.get("answer", ""),
                "w": q.get("answerWord", ""),
                "ty": q.get("type", ""),
                "s": q.get("stem", ""),
                "sz": q.get("stemZh", ""),
                "o": [[o.get("key", ""), o.get("text", ""), o.get("zh", "")] for o in (q.get("options") or [])],
                "r": q.get("rows") or [],
            }
    return out


SENT_END = ".!?"
CLOSERS = "\"'”’)]"


def split_en(t):
    """英文分句（保留标点）"""
    s = t or ""
    out, start, i = [], 0, 0
    while i < len(s):
        if s[i] in SENT_END:
            j = i + 1
            while j < len(s) and s[j] in CLOSERS:
                j += 1
            if j >= len(s) or s[j].isspace():
                out.append(s[start:j].strip())
                start = i = j
                continue
        i += 1
    if s[start:].strip():
        out.append(s[start:].strip())
    return out


def split_zh(t):
    s = t or ""
    out, start, i = [], 0, 0
    while i < len(s):
        if s[i] in "。！？":
            j = i + 1
            while j < len(s) and s[j] in "”’）】」』":
                j += 1
            out.append(s[start:j].strip())
            start = i = j
            continue
        i += 1
    if s[start:].strip():
        out.append(s[start:].strip())
    return out


def norm_key(s):
    """和前端 cmpKey / SENT.normKey 同一口径：只留字母数字，取前 80 个"""
    return "".join(ch for ch in (s or "").lower() if ch.isalnum())[:80]


def build_sent_zh(lazy):
    """[完整英文句, 中文句] 列表。只有中英句数相等的段才收（对不齐宁可不给）。"""
    out, seen = [], set()
    for pid in lazy:
        secs = (lazy[pid] or {}).get("secs") or {}
        for slug in secs:
            for pr in (secs[slug] or {}).get("p") or []:
                en, zh = (pr[0] or ""), (pr[1] or "")
                if not en or not zh:
                    continue
                es, zs = split_en(en), split_zh(zh)
                if len(es) != len(zs):
                    if len(es) == 1 and len(zs) >= 1:
                        zs = ["".join(zs)]
                    else:
                        continue
                for i, s in enumerate(es):
                    k = norm_key(s)
                    if len(k) < 8 or k in seen:
                        continue
                    seen.add(k)
                    out.append([s, zs[i]])       # 键在运行期由英文句算出来，省掉重复的 key
    return out


def load_lazy():
    lz_dir = os.path.join(BUILD, "_build", "lazynote")
    out = {}
    if not os.path.isdir(lz_dir):
        return out
    for fn in sorted(os.listdir(lz_dir)):
        if not fn.endswith(".json") or fn.startswith("_"):
            continue
        pid = fn[:-5]
        if pid not in PAPERS:       # 只收可选的 11 套；旧真题 2010-2015 只进同义板块
            continue
        try:
            out[pid] = slim_lazy(rj(os.path.join(lz_dir, fn)))
        except Exception as e:      # noqa
            print("! 懒笔记数据跳过", fn, e)
    return out


def main():
    wb = rj(os.path.join(BUILD, "_build", "out", "wordbank.json"))
    pw = rj(os.path.join(BUILD, "_build", "out", "paper_words.json"))
    t46 = rj(os.path.join(BUILD, "_build", "out", "translation_46.json"))

    answerKeys = {}
    papers = {}
    for pid, cfg in PAPERS.items():
        ak = rj(cfg["answer"])
        answerKeys[pid] = ak
        entry = {
            "title": "英语二 " + pid.split("-")[0],
            "docxB64": b64(os.path.join(SRC_DIR, cfg["docx"])),
            "seed": rj(cfg["seed"]) if cfg["seed"] else None,
        }
        papers[pid] = entry

    data = {
        "answerKeys": answerKeys,
        "papers": papers,
        "defaultPaper": "2026-english-two",
        "wordbank": [[w["word"], w["cefr"], w["gloss"], w["freq"]] for w in wb],
        "paperWords": [w["word"] for w in pw],
        "t46": [{"en": t["en"], "chunks": t["chunks"], "translation": t["translation"]} for t in t46],
    }

    # 懒笔记解析（tools/fetch_lazynote.py 的产物）：逐题解析 + 逐段译文
    lazy = load_lazy()
    if lazy:
        data["lazy"] = lazy
        print("懒笔记:", len(lazy), "套", sum(len(v["q"]) for v in lazy.values()), "题")

    # 句 → 句译索引：懒笔记只有段译，这里按句切开、句数相等就一一对上，
    # 前端给生词卡例句配译文时直接查，不用再解析 docx。
    sent_zh = build_sent_zh(lazy)
    if sent_zh:
        data["sentZh"] = sent_zh
        print("句译索引:", len(sent_zh), "句")

    # 真题例句库（tools/cluster_senses.py 的产物；没有就跳过，卡片退化为只有收藏句）
    # 只保留英语二：库里有 940 句英语一 + 96 句未分卷，混进来会让"只背英语二"名不副实
    es_path = os.path.join(BUILD, "_build", "out", "exam_sentences.json")
    if os.path.exists(es_path):
        raw = rj(es_path)
        es = {}
        for w, arr in raw.items():
            keep = [s for s in arr if s.get("p") == "英语二"]
            if keep:
                es[w] = keep
        data["examSentences"] = es
        print("例句库（英语二）:", len(es), "词",
              sum(len(v) for v in es.values()), "句 / 原库", sum(len(v) for v in raw.values()))

    # 词族数据（背单词卡片用）：w 词表 / b 释义 / r 四类关系 / f 考频
    kv_path = os.path.join(BUILD, "_build", "out", "kaoyan_e2_vocab.json")
    if os.path.exists(kv_path):
        kv = rj(kv_path)["words"]
        ws = list(kv)
        data["lex"] = {
            "w": ws,
            "b": [kv[w].get("zh_brief", "") for w in ws],
            "r": {w: [kv[w]["family"][:8], kv[w]["deriv"][:6],
                      kv[w]["syn"][:6], kv[w]["alike"][:6]]
                  for w in ws
                  if any((kv[w]["family"], kv[w]["deriv"], kv[w]["syn"], kv[w]["alike"]))},
            "f": {w: kv[w]["freq"]["e2_read"] for w in ws if kv[w].get("freq")},
        }
        print("词族:", len(ws), "词，", len(data["lex"]["r"]), "词有关系")

    # 真题同义替换（tools/extract_syn_v2.py 的产物）
    syn_path = os.path.join(BUILD, "_build", "out", "syn_pairs.json")
    if os.path.exists(syn_path):
        data["syn"] = rj(syn_path)
        print("同义替换:", len(data["syn"]["pairs"]), "对")

    # 词根讲义：tools/import_roots.py 的产物（60 个词根 / 325 个例词）
    roots_path = os.path.join(ROOT, "data", "roots.json")
    if os.path.exists(roots_path):
        rd = rj(roots_path)
        data["roots"] = rd
        print("词根:", len(rd["roots"]), "个，例词", sum(len(r["words"]) for r in rd["roots"]))

    # 义项模块：tools/build_senses.py 的产物（36 词 / 义项 + 搭配触发 + 例证）
    senses_path = os.path.join(ROOT, "data", "senses.json")
    if os.path.exists(senses_path):
        sd = rj(senses_path)
        data["senses"] = sd
        print("义项:", sd["meta"].get("total"), "词 /", sd["meta"].get("senses"), "义项 /",
              sd["meta"].get("ex"), "真题句")

    # 作文题库：tools/fetch_writing.py 的产物（题干 verbatim + 编号要求 + 配图 + 范文 + source_url）
    # 配图压到宽 1200 后内联成 data URL，双击本地文件也能离线审题（大作文没图等于没法写）。
    wq_path = os.path.join(ROOT, "data", "writing_bank.json")
    if os.path.exists(wq_path):
        wq = rj(wq_path)
        for it in wq["items"]:
            urls = []
            for im in it.get("images") or []:
                f = im.get("file") or ""
                p = os.path.join(BUILD, f)
                if f and os.path.exists(p):
                    urls.append("data:image/jpeg;base64," + b64(p))
                elif im.get("url"):
                    urls.append(im["url"])
            it["images"] = urls
        data["writing"] = wq
        print("作文题库:", len(wq["items"]), "篇，配图",
              sum(len(i["images"]) for i in wq["items"]), "张")

    # 模板库：tools/import_templates.py 的产物（分类沿用 英语作文.md 标题层级，条目一律待校对）
    tb_path = os.path.join(ROOT, "data", "templates_bank.json")
    if os.path.exists(tb_path):
        tb = rj(tb_path)
        data["templates"] = {
            "source": tb.get("source", ""),
            "imported_at": tb.get("imported_at", ""),
            "ver": tb.get("version", 1),
            "items": [{
                "id": x["id"], "category_path": x["category_path"], "cue_zh": x["cue_zh"],
                "english": x["english"], "translation_zh": x.get("translation_zh", ""),
                "type": x.get("type", "sentence"), "anchor": x.get("anchor", ""),
                "priority": x.get("priority", "core"), "has_correction": bool(x.get("has_correction")),
                "source": x.get("source", "")
            } for x in tb.get("items", [])],
            "nodes": tb.get("nodes", []),
            "notes": tb.get("notes", [])
        }
        print("模板库:", len(tb.get("items", [])), "条，原文块", len(tb.get("notes", [])))

    tpl = open(os.path.join(ROOT, "src", "template.html"), encoding="utf-8").read()
    css = open(os.path.join(ROOT, "src", "style.css"), encoding="utf-8").read()
    js = {}
    for name in ("paper", "docx", "srs", "roots", "senses", "tts", "keys", "sent", "search", "text", "pdftext", "annot", "answerbank", "store", "comp_prompts", "comp", "dash", "app"):
        js[name] = safe_js(open(os.path.join(ROOT, "src", name + ".js"), encoding="utf-8").read())

    pdfjs = open(os.path.join(ROOT, "src", "vendor", "pdf.min.js"), encoding="utf-8").read()
    workerSrc = open(os.path.join(ROOT, "src", "vendor", "pdf.worker.min.js"), encoding="utf-8").read()
    workerJs = "window.__PDF_WORKER_SRC__=" + safe_js(json.dumps(workerSrc).replace("</", "<\\/")) + ";"
    pdfjs = safe_js(pdfjs)

    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = (tpl.replace("__CSS__", css)
               .replace("__DATA__", blob)
               .replace("__PAPERJS__", js["paper"])
               .replace("__DOCXJS__", js["docx"])
               .replace("__SRSJS__", js["srs"])
               .replace("__ROOTSJS__", js["roots"])
               .replace("__SENSESJS__", js["senses"])
               .replace("__TTSJS__", js["tts"])
               .replace("__KEYSJS__", js["keys"])
               .replace("__SENTJS__", js["sent"])
               .replace("__SEARCHJS__", js["search"])
               .replace("__TEXTJS__", js["text"])
               .replace("__PDFTEXT__", js["pdftext"])
               .replace("__ANNOTJS__", js["annot"])
               .replace("__ANSWERBANK__", js["answerbank"])
               .replace("__WORKERJS__", workerJs)
               .replace("__PDFJS__", pdfjs)
               .replace("__STOREJS__", js["store"])
               .replace("__COMPPROMPT__", js["comp_prompts"])
               .replace("__COMPJS__", js["comp"])
               .replace("__DASHJS__", js["dash"])
               .replace("__APPJS__", js["app"]))
    out = os.path.join(ROOT, "index.html")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)
    print("生成", out, round(len(html.encode("utf-8")) / 1024), "KB")
    print("卷:", list(papers.keys()))


if __name__ == "__main__":
    main()
