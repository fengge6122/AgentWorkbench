# -*- coding: utf-8 -*-
"""把 app/index.html 复制到 deploy/cf/public/，并注入云端同步脚本。

为什么要注入：单文件版要能在本地双击打开（没有 /api），所以 cloud-sync.js 不能进
build.py 的模板；只有部署到 Cloudflare 时才挂上去。
"""
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CF = os.path.dirname(HERE)                 # deploy/cf
BUILD = os.path.dirname(os.path.dirname(CF))   # 复盘系统/
APP = os.path.join(BUILD, "app")
PUBLIC = os.path.join(CF, "public")


def main():
    if "--no-build" not in sys.argv:
        print("== 重新构建单文件 ==")
        subprocess.run([sys.executable, os.path.join(APP, "build.py")], check=True)

    src = os.path.join(APP, "index.html")
    html = open(src, encoding="utf-8").read()

    tag = '<script src="/cloud-sync.js"></script>'
    html = re.sub(r'<script src="/cloud-sync\.js"></script>', "", html)
    if "</body>" not in html:
        raise SystemExit("index.html 里找不到 </body>，注入失败")
    html = html.replace("</body>", tag + "\n</body>", 1)

    os.makedirs(PUBLIC, exist_ok=True)
    out = os.path.join(PUBLIC, "index.html")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)

    for name in ("cloud-sync.js", "login.html", "robots.txt", "manifest.webmanifest", "icon.svg", "_headers"):
        p = os.path.join(PUBLIC, name)
        if not os.path.exists(p):
            print("! 缺少", name)

    print("生成 %s  %.2f MB（含注入 %s）" % (out, os.path.getsize(out) / 1048576, tag))
    print("静态目录：", PUBLIC)


if __name__ == "__main__":
    main()
