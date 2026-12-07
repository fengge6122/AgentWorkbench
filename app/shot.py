# -*- coding: utf-8 -*-
"""shot.py —— 生成验收截图（review 正文 / 解析+悬停预览）"""
import io
import os
import subprocess
import sys
import tempfile

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]

PRE = io.open(os.path.join(HERE, "test_ui_pre.html"), encoding="utf-8").read()

REVIEW = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<160;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#modes button[data-mode="review"]').click();
  await sleep(500);
  /* 把完形填空收起来，让 Text 1（21-25 有定位句）直接出现在第一屏 */
  var secs = document.querySelectorAll('#paper section.sec');
  for (var k = 0; k < secs.length; k++) {
    if (/完形填空/.test(secs[k].textContent.slice(0, 40))) { secs[k].remove(); break; }
  }
  await sleep(300);
  var loc = document.querySelector('#paper .mk-loc[data-locq="21"]');
  if (loc) {
    var rng = document.createRange();
    rng.selectNodeContents(loc);
    var sel = getSelection(); sel.removeAllRanges(); sel.addRange(rng);
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"u",ctrlKey:true,bubbles:true,cancelable:true}));
    await sleep(400);
  }
  await sleep(300);
})();
</script>
"""

CMP = r"""
<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<160;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#modes button[data-mode="review"]').click();
  await sleep(500);
  /* 先打开面板（选选项时会重绘正文），最后只留 Q36 那一篇 */
  window.scrollTo(0, 0);
  var loc = document.querySelector('#paper .mk-loc[data-locq="36"]');
  if (loc) loc.click();
  await sleep(450);
  var opt = document.querySelector('#cmp [data-cmpopt="D"]');
  if (opt) opt.click();
  await sleep(500);
  var q36 = document.getElementById('q-36');
  var blk = q36 ? q36.closest('.block') : null;
  var sec = q36 ? q36.closest('section.sec') : null;
  Array.prototype.forEach.call(document.querySelectorAll('#paper section.sec'), function (x) {
    if (x !== sec) x.remove();
  });
  if (sec) Array.prototype.forEach.call(sec.querySelectorAll('.block'), function (b) {
    if (b !== blk) b.remove();
  });
  window.scrollTo(0, 0);
  await sleep(500);
  window.scrollTo(0, 0);
})();
</script>
"""


def run(mode, out):
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    post = REVIEW if mode == "review" else CMP
    html = src.replace("<body>", "<body>\n" + PRE, 1).replace("</body>", post + "\n</body>", 1)
    if mode == "review":
        html = html.replace("</head>", "<style>#paper .sec:first-child{display:none!important}</style></head>", 1)
    tmp = tmpclean.mkdtemp("ky2shot")
    page = os.path.join(tmp, "s.html")
    io.open(page, "w", encoding="utf-8").write(html)
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("no chrome")
        return
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"), "--hide-scrollbars",
           "--virtual-time-budget=12000", "--window-size=1440,%d" % (1600 if mode == "review" else 1000),
           "--screenshot=" + out, "file:///" + page.replace("\\", "/")]
    subprocess.call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(out, os.path.exists(out), os.path.getsize(out) if os.path.exists(out) else 0)


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else "review",
        sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "shot.png"))
