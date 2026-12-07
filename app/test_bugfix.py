# -*- coding: utf-8 -*-
"""test_bugfix.py —— 本轮 bug 修复的真浏览器验收

    python test_bugfix.py           # 跑断言
"""
import html as H
import io
import json
import os
import re
import subprocess
import sys
import tempfile

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]


def build_html():
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    pre = io.open(os.path.join(HERE, "test_bugfix_pre.html"), encoding="utf-8").read()
    post = io.open(os.path.join(HERE, "test_bugfix_post.html"), encoding="utf-8").read()
    assert "<body>" in src, "index.html 结构变了：找不到 <body>"
    return src.replace("<body>", "<body>\n" + pre, 1).replace("</body>", post + "\n</body>", 1)


def main():
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome，跳过")
        return 2
    tmp = tmpclean.mkdtemp("ky2fix")
    page = os.path.join(tmp, "t.html")
    io.open(page, "w", encoding="utf-8").write(build_html())
    dom = os.path.join(tmp, "dom.html")
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"), "--virtual-time-budget=30000",
           "--window-size=1440,900", "--dump-dom", "file:///" + page.replace("\\", "/")]
    with io.open(dom, "w", encoding="utf-8") as f:
        subprocess.call(cmd, stdout=f, stderr=subprocess.DEVNULL)
    out = io.open(dom, encoding="utf-8", errors="replace").read()
    m = re.search(r'data-result="(.*?)"', out, re.S)
    if not m:
        print("没有拿到测试结果（页面可能没跑起来）")
        print(out[-600:])
        return 1
    d = json.loads(H.unescape(m.group(1)))
    fails = 0
    for line in d["t"]:
        print("  " + ("✓ " if line.startswith("OK") else "✗ ") + line[4:])
        if line.startswith("NG"):
            fails += 1
    if d.get("errs"):
        print("  JS 错误：" + " | ".join(d["errs"]))
    print("\n%s  %d 项，失败 %d 项" % ("✅ 全部通过" if not fails else "❌ 有失败", len(d["t"]), fails))
    if fails:
        print("临时目录：" + tmp)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
