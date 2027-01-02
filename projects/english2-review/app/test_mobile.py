# -*- coding: utf-8 -*-
"""test_mobile.py —— 手机端布局检查（390×844）

为什么不能在 390 宽的窗口里直接跑：Windows 上 headless Chrome 会把窗口宽度夹到
约 491 DIP，那样量出来的布局不是手机布局。所以这里做成两层：

    t.html（父页，放断言）  →  iframe 390×844  →  inner.html（应用本体）

父页要读 iframe 里的 DOM，所以必须带 --allow-file-access-from-files。

    python app/test_mobile.py
    python app/test_mobile.py --keep     # 保留临时目录，方便打开看
"""
import html as H
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]


def main():
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome，跳过手机端检查")
        return 2
    if not os.path.exists(os.path.join(HERE, "index.html")):
        print("没有 index.html，先跑 python app/build.py")
        return 2

    tmp = tmpclean.mkdtemp("ky2mob")
    pre = io.open(os.path.join(HERE, "test_ui_pre.html"), encoding="utf-8").read()
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    inner = src.replace("<body>", "<body>\n" + pre, 1)
    io.open(os.path.join(tmp, "inner.html"), "w", encoding="utf-8").write(inner)

    post = io.open(os.path.join(HERE, "test_mobile_post.html"), encoding="utf-8").read()
    page = os.path.join(tmp, "t.html")
    io.open(page, "w", encoding="utf-8").write(
        "<!doctype html><html><head><meta charset='utf-8'></head><body>" + post + "</body></html>")

    dom = os.path.join(tmp, "dom.html")
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"),
           "--virtual-time-budget=40000", "--allow-file-access-from-files",
           "--window-size=520,900", "--dump-dom",
           "file:///" + page.replace("\\", "/")]
    with io.open(dom, "w", encoding="utf-8") as f:
        subprocess.call(cmd, stdout=f, stderr=subprocess.DEVNULL)

    out = io.open(dom, encoding="utf-8", errors="replace").read()
    m = re.search(r'data-result="(.*?)"', out, re.S)
    if not m:
        print("没有拿到测试结果（页面可能没跑起来）")
        print(out[-1200:])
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
    if "--keep" in sys.argv:
        print("临时目录：" + tmp)
    else:
        shutil.rmtree(tmp, ignore_errors=True)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
