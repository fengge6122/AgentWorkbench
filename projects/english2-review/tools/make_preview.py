# -*- coding: utf-8 -*-
"""make_preview.py —— 生成词表抽检页（单文件 HTML，无依赖，可搜索）

用法：
    python tools/make_preview.py [--top 120] [--rand 80]

抽词策略：阅读考频 Top N + 随机 M（保证多义词与低频词都能被看到），
再强制带上几个已知难例（address / matter / degree …），方便肉眼验质量。
"""
import argparse, json, os, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOCAB = os.path.join(ROOT, "_build", "out", "kaoyan_e2_vocab.json")
OUT = os.path.join(ROOT, "docs", "词表抽检-v1.0.html")

MUST = ["address", "review", "matter", "degree", "apply", "figure", "issue", "subject", "state"]

HTML = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>考研英语二词表 · 抽检</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f7f9;color:#1a1d21;font:15px/1.65 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
header{position:sticky;top:0;z-index:9;background:#fff;border-bottom:1px solid #e6e8ec;padding:16px 24px}
h1{margin:0 0 6px;font-size:17px;font-weight:650}
.meta{color:#6b7280;font-size:12.5px;line-height:1.8}
.meta b{color:#1a1d21}
#q{margin-top:12px;width:100%;max-width:420px;padding:9px 12px;border:1px solid #d8dbe1;border-radius:8px;font-size:14px;outline:none}
#q:focus{border-color:#4a6cf7;box-shadow:0 0 0 3px rgba(74,108,247,.12)}
main{max-width:1080px;margin:0 auto;padding:20px 24px 60px;display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr))}
.card{background:#fff;border:1px solid #e6e8ec;border-radius:12px;padding:16px 18px}
.top{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.w{font-size:20px;font-weight:650;letter-spacing:.2px}
.ph{color:#8b93a1;font-size:12.5px}
.badge{margin-left:auto;font-size:11.5px;color:#b45309;background:#fef3c7;border-radius:99px;padding:2px 8px;white-space:nowrap}
.badge.low{color:#6b7280;background:#f1f3f6}
.main{margin:9px 0 4px;font-size:16px;font-weight:600;color:#b91c1c}
.main .src{font-size:11px;font-weight:400;color:#9aa3b2;margin-left:6px}
.main.lowconf{color:#b45309}
.zh{color:#4b5563;font-size:13.5px;line-height:1.9}
.zh span{color:#9aa3b1}
.row{margin-top:9px;font-size:12.5px;color:#4b5563;display:flex;gap:6px;flex-wrap:wrap;align-items:baseline}
.k{color:#8b93a1;flex:0 0 34px}
.tag{background:#eef2ff;color:#3f51b5;border-radius:6px;padding:1px 7px}
.tag.g{background:#f0fdf4;color:#15803d}
.tag.r{background:#fff7ed;color:#c2410c}
.tag i.lex{display:none;margin-left:.4em;font-style:normal;opacity:.62;font-size:.92em;letter-spacing:0}
body.lex-on .tag i.lex{display:inline}
body.lex-on .tag{padding-right:9px}
.kbd{display:inline-block;border:1px solid #d8dbe1;border-bottom-width:2px;border-radius:4px;padding:0 5px;font-size:11.5px;color:#4b5563;background:#fbfcfe;font-family:ui-monospace,Consolas,monospace}
.kbd.on{background:#1a1d21;color:#fff;border-color:#1a1d21}
.ex{margin-top:10px;padding-top:9px;border-top:1px dashed #e6e8ec;font-size:13px;color:#374151}
.ex em{color:#6b7280;font-style:normal;font-size:12.5px;display:block;margin-top:3px}
.empty{padding:60px;text-align:center;color:#9aa3b2}
</style></head><body>
<header>
  <h1>考研英语(二)词表 · 抽检 <span id="n"></span></h1>
  <div class="meta">
    词表 <b>5528</b>（大纲全量）· 英语二出现过 <b>2505</b> · 高频带考频 <b>1008</b> · 主释义 <b id="mc"></b><br>
    口径：关系成员只含考研词；考频只给高频；例句只取英语二。<br>
    <span style="color:#b91c1c">红字</span>=高/中置信主释义，<span style="color:#b45309">橙字</span>=无例句推测（低置信）<br>
    按 <span class="kbd" id="jkey">J</span> 显示 / 隐藏「同根·派生·同义·形近」这些词的释义（避免信息冗余，默认关）
  </div>
  <input id="q" placeholder="搜索单词 / 中文释义，如 address、应对">
</header>
<main id="list"></main>
<script>
const DATA = __DATA__;
const LEX = __LEX__;
const SRC={exam:"真题投票",llm:"模型判定","":"义项聚类"};
const list=document.getElementById("list"), q=document.getElementById("q");
document.getElementById("n").textContent="（"+DATA.items.length+" 词）";
document.getElementById("mc").textContent=DATA.cover;
const tagOf=(w,cls)=>`<span class="tag ${cls||""}">${w}<i class="lex">${LEX[w]||""}</i></span>`;
function render(kw){
  const k=(kw||"").trim().toLowerCase();
  const its=DATA.items.filter(x=>!k||x.w.includes(k)||(x.main||"").includes(k)||x.zh.some(z=>z[1].includes(k)));
  if(!its.length){list.innerHTML='<div class="empty">没有匹配的词</div>';return;}
  list.innerHTML=its.map(x=>{
    const badge=x.f?`<span class="badge">阅读 ${x.f.e2_read} 次 · ${x.f.e2_papers} 套</span>`:`<span class="badge low">低频 · 不挂考频</span>`;
    const ex=x.ex.length?`<div class="ex">${x.ex[0][0]}<em>${x.ex[0][1]}${x.ex[0][2]?"（"+x.ex[0][2]+"）":""}</em></div>`:"";
    const row=(label,arr,cls)=>arr&&arr.length?`<div class="row"><span class="k">${label}</span>${arr.map(a=>tagOf(a,cls)).join("")}</div>`:"";
    const low=x.conf==="low"?" lowconf":"";
    return `<div class="card">
      <div class="top"><span class="w">${x.w}</span><span class="ph">${x.ph||""}</span>${badge}</div>
      <div class="main${low}">${x.main||"（无主释义）"}<span class="src">${SRC[x.src]||""}${x.conf==="low"?" · 推测":""}</span></div>
      <div class="zh">${x.zh.map(z=>`<span>${z[0]}</span> ${z[1]}`).join(" ｜ ")}</div>
      ${x.root?`<div class="row"><span class="k">词根</span><span class="tag">${x.root}${x.rm?" "+x.rm:""}</span></div>`:""}
      ${row("同根",x.fam)}${row("派生",x.der,"g")}${row("同义",x.syn)}${row("形近",x.ali,"r")}
      ${ex}
    </div>`;
  }).join("");
}
function setLex(on){
  document.body.classList.toggle("lex-on",on);
  document.getElementById("jkey").classList.toggle("on",on);
  try{ localStorage.setItem("ky_lex",on?"1":"0"); }catch(e){}
}
render("");
q.addEventListener("input",e=>render(e.target.value));
document.addEventListener("keydown",e=>{
  if(e.ctrlKey||e.metaKey||e.altKey) return;
  const t=e.target.tagName;
  if(t==="INPUT"||t==="TEXTAREA"||e.target.isContentEditable) return;
  if(e.key==="j"||e.key==="J"){ e.preventDefault(); setLex(!document.body.classList.contains("lex-on")); }
});
let saved=null; try{ saved=localStorage.getItem("ky_lex"); }catch(e){}
setLex(saved==="1");
</script></body></html>"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=120)
    ap.add_argument("--rand", type=int, default=80)
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()

    V = json.load(open(VOCAB, encoding="utf-8"))
    W = V["words"]
    hf = [(w, x) for w, x in W.items() if x["freq"]]
    hf.sort(key=lambda t: (-t[1]["freq"]["e2_read"], -t[1]["freq"]["e2_all"]))
    random.seed(11)
    pick = [w for w, _ in hf[: a.top]]
    rest = [w for w, _ in hf if w not in set(pick)]
    pick += random.sample(rest, min(a.rand, len(rest)))
    for m in MUST:
        if m in W and m not in pick:
            pick.append(m)

    items = []
    for w in pick:
        x = W[w]
        items.append({
            "w": w, "ph": x["phonetic"], "main": x["zh_main"], "src": x["main_src"],
            "conf": x["main_conf"],
            "zh": [[g.get("p", ""), "／".join(g["g"])] for g in x["zh"][:4]],
            "f": x["freq"], "tier": x["tier"],
            "root": x["root"], "rm": x["root_meaning"],
            "fam": x["family"][:8], "der": x["deriv"][:6],
            "syn": x["syn"][:6], "ali": x["alike"][:6],
            "ex": [[e["en"], e.get("zh", ""), e.get("y", "")] for e in x["ex"][:1]],
        })

    hfc = sum(1 for x in W.values() if x["freq"] and x["zh_main"])
    cover = f"{hfc}/1008"

    # 关系标签词的释义字典：只装出现过的成员，前端按 j 切换
    lex = {}
    for it in items:
        for k in ("fam", "der", "syn", "ali"):
            for m in it[k]:
                if m not in lex:
                    lex[m] = (W.get(m) or {}).get("zh_brief", "")

    data = json.dumps({"cover": cover, "items": items}, ensure_ascii=False)
    html = HTML.replace("__DATA__", data).replace(
        "__LEX__", json.dumps(lex, ensure_ascii=False))
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    open(a.out, "w", encoding="utf-8").write(html)
    print(f"写出 {a.out}  {os.path.getsize(a.out)/1024:.0f} KB  {len(items)} 词  "
          f"主释义覆盖 {cover}  标签词释义 {len(lex)} 个")


if __name__ == "__main__":
    main()
