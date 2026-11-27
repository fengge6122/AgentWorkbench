# 方案 C 部署手册（Cloudflare Pages + D1）

零成本试用版：静态站 + 登录 + 云端进度同步，全部跑在 Cloudflare 免费额度内。
**不需要域名、不需要备案、不需要服务器。** 上线后地址形如 `https://ky2-review.pages.dev`。

---

## 0. 已经做好的部分

| 模块 | 状态 |
|---|---|
| 静态站（单文件版 6.6 MB，含 11 套卷） | 已可上传 |
| 登录 / 注册 / 邀请码 / 改密 | 已实现（`functions/api/[[path]].js`） |
| 访问门禁（未登录跳登录页） | 已实现（`functions/_middleware.js`） |
| 进度云同步（rev 乐观锁 + 冲突合并） | 已实现（`public/cloud-sync.js`） |
| 手机端「评级按钮」 | 原代码已有可点按钮，无需改 |
| 本地联调 | 已跑通：注册 → 写进度 → 读回 → 409 冲突 → 邀请码 → 数据隔离 |

---

## 1. 前置

1. Cloudflare 账号（免费注册，邮箱即可）
2. Node 18+（本机已是 v22）
3. 在 `deploy/cf` 目录下执行下面的命令

```bash
cd "D:/22408/英语2/复盘系统/deploy/cf"
npm install            # 已装过可跳过
```

---

## 2. 第一次部署（约 5 分钟）

### 2.1 登录

```bash
npx wrangler login
```

浏览器会打开授权页，点 **Allow**。

### 2.2 建数据库

```bash
npx wrangler d1 create ky2
```

把输出里的 `database_id` 填进 `wrangler.toml`（替换 `REPLACE_WITH_YOUR_DATABASE_ID`）。

### 2.3 建表

```bash
npx wrangler d1 execute ky2 --remote --file=schema.sql
```

### 2.4 建 Pages 项目

```bash
npx wrangler pages project create ky2-review --production-branch main
```

### 2.5 配三个密钥

先生成随机串（跑三次，各存一份）：

```bash
python -c "import secrets;print(secrets.token_urlsafe(32))"
```

```bash
npx wrangler pages secret put SESSION_SECRET  --project-name ky2-review
npx wrangler pages secret put ADMIN_SECRET    --project-name ky2-review
npx wrangler pages secret put PASSWORD_PEPPER --project-name ky2-review
```

> 三个都不能省。`SESSION_SECRET` 签登录 Cookie，`PASSWORD_PEPPER` 参与密码哈希，
> `ADMIN_SECRET` 用来发邀请码 / 重置密码。缺任何一个，接口会直接返回 500。

### 2.6 生成静态目录并部署

```bash
python scripts/make_public.py
npx wrangler pages deploy public --project-name ky2-review
```

部署成功会打印地址，例如 `https://ky2-review.pages.dev`。

---

## 3. 第一次使用

1. 手机/电脑打开地址 → 自动跳到 `/login`
2. 点「注册」：**数据库为空时第一个账号不需要邀请码**，它就是管理员
3. 注册后自动进入 → 本机已有进度会被「认领」上传（第一次同步）
4. 发邀请码给同学：

```bash
curl -X POST https://你的地址/api/admin/invite \
  -H "content-type: application/json" \
  -H "x-admin-secret: 你的ADMIN_SECRET" \
  -d '{"count":5,"days":30}'
```

返回 5 个 8 位码，一人一个，用过即失效。

### 忘记密码 / 重置

```bash
curl -X POST https://你的地址/api/admin/reset \
  -H "content-type: application/json" \
  -H "x-admin-secret: 你的ADMIN_SECRET" \
  -d '{"username":"chenfc","password":"新密码至少8位"}'
```

---

## 4. 验证清单

- [ ] 未登录打开首页 → 跳 `/login`
- [ ] 首个账号注册成功，进入后能看到 11 套卷
- [ ] 背 10 张单词 → 换设备登录 → 进度一致
- [ ] 手机锁屏再打开 → 顶栏右下角出现「已同步」后消失
- [ ] 断网背 5 张 → 联网 15 秒内自动补推
- [ ] 用错密码 8 次 → 返回 429（10 分钟冷却）
- [ ] 第 11 个账号（无邀请码）→ 被拒绝
- [ ] 两个账号数据互不可见

---

## 5. 免费额度与已知限制

| 项 | 免费额度 | 说明 |
|---|---|---|
| Workers 请求 | 10 万/天 | 10 个人根本用不完 |
| **CPU 时间** | **10ms/请求** | 密码哈希已压到 5 万次 PBKDF2 + Pepper，约 6–8ms |
| D1 存储 | 5 GB | 每人几百 KB，够用 |
| D1 读 / 写 | 500 万行/天、10 万行/天 | 同步 15 秒防抖 + 只写 2 行/次 |
| 静态资源 | 免费无限 | 含 6.6 MB 的 index.html |

**已知限制（v1 接受）**：

1. **首屏 6.6 MB**：4G 首开约 8–15 秒，之后走缓存。下一步做 M1 拆分可降到约 0.4 MB。
2. **手机端批注只读**：划词写批注仍建议在电脑上做。
3. **并集合并会「复活」已删除的标注**：两台设备同时编辑同一卷时可能发生。
4. **`*.pages.dev` 在大陆偶尔抖动**：能打开但不如国内服务器稳。绑自己的域名会好一些。
5. 若出现 `Error 1102`（CPU 超限）：把 `functions/api/[[path]].js` 里 `ITER` 调到 `20000` 重新部署，或升级 Workers Paid（$5/月，50ms）。

---

## 6. 备份与回滚

```bash
# 导出整个数据库（含所有用户进度）
npx wrangler d1 export ky2 --remote --output backup-20261126.sql

# 查看历史部署
npx wrangler pages deployment list --project-name ky2-review

# 回滚：把某次部署设为生产
npx wrangler pages deployment promote <deployment-id> --project-name ky2-review
```

用户侧还有一层保险：应用里「导出 study.json」始终可用。

---

## 7. 以后绑自己的域名

1. 买域名（`.com` 约 ¥76–90/首年），在 Cloudflare 添加站点、改 NS
2. Pages 项目 → Custom domains → 添加 `ky2.你的域名`
3. 等证书签发（几分钟）
4. 不需要备案（服务器在境外）

> 绑域名后，`*.pages.dev` 仍可用，可作为备用入口。
