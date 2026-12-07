# -*- coding: utf-8 -*-
"""test_ui.py —— 真浏览器验收（Chrome headless，无第三方依赖）

把 index.html 复制一份，注入 test_ui_pre.html（关掉 indexedDB、跳过首启提示）
与 test_ui_post.html（一段断言脚本），再用 --dump-dom 把结果读回来。

    python test_ui.py            # 跑全部断言
    python test_ui.py --keep     # 保留临时 html，方便手动在浏览器里看

覆盖：批注收起后能再展开 / 全源搜索切数据源不收起面板 / 错题聚类与重刷条不露答案。
"""
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import html as H

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]


def build_html():
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    pre = io.open(os.path.join(HERE, "test_ui_pre.html"), encoding="utf-8").read()
    post = io.open(os.path.join(HERE, "test_ui_post.html"), encoding="utf-8").read()
    assert "<body>" in src, "index.html 结构变了：找不到 <body>"
    return src.replace("<body>", "<body>\n" + pre, 1).replace("</body>", post + "\n</body>", 1)


def main():
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome，跳过真浏览器验收")
        return 2

    tmp = tmpclean.mkdtemp("ky2ui")
    page = os.path.join(tmp, "t.html")
    prof = os.path.join(tmp, "prof")
    dom = os.path.join(tmp, "dom.html")
    io.open(page, "w", encoding="utf-8").write(build_html())

    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + prof, "--virtual-time-budget=25000",
           "--window-size=1440,900", "--dump-dom", "file:///" + page.replace("\\", "/")]
    with io.open(dom, "w", encoding="utf-8") as f:
        subprocess.call(cmd, stdout=f, stderr=subprocess.DEVNULL)

    out = io.open(dom, encoding="utf-8", errors="replace").read()
    m = re.search(r'data-result="(.*?)"', out, re.S)
    if not m:
        print("没有拿到测试结果（页面可能没跑起来）")
        print(out[-800:])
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
    if not fails:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)
    else:
        print("临时目录：" + tmp)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
