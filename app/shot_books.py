# -*- coding: utf-8 -*-
"""shot_books.py —— 多词书 / 词根快捷键的验收截图

    python shot_books.py
"""
import io
import os
import subprocess
import sys

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "docs", "证据", "v1.9-多词书"))
CHROME = [
    r"C:/Program Files/Google/Chrome/Application/chrome.exe",
    r"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
]

PRE = io.open(os.path.join(HERE, "test_books_pre.html"), encoding="utf-8").read()

MEMO = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<160;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#btn-memo').click();
  await sleep(400);
})();
</script>
"""

SRS = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<160;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#btn-memo').click();
  await sleep(300);
  document.querySelectorAll('#memo-body .memo-card')[0].querySelector('[data-memo]').click();
  await sleep(400);
  document.querySelector('[data-srs="book:hf"]').click();
  await sleep(400);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
  await sleep(300);
})();
</script>
"""

ROOT = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<160;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#btn-memo').click();
  await sleep(300);
  var tile = Array.prototype.filter.call(document.querySelectorAll('#memo-body .memo-card'), function(x){
    return /词根/.test(x.querySelector('.mc-t').textContent);
  })[0];
  tile.querySelector('[data-memo]').click();
  await sleep(400);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',code:'KeyR',bubbles:true,cancelable:true}));
  await sleep(300);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
  await sleep(300);
})();
</script>
"""


def shot(name, post, height=900):
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    html = src.replace("<body>", "<body>\n" + PRE, 1).replace("</body>", post + "\n</body>", 1)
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
           "--virtual-time-budget=15000", "--window-size=1440,%d" % height,
           "--screenshot=" + out, "file:///" + page.replace("\\", "/")]
    subprocess.call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(out, os.path.exists(out), os.path.getsize(out) if os.path.exists(out) else 0)


if __name__ == "__main__":
    shot("1-背诵中心-背单词入口.png", MEMO, 760)
    shot("2-背单词-三本词书+翻面.png", SRS, 1000)
    shot("3-词根-R去背-回车翻面.png", ROOT, 1000)
