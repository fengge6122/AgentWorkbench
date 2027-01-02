# -*- coding: utf-8 -*-
"""test_comp.py —— 作文训练 V1.0 真浏览器验收（无第三方依赖）

做法与 test_ui.py 一致：把 index.html 复制一份，注入 test_ui_pre.html（关 indexedDB、
跳过首启提示）与 test_comp_post.html（断言脚本），用 Chrome --dump-dom 把结果读回来。

    python app/test_comp.py           # V1.0 断言（56 项）
    python app/test_comp.py --ai      # V1.1 AI 批改断言（用 fetch 桩，不联网）
    python app/test_comp.py --tpl     # V1.2 模板库与默写断言
    python app/test_comp.py --v4      # V1.7 目录树 / 返回栈 / 缩进 / 搜索中文
    python app/test_comp.py --v5      # V1.7 替换词组 / 报告编辑 / 提示词中心
    python app/test_comp.py --v11     # V1.11 批1：清空/快捷键/删候选/原句开关/图意/组头
    python app/test_comp.py --v11b    # V1.11 批2：校对屏版式 + 为什么错
    python app/test_comp.py --v11c    # V1.11 批3：目录可编辑 + 多选默写
    python app/test_comp.py --v11d    # V1.11 批4：自编辑范文 + 按段/按句默写
    python app/test_comp.py --v11e    # V1.11 批5：偷看按句 + 针对性单词
    python app/test_comp.py --pack    # 一键打包 md（整库整理稿）
    python app/test_comp.py --keep     # 保留临时 html 便于手动看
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


def build_html(post_name="test_comp_post.html"):
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    pre = io.open(os.path.join(HERE, "test_ui_pre.html"), encoding="utf-8").read()
    post = io.open(os.path.join(HERE, post_name), encoding="utf-8").read()
    assert "<body>" in src, "index.html 结构变了：找不到 <body>"
    return src.replace("<body>", "<body>\n" + pre, 1).replace("</body>", post + "\n</body>", 1)


def main():
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome，跳过真浏览器验收")
        return 2
    if not os.path.exists(os.path.join(HERE, "index.html")):
        print("没有 index.html，先跑 python app/build.py")
        return 2

    tmp = tmpclean.mkdtemp("ky2comp")
    page = os.path.join(tmp, "t.html")
    prof = os.path.join(tmp, "prof")
    dom = os.path.join(tmp, "dom.html")
    if "--ai" in sys.argv:
        post_name = "test_comp_ai_post.html"
    elif "--tpl" in sys.argv:
        post_name = "test_comp_tpl_post.html"
    elif "--acc" in sys.argv:
        post_name = "test_comp_acc_post.html"
    elif "--memo" in sys.argv:
        post_name = "test_comp_memo_post.html"
    elif "--gpt" in sys.argv:
        post_name = "test_comp_gpt_post.html"
    elif "--v2" in sys.argv:
        post_name = "test_comp_v2_post.html"
    elif "--v3" in sys.argv:
        post_name = "test_comp_v3_post.html"
    elif "--v4" in sys.argv:
        post_name = "test_comp_v4_post.html"
    elif "--v5" in sys.argv:
        post_name = "test_comp_v5_post.html"
    elif "--v11" in sys.argv:
        post_name = "test_comp_v11_post.html"
    elif "--v11b" in sys.argv:
        post_name = "test_comp_v11b_post.html"
    elif "--v11c" in sys.argv:
        post_name = "test_comp_v11c_post.html"
    elif "--v11d" in sys.argv:
        post_name = "test_comp_v11d_post.html"
    elif "--v11e" in sys.argv:
        post_name = "test_comp_v11e_post.html"
    elif "--pack" in sys.argv:
        post_name = "test_comp_pack_post.html"
    else:
        post_name = "test_comp_post.html"
    io.open(page, "w", encoding="utf-8").write(build_html(post_name))

    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + prof, "--virtual-time-budget=40000",
           "--window-size=1440,900", "--dump-dom", "file:///" + page.replace("\\", "/")]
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
    if not fails:
        print("临时目录：" + tmp if "--keep" in sys.argv else "")
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
