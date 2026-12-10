# -*- coding: utf-8 -*-
"""shot_senses.py —— 义项模块 v1.12 的验收截图

    python shot_senses.py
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

HEAD = r"""
<script>
function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
async function boot(){
  for (var i=0;i<200;i++){ if(window.__booted) break; await sleep(50); }
  document.querySelector('#btn-memo').click();
  await sleep(400);
}
function tileOf(re){
  return Array.prototype.filter.call(document.querySelectorAll('#memo-body .memo-card'), function(x){
    return re.test((x.querySelector('.mc-t')||{}).textContent||'');
  })[0];
}
</script>
"""

MEMO = HEAD + r"""
<script>
(async function(){
  await boot();
})();
</script>
"""

LIST = HEAD + r"""
<script>
(async function(){
  await boot();
  tileOf(/^义项/).querySelector('[data-memo]').click();
  await sleep(500);
})();
</script>
"""

DETAIL = HEAD + r"""
<script>
(async function(){
  await boot();
  tileOf(/^义项/).querySelector('[data-memo]').click();
  await sleep(400);
  var card = Array.prototype.filter.call(document.querySelectorAll('#sn-body .sn-card'), function(x){
    return /^account/.test(x.textContent);
  })[0];
  card.click();
  await sleep(400);
})();
</script>
"""

QUIZ = HEAD + r"""
<script>
(async function(){
  await boot();
  tileOf(/^义项/).querySelector('[data-memo]').click();
  await sleep(400);
  document.querySelector('#sens [data-sens="tab:quiz"]').click();
  await sleep(300);
  document.querySelector('#sens [data-sens="qstart"]').click();
  await sleep(400);
  document.querySelectorAll('#sn-body .sn-opt')[1].click();
  await sleep(400);
})();
</script>
"""

CARD = HEAD + r"""
<script>
(async function(){
  await boot();
  tileOf(/^义项/).querySelector('[data-memo]').click();
  await sleep(400);
  document.querySelector('#sens [data-sens="tab:card"]').click();
  await sleep(300);
  document.querySelector('#sens [data-sens="cstart"]').click();
  await sleep(400);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
  await sleep(400);
})();
</script>
"""


def shot(name, post, height=1000):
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
    shot("1-背诵中心-五个入口.png", MEMO, 820)
    shot("2-义项列表-按词性分组.png", LIST, 1100)
    shot("3-义项详情-account-六义项+触发.png", DETAIL, 1200)
    shot("4-搭配练习-四选一+反馈.png", QUIZ, 1000)
    shot("5-背诵卡-背面-为什么.png", CARD, 1000)
