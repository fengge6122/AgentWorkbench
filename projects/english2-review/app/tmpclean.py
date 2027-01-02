# -*- coding: utf-8 -*-
"""tmpclean.py —— 测试/截图脚本的临时目录管家

背景：这些脚本都用 tempfile.mkdtemp() 建目录放 Chrome profile，但不删。
每次跑一遍就多一份（每份几十 MB），累计 300 多份曾把 C 盘写满
（OSError: [Errno 28] No space left on device），所有测试一起中断。

用法（替换 tempfile.mkdtemp）：
    import tmpclean
    tmp = tmpclean.mkdtemp("ky2comp")

行为：
  1. 建目录前，先清掉系统 temp 里同前缀的历史残留；
  2. 进程退出时（含异常退出）自动删掉本次目录；
  3. 传 --keep 参数时保留本次目录，便于手看（同时不清理历史残留）。
"""
import atexit
import glob
import os
import shutil
import sys
import tempfile

KEEP = "--keep" in sys.argv
_MADE = []


def _size_of(path):
    n = 0
    for root, _, files in os.walk(path):
        for f in files:
            try:
                n += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return n


def purge(prefix, quiet=True):
    """删掉 temp 下同前缀的历史残留，返回释放的字节数"""
    parent = tempfile.gettempdir()
    freed = 0
    ds = [d for d in glob.glob(os.path.join(parent, prefix + "*")) if os.path.isdir(d)]
    for d in ds:
        freed += _size_of(d)
        shutil.rmtree(d, ignore_errors=True)
    if ds and not quiet:
        print("清理旧临时目录 %d 个，释放 %.1f MB" % (len(ds), freed / 1048576.0))
    return freed


def clean(path):
    if path:
        shutil.rmtree(path, ignore_errors=True)


@atexit.register
def _bye():
    if KEEP:
        for p in _MADE:
            sys.stdout.write("临时目录（--keep 保留）：" + p + "\n")
        return
    for p in _MADE:
        clean(p)


def mkdtemp(prefix):
    """建临时目录；退出时自动删。prefix 不要带尾部下划线，内部会自动补。"""
    prefix = prefix.rstrip("_") + "_"
    if not KEEP:
        purge(prefix)
    d = tempfile.mkdtemp(prefix=prefix)
    _MADE.append(d)
    return d
