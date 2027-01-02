# -*- coding: utf-8 -*-
"""把懒笔记的「本句释义」用 DeepSeek 归并成义项簇，再按「同义项只留最新年份一句」压缩。

输入：_build/sentences_raw.json      （1199 词 × 14868 句，抓取阶段产物）
输出：_build/out/sense_map.json      （词 -> [{label, idx}]，可复现，不重跑）
      _build/out/exam_sentences.json （词 -> [最多 6 条精选例句]，供 build.py 内联）

用法：
  DS_KEY=sk-xxx python tools/cluster_senses.py            # 全量（约 900 次调用、20 分钟、1 元左右）
  DS_KEY=sk-xxx python tools/cluster_senses.py --only 5   # 只跑前 5 个词（试跑）
  DS_KEY=sk-xxx python tools/cluster_senses.py --dry      # 不调 API，用规则表（免费）
规则表兜底：无 DS_KEY、或某词调用失败时自动使用，保证永远有产出。
"""
import json, os, re, sys, time, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # 复盘系统/
RAW = os.path.join(ROOT, "_build", "sentences_raw.json")
OUT_DIR = os.path.join(ROOT, "_build", "out")
CACHE = os.path.join(OUT_DIR, "ds_cache")
SENSE_MAP = os.path.join(OUT_DIR, "sense_map.json")
OUT = os.path.join(OUT_DIR, "exam_sentences.json")

KEY = os.environ.get("DS_KEY", "").strip()
BASE = "https://api.deepseek.com/chat/completions"
MAX_CLUSTERS = 6          # 每词最多保留几个义项（防止个别词爆炸）
WORKERS = 4               # 并发；DeepSeek 允许，但别太猛

SYS = ("你是考研英语词汇编辑。用户给出一个单词和它在真题句子里的汉语释义（本句释义）列表。"
       "把这些释义按词义归并成 2-4 组：词性不同或意思明显不同才分组；"
       "近义、同义，或只是加了“了/着/的/受/被/受到”“将/会/将要”这类变体的，必须合并成一组。"
       "每组给一个不超过 4 字的中文标签。只输出 JSON："
       '{"groups":[{"label":"发布","idx":[0,2]}]}。idx 必须覆盖所有输入下标且不重复。')


# ---------------- 规则表兜底 ----------------
_SUFFIX = re.compile(r"(了|着|过|地|的)$")
_PREFIX = re.compile(r"^(受|被|受到|遭到|遭受)")
_SYN = {
    "将会": "将", "将要": "将", "会": "将", "就会": "将", "已经": "将",
    "发布": "发布", "发表": "发布", "出版": "发布", "发行": "发布",
    "弄清楚": "弄清", "找出": "弄清", "查明": "弄清", "搞清": "弄清",
    "上升": "上升", "增长": "上升", "提高": "上升",
}


def rule_label(s):
    s = (s or "").strip()
    s = _PREFIX.sub("", s)
    while _SUFFIX.search(s) and len(s) > 1:
        s = _SUFFIX.sub("", s)
    return _SYN.get(s, s)


def rule_groups(senses):
    groups = []
    for i, (s, p) in enumerate(senses):
        lab = rule_label(s) or p or "其他"
        for g in groups:
            if g["label"] == lab:
                g["idx"].append(i)
                break
        else:
            groups.append({"label": lab, "idx": [i]})
    return merge_same_pos(groups, senses)


def merge_same_pos(groups, senses):
    """把词性相同、标签互为前缀的组再并一次（发布/发布了 这类规则救不回来的）"""
    out = []
    for g in groups:
        hit = None
        for o in out:
            a, b = o["label"], g["label"]
            if a == b or a.startswith(b) or b.startswith(a):
                hit = o
                break
        if hit:
            hit["idx"].extend(g["idx"])
        else:
            out.append(dict(g))
    return out


# ---------------- DeepSeek ----------------
def ds_groups(word, senses):
    usr = json.dumps({"word": word,
                      "senses": [{"i": i, "s": s, "p": p} for i, (s, p) in enumerate(senses)]},
                     ensure_ascii=False)
    body = json.dumps({"model": "deepseek-chat",
                       "messages": [{"role": "system", "content": SYS}, {"role": "user", "content": usr}],
                       "temperature": 0.1, "max_tokens": 400,
                       "response_format": {"type": "json_object"}}).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    r = json.load(urllib.request.urlopen(req, timeout=60))
    txt = r["choices"][0]["message"]["content"]
    usage = r.get("usage", {})
    return json.loads(txt), usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0), txt


def valid(groups, n):
    if not isinstance(groups, list) or not groups:
        return False
    seen = []
    for g in groups:
        if not isinstance(g, dict) or not isinstance(g.get("idx"), list) or not g["idx"]:
            return False
        for i in g["idx"]:
            if not isinstance(i, int) or i < 0 or i >= n or i in seen:
                return False
            seen.append(i)
        g["label"] = str(g.get("label") or "").strip()[:6] or "其他"
    return len(seen) == n


def cluster(word, senses):
    """返回 (groups, source) —— source: ds / rule / cache"""
    cp = os.path.join(CACHE, word + ".json")
    if os.path.exists(cp):
        try:
            d = json.load(open(cp, encoding="utf-8"))
            if valid(d.get("groups"), len(senses)):
                return d["groups"], "cache"
        except Exception:
            pass
    if KEY and len(senses) > 1:
        for attempt in range(2):
            try:
                g, pi, po, raw = ds_groups(word, senses)
                TOK[0] += pi
                TOK[1] += po
                grp = g.get("groups")
                if valid(grp, len(senses)):
                    json.dump({"groups": grp, "src": "ds", "tokens": [pi, po], "raw": raw},
                              open(cp, "w", encoding="utf-8"), ensure_ascii=False)
                    return grp, "ds"
            except Exception as e:
                if attempt == 1:
                    ERR.append("%s: %s" % (word, str(e)[:90]))
                time.sleep(1.2)
    grp = rule_groups(senses)
    return grp, "rule"


# ---------------- 选句 ----------------
def norm_sent(s):
    return re.sub(r"[\s\"'“”‘’—–\-,.;:!?()]+", "", (s or "").lower())


def pick_one(sents):
    """同义项里挑一句：原文优先（题干/选项仅兜底）→ 年份最新"""
    def is_body(x):
        return ("题干" not in (x.get("loc") or "")) and ("选项" not in (x.get("loc") or ""))
    bodies = [x for x in sents if is_body(x)]
    pool = bodies or sents
    pool = sorted(pool, key=lambda x: (-int(x.get("y") or 0), 0 if x.get("p") == "英语二" else 1))
    return pool[0] if pool else None


def build_word(word, sents):
    # 按出现顺序收集不同释义
    senses, per = [], []
    for x in sents:
        k = (x.get("s") or "", x.get("pos") or "")
        if k not in senses:
            senses.append(k)
            per.append([])
        per[senses.index(k)].append(x)

    groups, src = cluster(word, senses)
    groups = sorted(groups, key=lambda g: -len(g["idx"]))[:MAX_CLUSTERS]

    picked = []
    for g in groups:
        cand = []
        for i in g["idx"]:
            if 0 <= i < len(per):
                cand.extend(per[i])
        one = pick_one(cand)
        if one:
            picked.append({"label": g["label"], "sent": one})

    # 义项排序：英语二 > 英语一 > 未分卷，同年份新→旧
    def rank(x):
        p = x["sent"].get("p") or ""
        return (0 if p == "英语二" else (1 if p == "英语一" else 2), -int(x["sent"].get("y") or 0))
    picked.sort(key=rank)

    # 同一句只出现一次
    out, seen = [], set()
    for it in picked:
        s = it["sent"]
        k = norm_sent(s.get("en"))
        if k in seen:
            continue
        seen.add(k)
        out.append({"y": s.get("y") or "", "p": s.get("p") or "", "m": s.get("m") or "",
                    "en": s.get("en") or "", "zh": s.get("zh") or "",
                    "s": it["label"], "pos": s.get("pos") or ""})
    return out, src


TOK = [0, 0]
ERR = []
LOCK = threading.Lock()


def main():
    os.makedirs(CACHE, exist_ok=True)
    raw = json.load(open(RAW, encoding="utf-8"))
    words = list(raw.keys())
    only = 0
    if "--only" in sys.argv:
        i = sys.argv.index("--only")
        only = int(sys.argv[i + 1]) if len(sys.argv) > i + 1 and sys.argv[i + 1].isdigit() else 5
    if only:
        words = words[:only]

    t0 = time.time()
    done = [0]

    def job(w):
        try:
            res, src = build_word(w, raw[w])
        except Exception as e:
            ERR.append("%s: build %s" % (w, str(e)[:80]))
            return w, [], "err"
        with LOCK:
            done[0] += 1
            if done[0] % 50 == 0:
                print("  %d/%d  %ds  tok %d/%d" % (done[0], len(words), time.time() - t0, TOK[0], TOK[1]), flush=True)
        return w, res, src

    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        results = list(ex.map(job, words))

    data = {w: r for w, r, _ in results if r}
    srcs = {}
    for w, r, s in results:
        srcs[s] = srcs.get(s, 0) + 1

    json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    smap = {}
    for f in os.listdir(CACHE):
        if f.endswith(".json"):
            w = f[:-5]
            try:
                smap[w] = json.load(open(os.path.join(CACHE, f), encoding="utf-8")).get("groups", [])
            except Exception:
                pass
    json.dump(smap, open(SENSE_MAP, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

    size = os.path.getsize(OUT) / 1048576
    print("\n词数", len(data), "句数", sum(len(v) for v in data.values()),
          "体积 %.2f MB" % size, "来源", srcs, "耗时 %ds" % (time.time() - t0))
    print("tokens in/out: %d / %d（约 %.2f 元）" % (TOK[0], TOK[1], TOK[0] / 1e6 * 2 + TOK[1] / 1e6 * 8))
    if ERR:
        print("失败 %d 条，前 5 条：" % len(ERR))
        for e in ERR[:5]:
            print("  ", e)


if __name__ == "__main__":
    main()
