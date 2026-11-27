#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
一键部署：Cloudflare Pages + D1
前置：本机已 `npx wrangler login` 登录成功（OAuth 凭据存在用户目录，脚本直接复用）

做四件事：
  1) 建 D1 库 ky2（已存在则复用），把 database_id 写回 wrangler.toml
  2) 远程执行 schema.sql
  3) 建 Pages 项目 ky2-review（已存在则跳过）
  4) 生成 3 个强随机密钥写入 Pages 环境变量，然后部署 public/

用法：
  python scripts/deploy_all.py
  python scripts/deploy_all.py --skip-secrets     # 保留线上已有密钥，不重置
"""
import json
import os
import re
import secrets
import shutil
import string
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

NPX = shutil.which("npx.cmd") or shutil.which("npx") or "npx"
DB_NAME = "ky2"
PROJECT = "ky2-review"
INFO_FILE = os.path.join(ROOT, ".deploy-info.json")


def log(msg=""):
    print(msg, flush=True)


def run(args, stdin=None, timeout=900, allow_fail=False):
    """执行 wrangler 命令，合并输出，失败时打印并退出。"""
    cmd = [NPX, "wrangler"] + args
    log("$ wrangler " + " ".join(args))
    try:
        p = subprocess.run(
            cmd, input=stdin, capture_output=True, text=True,
            timeout=timeout, encoding="utf-8", errors="replace",
        )
    except subprocess.TimeoutExpired:
        log("  ✗ 超时")
        if allow_fail:
            return 1, ""
        sys.exit(1)
    out = ((p.stdout or "") + (p.stderr or "")).strip()
    if out:
        for line in out.splitlines():
            log("  " + line)
    if p.returncode != 0 and not allow_fail:
        log("\n✗ 上一步失败，已停止。")
        sys.exit(1)
    return p.returncode, out


def rand_secret(n=48):
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(n))


# ---------- 0. 登录检查 ----------
log("=" * 60)
log("步骤 0/4  检查 Cloudflare 登录状态")
log("=" * 60)
code, out = run(["whoami"], allow_fail=True)
if code != 0 or "You are not authenticated" in out:
    log("\n✗ 还没登录。请先在终端执行：")
    log('   cd "D:/22408/英语2/复盘系统/deploy/cf"')
    log("   npx wrangler login")
    log("   浏览器弹出后立刻点 Allow（2 分钟内），成功后回来重跑本脚本。")
    sys.exit(2)

acct = ""
m = re.search(r"([0-9a-f]{32})", out)
if m:
    acct = m.group(1)
log("  ✓ 已登录，account_id=%s" % (acct or "(未解析到，不影响部署)"))

# ---------- 1. D1 ----------
log()
log("=" * 60)
log("步骤 1/4  创建 / 复用 D1 数据库 %s" % DB_NAME)
log("=" * 60)
db_id = ""
code, out = run(["d1", "create", DB_NAME], allow_fail=True)
m = re.search(r'database_id\s*=\s*"([0-9a-f-]{36})"', out) or re.search(r'"uuid":\s*"([0-9a-f-]{36})"', out)
if m:
    db_id = m.group(1)
    log("  ✓ 新建成功 database_id=%s" % db_id)
else:
    log("  · 新建未成功（可能已存在），尝试列出已有库…")
    code, out = run(["d1", "list", "--json"], allow_fail=True)
    try:
        start = out.index("[")
        arr = json.loads(out[start:])
        for row in arr:
            name = row.get("name") or row.get("database_name")
            if name == DB_NAME:
                db_id = row.get("uuid") or row.get("database_id") or ""
                break
    except Exception as e:
        log("  ! 解析 d1 list 失败：%s" % e)
    if db_id:
        log("  ✓ 复用已有库 database_id=%s" % db_id)
    else:
        log("\n✗ 拿不到 database_id，请手动 `npx wrangler d1 list` 看一眼。")
        sys.exit(3)

# 写回 wrangler.toml
toml_path = os.path.join(ROOT, "wrangler.toml")
toml = open(toml_path, encoding="utf-8").read()
new_toml = re.sub(r'database_id\s*=\s*"[^"]*"', 'database_id = "%s"' % db_id, toml)
if new_toml != toml:
    open(toml_path, "w", encoding="utf-8").write(new_toml)
    log("  ✓ 已写入 wrangler.toml")

# ---------- 2. schema ----------
log()
log("=" * 60)
log("步骤 2/4  远程执行 schema.sql")
log("=" * 60)
run(["d1", "execute", DB_NAME, "--remote", "--file=schema.sql", "-y"])
log("  ✓ 表结构就绪（users / states / invites，IF NOT EXISTS 可重复执行）")

# ---------- 3. Pages 项目 ----------
log()
log("=" * 60)
log("步骤 3/4  创建 Pages 项目 %s" % PROJECT)
log("=" * 60)
code, out = run(["pages", "project", "create", PROJECT, "--production-branch", "main"], allow_fail=True)
if code == 0:
    log("  ✓ 项目已创建")
else:
    log("  · 创建未成功（大概率已存在），继续")

# ---------- 4. 密钥 + 部署 ----------
log()
log("=" * 60)
log("步骤 4/4  配置密钥并部署")
log("=" * 60)

skip_secrets = "--skip-secrets" in sys.argv
info = {}
if os.path.exists(INFO_FILE):
    try:
        info = json.load(open(INFO_FILE, encoding="utf-8"))
    except Exception:
        info = {}

if skip_secrets:
    log("  · 跳过密钥配置（--skip-secrets）")
    s_secret = info.get("SESSION_SECRET", "")
    a_secret = info.get("ADMIN_SECRET", "")
else:
    s_secret = rand_secret(48)
    a_secret = rand_secret(32)
    pepper = rand_secret(48)
    for k, v in (("SESSION_SECRET", s_secret), ("PASSWORD_PEPPER", pepper), ("ADMIN_SECRET", a_secret)):
        log("  · 写入 %s（%d 位随机）" % (k, len(v)))
        run(["pages", "secret", "put", k, "--project-name", PROJECT], stdin=v + "\n")
    log("  ✓ 三个密钥已写入")

run(["pages", "deploy", "public", "--project-name", PROJECT, "--branch", "main", "--commit-dirty=true"])

# ---------- 收尾 ----------
url = "https://%s.pages.dev" % PROJECT
log()
log("=" * 60)
log("探活 %s/api/health" % url)
log("=" * 60)
ok = False
for i in range(6):
    try:
        with urllib.request.urlopen(url + "/api/health", timeout=15) as r:
            body = r.read().decode()
            log("  ✓ %d %s" % (r.status, body))
            ok = True
            break
    except Exception as e:
        log("  · 第 %d 次未通：%s" % (i + 1, e))
        time.sleep(5)

if s_secret or a_secret:
    info.update({
        "url": url,
        "project": PROJECT,
        "database": DB_NAME,
        "database_id": db_id,
        "account_id": acct,
        "SESSION_SECRET": s_secret,
        "ADMIN_SECRET": a_secret,
    })
    json.dump(info, open(INFO_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    log("\n密钥与管理口令已存到：%s" % INFO_FILE)
    log("（这个文件别外传；里面 ADMIN_SECRET 用于生成邀请码）")

log()
if ok:
    log("✅ 部署完成：%s" % url)
    log("   第一次注册的账号会自动成为管理员（免邀请码）。")
else:
    log("⚠️ 文件已上传，但探活未通过。可能是 DNS 还没生效，等 1-2 分钟再打开 %s" % url)
