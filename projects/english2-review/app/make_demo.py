# -*- coding: utf-8 -*-
"""生成无头截图用临时页（不进交付物）"""
import os, json

ROOT = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
seed = json.load(open(os.path.join(os.path.dirname(ROOT), "_build", "seed.json"), encoding="utf-8"))

pid = seed["paper"]["sections"][1]["texts"][0]["paragraphs"][0]["id"]
seed["vocab"] = [{
    "id": "v1", "headword": "shutting down", "paraId": pid, "start": 0, "end": 14,
    "gloss": [{"zh": "突然停办"}], "cefr": "B2", "freq": 12,
    "url": "https://english-exam.lazynote.cn/kaoyan/words/shutting-down/?f=p",
    "source": "bank", "verified": True, "at": "2026-11-22", "example": pid
}]

CASES = {
    # 复盘→做题 切换后，绿色定位高亮必须消失
    "do": "var b=document.querySelector('[data-mode=\"review\"]');if(b)b.click();"
          "var d=document.querySelector('[data-mode=\"do\"]');if(d)d.click();",
    # 解析面板
    "ana": "var b=document.querySelector('[data-mode=\"review\"]');if(b)b.click();"
           "var a=document.querySelector('[data-ana=\"24\"]');if(a)a.click();",
    # 词卡
    "voc": "var b=document.querySelector('[data-mode=\"review\"]');if(b)b.click();"
           "var a=document.querySelector('[data-vocab=\"0\"]');if(a)a.click();",
    # 单篇练习：Text 4
    "one": "var sel=document.getElementById('scope');"
           "var o=Array.from(sel.options).find(function(x){return x.label==='Text 4'||x.text==='Text 4';});"
           "if(o){sel.value=o.value;sel.dispatchEvent(new Event('change',{bubbles:true}));}",
    # 复盘侧栏（含间隔复习面板）
    "side": "var b=document.querySelector('[data-mode=\"review\"]');if(b)b.click();",
    # 历史记录
    "hist": "var a=document.getElementById('btn-hist');if(a)a.click();",
}

for name, code in CASES.items():
    obj = dict(seed)
    obj["mode"] = "check"
    payload = json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")
    head = "<script>try{localStorage.setItem('ky2:p:2026-english-two'," + json.dumps(payload) + ");}catch(e){}</script>"
    tail = "<script>window.addEventListener('load',function(){try{" + code + "}catch(e){document.title=e.message;}});</script>"
    html = src.replace("<script>window.__KY__ =", head + "<script>window.__KY__ =")
    i = html.rfind("</body>")
    html = html[:i] + tail + html[i:]
    out = os.path.join(ROOT, "_demo_%s.html" % name)
    open(out, "w", encoding="utf-8").write(html)
    print("生成", out, round(len(html.encode()) / 1024), "KB")
