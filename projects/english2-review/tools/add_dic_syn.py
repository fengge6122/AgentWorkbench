# -*- coding: utf-8 -*-
"""给速记池补「词典同义」题（非真题，标 src=d-dic）

背景：真题里能抽出的「脱语境也成立的词级同义」只有 47 对，一轮 20 题撑不了几轮。
补齐口径（宁可少，不要错）：
  1. 只取大纲词，两端都必须有中文释义
  2. 来自 WordNet synset（词典级同义，不是我们猜的）
  3. 题干词必须是英语二出现过（tier=e2）或高频，否则背了没用
  4. 两端中文释义不能相同到「同一词反复」的程度（去重）
  5. 已有真题对优先，同一词最多留 2 个词典同义，避免一词占满题库
"""
import json, os, collections

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "_build", "out")

d = json.load(open(os.path.join(OUT, "syn_pairs.json"), encoding="utf-8"))
pairs = d["pairs"]
have = {(x["a"], x["b"]) for x in pairs} | {(x["b"], x["a"]) for x in pairs}
V = json.load(open(os.path.join(OUT, "kaoyan_e2_vocab.json"), encoding="utf-8"))["words"]

# 候选：高频词 / 英语二出现过的词
seed = [w for w, x in V.items() if x.get("freq") or x["tier"] == "e2"]
want = set(seed)
print("候选题干词", len(seed))

cand = []
for w in seed:
    x = V[w]
    if not x.get("zh_brief"):
        continue
    for m in x["syn"][:6]:
        if m == w or (w, m) in have:
            continue
        y = V.get(m)
        if not y or not y.get("zh_brief"):
            continue
        # 两头都是常见词才值得考
        if not (y.get("freq") or y["tier"] == "e2"):
            continue
        # 中文释义必须对得上，否则会出现「账户 ↔ 故事」这种让人莫名其妙的对
        az, bz = set(x["zh_brief"]), set(y["zh_brief"])
        common = (az & bz) - set("、，；的之了和与或")
        if len(common) < 2 and not (x["zh_brief"] in y["zh_brief"] or y["zh_brief"] in x["zh_brief"]):
            continue
        # 排除派生词充当同义（accord ↔ accordance）
        if m.startswith(w) or w.startswith(m):
            continue
        if abs(len(m) - len(w)) <= 2 and m[:4] == w[:4] and len(w) >= 5:
            continue
        cand.append({
            "a": w, "b": m, "kind": "word",
            "a_zh": x["zh_brief"], "b_zh": y["zh_brief"],
            "src": "d-dic", "y": 0, "no": 0,
            "gap_src": x["ex"][0]["en"][:160] if x.get("ex") else "",
            "gap_opt": "", "psg_zh": x["ex"][0].get("zh", "")[:160] if x.get("ex") else "",
            "opt_zh": "", "note": "词典同义（非真题）", "k": 1,
        })

# 同一个词最多 1 条，按「在英语二出现过的优先 + 母词高频」
cand.sort(key=lambda p: (0 if V[p["a"]].get("freq") else 1, p["a"]))
cand = cand[:400]
per = collections.Counter()
keep = []
for p in cand:
    if per[p["a"]] >= 1:
        continue
    per[p["a"]] += 1
    keep.append(p)

print(f"候选 {len(cand)} 条 → 去重后 {len(keep)} 条，覆盖题干 {len({p['a'] for p in keep})} 词")
pairs.extend(keep)
pairs.sort(key=lambda x: (-int(x.get("y") or 0), x["a"]))
d["pairs"] = pairs
json.dump(d, open(os.path.join(OUT, "syn_pairs.json"), "w", encoding="utf-8"),
          ensure_ascii=False, indent=0)
wd = [x for x in pairs if x["kind"] == "word" and x.get("k")]
print(f"总计 {len(pairs)} 对；速记池 {len(wd)} 题"
      f"（真题 {sum(1 for x in wd if x['src'].startswith('t-'))} / 词典 {sum(1 for x in wd if x['src'] == 'd-dic')}）")
print("词典题样例：", [(x["a"], x["b"], x["a_zh"], x["b_zh"]) for x in keep[:10]])
