# -*- coding: utf-8 -*-
"""全量快照备份（纯标准库，无需安装依赖）

把整个「复盘系统」打成 tar.gz，放到 D:/22408/英语2/_backups/。
备份内容 = 源码 + 文档 + 构建中间产物 _build/ + 本机学习数据 + 单文件产物，
即「换台电脑照着包就能恢复出一个完全一致的环境」。

排除（体积大且可重建）：
  deploy/cf/node_modules、_backup_*、__pycache__、*.crswap

用法：
  python tools/snapshot.py                 # 备份 + 按 keep 轮转
  python tools/snapshot.py --dry-run       # 只算体积，不写文件
  python tools/snapshot.py --keep 3        # 只保留最近 3 份
  python tools/snapshot.py --label before-v1.6   # 自定义标签
"""
import argparse
import os
import sys
import tarfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                 # 复盘系统/
BASE = os.path.dirname(ROOT)                 # D:/22408/英语2/
OUT_DIR = os.path.join(BASE, "_backups")

SKIP_DIRS = {"node_modules", "__pycache__", ".git"}
SKIP_PREFIX = ("_backup_",)
SKIP_SUFFIX = (".crswap", ".tar.gz")


def _skip(path, name):
    if name in SKIP_DIRS:
        return True
    if name.startswith(SKIP_PREFIX):
        return True
    if name.endswith(SKIP_SUFFIX):
        return True
    return False


def collect():
    """返回 [(绝对路径, 归档内相对路径, 大小)]"""
    items = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if not _skip(dirpath, d)]
        for fn in filenames:
            if _skip(dirpath, fn):
                continue
            ap = os.path.join(dirpath, fn)
            try:
                size = os.path.getsize(ap)
            except OSError:
                continue
            rel = os.path.relpath(ap, BASE).replace("\\", "/")
            items.append((ap, rel, size))
    return items


def rotate(keep):
    if not os.path.isdir(OUT_DIR):
        return []
    snaps = [os.path.join(OUT_DIR, f) for f in os.listdir(OUT_DIR)
             if f.startswith("full-") and f.endswith(".tar.gz")]
    snaps.sort(key=lambda p: os.path.getmtime(p), reverse=True)
    removed = []
    for old in snaps[keep:]:
        try:
            os.remove(old)
            removed.append(old)
        except OSError as e:
            print("  ! 删除失败 %s: %s" % (old, e))
    return removed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--keep", type=int, default=5)
    ap.add_argument("--label", default="")
    args = ap.parse_args()

    items = collect()
    total = sum(s for _, _, s in items)
    print("待备份：%d 个文件，%.1f MB" % (len(items), total / 1048576))

    if args.dry_run:
        items.sort(key=lambda x: -x[2])
        print("最大的 10 个文件：")
        for _, rel, size in items[:10]:
            print("  %8.1f MB  %s" % (size / 1048576, rel))
        print("（--dry-run，未写文件）")
        return

    os.makedirs(OUT_DIR, exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M")
    tag = ("_" + args.label) if args.label else ""
    out = os.path.join(OUT_DIR, "full-%s%s.tar.gz" % (stamp, tag))

    t0 = time.time()
    with tarfile.open(out, "w:gz", compresslevel=6) as tf:
        for ap_, rel, _ in items:
            try:
                tf.add(ap_, arcname=rel)
            except OSError as e:
                print("  ! 跳过 %s: %s" % (rel, e))
    size = os.path.getsize(out)
    print("✓ %s  %.1f MB  耗时 %.0fs  压缩率 %.0f%%"
          % (out, size / 1048576, time.time() - t0, size * 100.0 / max(total, 1)))

    removed = rotate(args.keep)
    for r in removed:
        print("  - 轮转删除 %s" % r)
    print("当前备份目录：%s（保留最近 %d 份）" % (OUT_DIR, args.keep))


if __name__ == "__main__":
    sys.exit(main())
