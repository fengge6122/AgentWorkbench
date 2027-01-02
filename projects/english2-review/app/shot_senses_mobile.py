# -*- coding: utf-8 -*-
"""shot_senses_mobile.py —— 义项模块的手机截图（390×844）

Windows headless 会把窗口夹到 ~491 宽，所以用 iframe 逼出真的 390 布局。

    python shot_senses_mobile.py
"""
import io
import os
import subprocess

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "docs", "证据", "v1.12-义项"))
CHROME = [
    r"C:/Program Files/Google/Chrome/Application/chrome.exe",
    r"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
]

PRE = io.open(os.path.join(HERE, "test_senses_pre.html"), encoding="utf-8").read()

PARENT = """<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#e9e4d9;}
iframe{position:absolute;left:0;top:0;width:390px;height:844px;border:0;background:#fffdf9;}
</style></head><body><iframe src="inner.html"></iframe></body></html>"""


def boot_then(extra):
    return r"""
<script>
function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
async function boot(){
  for (var i=0;i<200;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#btn-memo').click(); await sleep(400);
  var t=Array.prototype.filter.call(document.querySelectorAll('#memo-body .memo-card'),function(x){
    return /^义项/.test((x.querySelector('.mc-t')||{}).textContent||'');})[0];
  t.querySelector('[data-memo]').click(); await sleep(450);
""" + extra + r"""
}
boot();
</script>
"""

LIST = boot_then("")

DETAIL = boot_then(r"""
  var c=Array.prototype.filter.call(document.querySelectorAll('#sn-body .sn-card'),function(x){
    return /^account/.test(x.textContent);})[0];
  c.click(); await sleep(400);
""")

QUIZ = boot_then(r"""
  document.querySelector('#sens [data-sens="tab:quiz"]').click(); await sleep(300);
  document.querySelector('#sens [data-sens="qstart"]').click(); await sleep(400);
  document.querySelectorAll('#sn-body .sn-opt')[1].click(); await sleep(400);
""")


def shot(name, post):
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    html = src.replace("<body>", "<body>\n" + PRE, 1).replace("</body>", post + "\n</body>", 1)
    tmp = tmpclean.mkdtemp("ky2shot")
    io.open(os.path.join(tmp, "inner.html"), "w", encoding="utf-8").write(html)
    io.open(os.path.join(tmp, "outer.html"), "w", encoding="utf-8").write(PARENT)
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("no chrome")
        return
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, name)
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--allow-file-access-from-files", "--hide-scrollbars",
           "--user-data-dir=" + os.path.join(tmp, "prof"),
           "--virtual-time-budget=18000", "--window-size=400,860",
           "--screenshot=" + out,
           "file:///" + os.path.join(tmp, "outer.html").replace("\\", "/")]
    subprocess.call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(out, os.path.exists(out), os.path.getsize(out) if os.path.exists(out) else 0)


if __name__ == "__main__":
    shot("6-手机-义项列表.png", LIST)
    shot("7-手机-义项详情.png", DETAIL)
    shot("8-手机-搭配练习.png", QUIZ)
