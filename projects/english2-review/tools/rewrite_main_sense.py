# -*- coding: utf-8 -*-
"""rewrite_main_sense.py —— 给高频词定「英语二语境主释义」，并把该义项排到释义首位

为什么需要它：
    ECDICT 的释义顺序是词典顺序，不是考试顺序。`address` 首屏是「住址、演说」，
    但英语二真题里考的是「应对/解决」。词卡第一眼必须是对的那个义项。

两条来源，按可靠性排序：
    1) exam   —— 真题例句自带的「本句释义」(exam_sentences.json 的 s 字段) 投票。
                 英语二权重 3、英语一权重 1。数据驱动，零成本，可复现。
    2) llm    —— DeepSeek 读「单词 + 候选义项 + 英语二原句&译文」后判定。
                 只用于 exam 覆盖不到的词，带磁盘缓存，可反复重跑。

用法：
    python tools/rewrite_main_sense.py --source exam          # 免费，先跑这个
    DS_KEY=sk-xxx python tools/rewrite_main_sense.py --source llm --limit 20
    DS_KEY=sk-xxx python tools/rewrite_main_sense.py --source llm --workers 4

输出：_build/out/main_sense.json
    {"address": {"main": ["应对"], "src": "llm", "why": "..."}}
"""
import argparse, json, os, re, sys, time, urllib.request, urllib.error
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_build", "out")
VOCAB = os.path.join(OUT, "kaoyan_e2_vocab.json")
EXAM = os.path.join(OUT, "exam_sentences.json")
TARGET = os.path.join(OUT, "main_sense.json")
CACHE = os.path.join(OUT, "msense_cache")

KEY = os.environ.get("DS_KEY", "").strip() or os.environ.get("DEEPSEEK_API_KEY", "").strip()
BASE = "https://api.deepseek.com/chat/completions"
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # 不走系统代理

SYS = (
    "你是考研英语(二)词汇编辑。用户给出：单词、词典候选义项（带编号）、该词在英语二真题里的原句与中文译文。"
    "请判断在考研阅读语境下，学习者最该先记住哪个义项。规则：\n"
    "1. 只能从候选义项里选，选 1-2 个，按重要性排序；\n"
    "2. 有真题原句时，必须与原句用法一致，不要按词典顺序选；\n"
    "3. 没有原句时，按考研英语(二)阅读最高频的用法选：优先抽象义、常见搭配义"
    "（如 matter = 事情/问题，well = 好/以及 as well as，address = 应对/解决），"
    "避免具体实物义、专业义和生僻义（如 matter 的「物质」、well 的「井」）；\n"
    "4. brief 用不超过 6 个汉字概括主释义（可以是义项原文，也可以是更贴切的短词）；\n"
    "5. 若原句用法在候选义项里确实找不到对应，main 返回空数组，并在 why 里说明。\n"
    '只输出 JSON：{"main":[2],"brief":"应对","why":"原句中 address 作动词，意为应对危机"}'
)


# ---------------- 来源 1：真题本句释义投票 ----------------
def _glosses(item):
    """只取真正的词典义项。带 src 的是上一轮由本脚本插入的真题义项，
    如果也算进来，就会自我验证（施加 → 插进词典 → 下轮被认为『词典里有』）。"""
    return [x for g in item.get("zh", []) if not g.get("src") for x in g["g"]]


def _hit_gloss(lab, glosses):
    for g in glosses:
        if lab and (lab in g or g in lab):
            return True
    return False


def from_exam(vocab, exam):
    """投票结果必须能与词典义项对上，或有多句支持，否则不采纳——
    单句孤证会把 apply 带偏成「施加」（词典里根本没有这个义项）。"""
    out = {}
    for w, x in vocab.items():
        if not x.get("freq"):
            continue
        score, seen = defaultdict(int), defaultdict(int)
        first_seen = {}
        for s in exam.get(w, []) or []:
            lab = (s.get("s") or "").strip()
            if not lab or len(lab) > 6:
                continue
            wt = 3 if s.get("p") == "英语二" else 1
            score[lab] += wt
            seen[lab] += 1
            first_seen.setdefault(lab, (0 if s.get("p") == "英语二" else 1, -int(s.get("y") or 0)))
        if not score:
            continue
        gl = _glosses(x)
        ranked = sorted(score.items(), key=lambda kv: (-kv[1], first_seen[kv[0]]))
        keep = [lab for lab, wt in ranked
                if wt >= 2 and (_hit_gloss(lab, gl) or seen[lab] >= 2)]
        if not keep:
            continue          # 孤证且对不上词典 → 不采纳，交给 LLM / sense_map
        out[w] = {"main": keep[:2], "src": "exam", "conf": "high",
                  "why": f"真题本句释义投票 {dict(ranked[:3])}"}
    return out


# ---------------- 来源 2：LLM 判定 ----------------
def call_llm(word, item, timeout=90):
    items = [(g.get("p", ""), s) for g in item.get("zh", []) for s in g["g"]]
    if not items:
        return None
    shown = [f"{p}{s}" for p, s in items]
    exs = [e for e in (item.get("ex") or []) if e.get("en")]
    ex_txt = "\n".join(f"- {e['en']}\n  译文：{e.get('zh','')}" for e in exs[:2]) or "（无真题例句）"
    user = (
        f"单词：{word}\n"
        f"候选义项：\n" + "\n".join(f"{i+1}. {g}" for i, g in enumerate(shown)) + "\n"
        f"英语二真题原句：\n{ex_txt}\n"
        f"已有简释：{item.get('zh_brief','')}"
    )
    body = json.dumps({
        "model": "deepseek-chat",
        "messages": [{"role": "system", "content": SYS}, {"role": "user", "content": user}],
        "temperature": 0,
        "max_tokens": 200,
        "response_format": {"type": "json_object"},
    }).encode()
    req = urllib.request.Request(BASE, data=body, headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + KEY})
    with _opener.open(req, timeout=timeout) as r:
        d = json.loads(r.read())
    txt = d["choices"][0]["message"]["content"].strip()
    j = json.loads(txt)
    idx = [i for i in (j.get("main") or []) if isinstance(i, int) and 1 <= i <= len(items)]
    mains = [items[i - 1][1] for i in idx]           # 只存干净的中文义项
    return {"main": mains, "idx": idx, "src": "llm",
            "conf": "high" if exs else "low",      # 有真题例句才算高置信
            "why": j.get("why", ""), "brief": (j.get("brief") or "").strip()}


def from_llm(vocab, todo, workers):
    os.makedirs(CACHE, exist_ok=True)
    done, out = 0, {}

    def work(w):
        cp = os.path.join(CACHE, w + ".json")
        if os.path.exists(cp):
            try:
                return w, json.load(open(cp, encoding="utf-8"))
            except Exception:
                pass
        for attempt in range(3):
            try:
                r = call_llm(w, vocab[w])
                if r:
                    json.dump(r, open(cp, "w", encoding="utf-8"), ensure_ascii=False)
                return w, r
            except urllib.error.HTTPError as e:
                body = e.read()[:200]
                print(f"  [HTTP {e.code}] {w} {body!r}")
                if e.code in (401, 402, 403):
                    raise SystemExit("鉴权/余额失败，停止。")
                time.sleep(2 + attempt * 3)
            except Exception as e:
                print(f"  [err] {w} {e!r}"[:160])
                time.sleep(2 + attempt * 3)
        return w, None

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for w, r in ex.map(work, todo):
            done += 1
            if r:
                out[w] = r
            if done % 50 == 0:
                print(f"  ... {done}/{len(todo)}")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=["exam", "llm", "auto"], default="exam")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--redo-low", action="store_true",
                    help="重跑置信度低的词（无真题例句时 LLM 只能靠常识猜）")
    ap.add_argument("--only-missing", action="store_true",
                    help="跳过已有主释义（sense_map 层已覆盖的词），只补真缺口")
    ap.add_argument("--out", default=TARGET)
    a = ap.parse_args()

    vocab = json.load(open(VOCAB, encoding="utf-8"))["words"]
    exam = json.load(open(EXAM, encoding="utf-8"))
    hf = [w for w, x in vocab.items() if x.get("freq")]
    print(f"高频词 {len(hf)}")

    res = {}
    if a.source == "llm" and os.path.exists(a.out):
        res = json.load(open(a.out, encoding="utf-8"))   # 续跑：跳过已有结果
        print(f"已有结果 {len(res)} 词，本次只跑缺口")
    if a.source in ("exam", "auto"):
        res = from_exam(vocab, exam)
        print(f"exam 来源命中 {len(res)} 词 ({len(res)/len(hf)*100:.1f}%)")

    if a.source in ("llm", "auto"):
        todo = [w for w in hf if w not in res]
        if a.redo_low:
            todo = [w for w in hf if (res.get(w) or {}).get("conf") == "low"]
            for w in todo:                      # 强制重问，不吃旧缓存
                cp = os.path.join(CACHE, w + ".json")
                if os.path.exists(cp):
                    os.remove(cp)
        if a.only_missing:
            todo = [w for w in todo if not vocab[w].get("zh_main")]
        if a.limit:
            todo = todo[: a.limit]
        if not KEY:
            print("缺少 DS_KEY / DEEPSEEK_API_KEY，跳过 LLM 部分")
        elif not todo:
            print("没有待 LLM 处理的词")
        else:
            print(f"LLM 待处理 {len(todo)} 词")
            got = from_llm(vocab, todo, a.workers)
            print(f"LLM 返回 {len(got)} 词")
            res.update(got)

    if os.path.exists(a.out) and a.source == "llm":
        old = json.load(open(a.out, encoding="utf-8"))
        old.update(res)
        res = old

    json.dump(res, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, sort_keys=True)
    print(f"写出 {a.out}：{len(res)} 词 / 高频 {len(hf)}（{len(res)/len(hf)*100:.1f}%）")
    for w in ["address", "figure", "issue", "review", "sustain"]:
        if w in res:
            print(f"  {w}: {res[w]['main']} ({res[w]['src']})")


if __name__ == "__main__":
    main()
