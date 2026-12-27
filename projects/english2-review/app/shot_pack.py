# -*- coding: utf-8 -*-
"""shot_pack.py —— 「模板库 → 打包 md」的验收截图

    python shot_pack.py

用真实 study.json 里的模板库（含已确认 / 待校对 / 已剔除三种状态）灌进 localStorage，
比测试用的空库更接近实际界面。
"""
import io
import json
import os
import subprocess

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "docs", "证据", "v1.10-一键打包md"))
CHROME = [
    r"C:/Program Files/Google/Chrome/Application/chrome.exe",
    r"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
]


def pre_html():
    comp = json.load(io.open(os.path.join(HERE, "data", "study.json"), encoding="utf-8"))["comp"]
    return ("<script>try{localStorage.setItem('ky2:comp'," +
            json.dumps(json.dumps(comp, ensure_ascii=False)) +
            ");localStorage.setItem('ky2:askedDir','1');}catch(e){}"
            "try{Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true});}"
            "catch(e){}</script>")


OPEN_TPL = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<200;i++){ if(window.__booted) break; await sleep(50); }
  if (window.KY && window.KY.comp) window.KY.comp.open();
  await sleep(300);
  var more = document.querySelector('#comp [data-c="more"]');
  if (more) more.click();
  await sleep(200);
  var tpl = document.querySelector('#comp [data-c="tpl"]');
  if (tpl) tpl.click();
  await sleep(400);
})();
</script>
"""


def shot(name, width, height):
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    html = src.replace("<body>", "<body>\n" + pre_html(), 1).replace("</body>", OPEN_TPL + "\n</body>", 1)
    tmp = tmpclean.mkdtemp("ky2shot")
    page = os.path.join(tmp, "s.html")
    io.open(page, "w", encoding="utf-8").write(html)
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("no chrome")
        return
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, name)
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"), "--hide-scrollbars",
           "--virtual-time-budget=15000", "--window-size=%d,%d" % (width, height),
           "--screenshot=" + out, "file:///" + page.replace("\\", "/")]
    subprocess.call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(out, os.path.exists(out), os.path.getsize(out) if os.path.exists(out) else 0)


if __name__ == "__main__":
    shot("1-模板库-头部按钮.png", 1440, 900)
    shot("2-模板库-手机宽度.png", 390, 844)
