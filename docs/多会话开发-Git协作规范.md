# 多会话开发的 Git 协作规范

> 起因：2026-11-28，两个会话在 `D:/22408/英语2/复盘系统` 同一个工作目录里并行改代码。
> 一个做「第六轮：错因自定义 / 同义生词本 / 只背生词」，另一个做「v1.6：全词库查词 / 例句译文 / 批注布局」。
> 两边都改了 `app.js`、`style.css`，有几次构建互相踩到（一次 `build.py` 读写竞争导致 `IndentationError`），
> 最后只能合并成一个提交 `975cc9f`。这份文档把教训和业界通行做法固化为约定。

---

## 0. 一句话结论

> **要么消除共享状态，要么把写入串行化。** 没有第三条路。
> Git 的 `HEAD` / 暂存区 / 工作区本来就是「一个仓库只有一份」的可变状态；
> 以前靠「人一次只做一件事」隐式保证串行，多个会话同时干活把这个前提拿掉了。

优先级：

1. **首选：一个会话一个 `git worktree` + 一个分支**（物理隔离，推荐）。
2. **次选：同一目录、按文件分片 + 提交串行队列**（来不及隔离时的降级方案）。
3. **兜底：一个会话写完、另一个再写**（最慢但最稳，适合改同一批核心文件）。

---

## 1. 同目录并行为什么会出事

| 故障类型 | 现象 | 为什么 Git 帮不了你 |
|---|---|---|
| **静默覆盖** | A 未提交的改动被 B 的写入盖掉，没有任何报错 | Git 的冲突检测只比较 **commit**；同一工作树里的并发写入根本不在它的视野里 |
| **索引锁争用** | `fatal: Unable to create '.git/index.lock': File exists` | `add` / `commit` / `checkout` 都要抢同一个 `.git/index` 的锁；某进程持锁崩溃还会留下残锁阻塞后续所有会话 |
| **引用锁 / non-fast-forward** | 同时提交或 push 时后者被拒 | 同一分支 ref 只能有一个写者 |
| **内容冲突** | 两边各自提交成功，合并时才炸 | 改了同一段代码的不同位置，提交时看不出来 |
| **验证污染** | A 跑测试时 B 正在改文件，测试结果不可信；构建脚本读写竞争写出半截文件 | 测试与构建读取的是同一份「正在变化」的工作区 |

本项目实际踩到的是第 1、5 类：`app.js` / `style.css` 被两边交叉写入，`build.py` 出现过一次读写竞争导致的语法错误。
**所以「提醒模型小心一点」不算方案，必须在文件系统层面隔离。**

---

## 2. 推荐方案：git worktree（一会话一目录）

`git worktree` 让同一个仓库把不同分支检出到不同目录。各目录共享对象库和公共 refs，
但各有**独立的 `HEAD`、暂存区和工作文件**。一个 worktree 里提交，其他 worktree 立即可见。

### 2.1 起步

```bash
# 主工作区保持干净（main 上不留半成品）
git switch main

# 每个任务一个目录 + 一个分支；从同一个基线切出
git worktree add ../ky2-fix-v16     -b agent/v16-lookup      main
git worktree add ../ky2-wdonly      -b agent/wdonly          main

# 查看现状
git worktree list --verbose
```

限制（官方行为）：一个分支默认**不能**被两个 worktree 同时检出；
已存在的分支若已被别的 worktree 占用，`git worktree add` 会拒绝，除非 `--force`（不要轻易用）。

### 2.2 派任务时写进提示词

每个会话的指令里固定写清四件事，避免它「好心」去合并或越界：

```text
- 只允许修改当前 worktree（写出绝对路径），不要访问或修改其他 worktree。
- 不要自动 merge / rebase 到 main，也不要 git push。
- 完成后运行：<本项目具体验收命令>。
- 最后报告：改了哪些文件、测试结果、遗留问题。
```

经验上 **2–3 个并行任务**是个人开发者审查效率的平衡点；超过 4 个，人工核对 diff 与解冲突的时间会吃掉并行收益。

### 2.3 运行时也要隔离

并行会话若同时跑测试 / dev server，端口、缓存目录、临时数据库都要分开；
本项目前端是单文件静态页，跑验收脚本时会起 headless Chrome 并写临时目录，天然隔离，无需额外处理。
若以后引入本地服务，按 worktree 分配端口。

### 2.4 合并：人把关的单行道

合并永远串行，不让两个 agent 互相解冲突。

```bash
# ① 合并前先检查，再跑测试，最后才合
cd ../ky2-fix-v16
git status --short
git diff --stat
python app/test_ui.py && python app/test_bugfix.py
git commit -am "fix: ..."        # 或确认工作已由 agent 提交

# ② 回主工作区，按序合并（--no-ff 保留分支痕迹，便于回溯）
cd /d/22408/英语2/复盘系统
git merge --no-ff agent/v16-lookup
python app/build.py
python app/test_ui.py && python app/test_bugfix.py && python app/test_syn_cfg.py

# ③ 再做下一个分支，基于更新后的 main rebase
git merge --no-ff agent/wdonly

# ④ 收尾
git worktree remove ../ky2-fix-v16
git worktree remove ../ky2-wdonly
git branch -d agent/v16-lookup agent/wdonly
```

若目录是手工删掉的（没走 `git worktree remove`），用 `git worktree prune` 清掉管理信息；
若目录只是被移动了位置，用 `git worktree repair`，不要 prune。
暂时不挂载的 worktree 用 `git worktree lock` 防止被误清理。

---

## 3. 降级方案：同一个目录里并行

现实里常常是「已经开了两个会话，来不及隔离」。此时必须遵守以下约定：

### 3.1 硬性纪律

1. **不要切分支、不要 `reset`、不要 `stash` 别人的改动**：`HEAD` 和暂存区是全局唯一的，谁切谁影响所有人。
2. **先划文件所有权**：改之前在共享日志里写一行「我接下来改 A、B 文件」；别人声明过的文件只读不写。
3. **公共文件（`app.js` / `style.css`）视为独占资源**：同一时刻只允许一个会话写；另一个会话要么等，要么把需求攒成一批交给对方。
4. **git 操作串行**：`add` / `commit` 前先确认没有别的会话正在执行；出现 `index.lock` 先查进程，**不要在别的 git 还在跑时删锁**。
5. **提交前必过门禁**：`node --check` → `python app/build.py` → 三套验收脚本；不通过就别提交。
6. **提交信息写明会话/任务**：如 `feat(第六轮): ...`、`fix(v16): ...`，便于事后在 log 里按会话过滤。
7. **发现别人正在写某个文件，停手等它结束**，不要用「我改完顺手一起提交了」覆盖对方意图。
8. **交接写进共享日志**：`.workbuddy/memory/YYYY-MM-DD.md`（append-only），写清「我改了什么 / 跑到哪一步 / 哪些文件还没动完」。

### 3.2 本项目的文件所有权参考

| 文件 | 性质 | 并行策略 |
|---|---|---|
| `app/src/app.js` | 公共核心，几乎每个需求都碰 | **独占**，同一时刻只允许一个会话写 |
| `app/src/style.css` | 公共样式 | **独占** |
| `app/src/store.js`、`template.html` | 数据/骨架，改动频率低 | 声明后独占 |
| `app/src/search.js`、`sent.js`、`build.py` | 词库/例句/构建 | 按功能归属，改前声明 |
| `app/test_*.py`、`app/test_*_post.html` | 各自的验收脚本 | 一会话一套，天然可分 |
| `docs/`、`app/使用说明.md` | 文档 | 各写各的文件；同一文件追加不覆盖 |
| `app/index.html` | 构建产物，已 gitignore | 谁改完谁重建；**重建前先确认源码写完** |

### 3.3 会话交接单模板

追加到 `.workbuddy/memory/YYYY-MM-DD.md`：

```markdown
## HH:MM · <会话名/任务>

- 目标：<一句话>
- 接下来要改的文件：<绝对路径或仓库相对路径>
- 已改完：<文件列表>
- 验收：<命令 + 结果>，未跑则说明
- 未解决问题：<...>
```

后开的会话先读这个文件，再看 `git status --short`，确认哪些文件已被占用。

### 3.4 `index.lock` 应急

```bash
# 1) 先看是不是还有 git 在跑（Windows / Git Bash 同样适用）
ps aux | grep -i git

# 2) 确认没有任何 git 进程、且锁文件时间戳很旧，才清理
ls -la .git/index.lock
rm .git/index.lock          # 仅限确认是残锁

# 3) 之后立刻核对工作区，防止刚才那次提交实际已完成
git status --short && git log --oneline -3
```

**不要**在别的会话正在 `git commit` 时删锁；那会让两边的暂存区状态对不上。

---

## 4. 提交与验收规范（本项目）

### 4.1 提交粒度

- 一个提交 = 一个可独立说明的变更；一次改了三件事就拆三次提交（用 worktree 时天然做到）。
- 若两个会话在同目录并行且改动已交织，**允许做「合并快照」提交**，但必须在 message 里逐条列出各会话的改动，并注明是合并快照，例如本次：

  ```text
  feat: 复盘增强与 v1.6 查词/例句修复（两会话合并快照）
  ```

- 提交信息用中文，格式 `类型(范围): 概述` + 正文列表；类型用 `feat` / `fix` / `docs` / `chore` / `refactor`。
- 构建产物 `app/index.html`、学习数据 `app/data/study.json`、`_build/` 已在 `.gitignore`，**不要** `git add -f` 进去。

### 4.2 提交前门禁

```bash
# 在 app/src 下
node --check app.js && node --check search.js && node --check sent.js && node --check store.js

# 在仓库根目录
python app/build.py
python app/test_ui.py         # 65 项：第六轮功能回归
python app/test_bugfix.py     # 23 项：v1.6 查词/例句回归
python app/test_syn_cfg.py    # 14 项：同义速记加减按钮
```

三套脚本全绿再 `git add` + `git commit`。`git status --short` 应为空（除明确意图留下的未跟踪文件）。

### 4.3 换行符

本项目有若干文件在工作区是 CRLF，`git add` 会提示 `CRLF will be replaced by LF`。
建议后续加一份 `.gitattributes` 统一：`* text=auto eol=lf`，避免不同会话/机器生成物漂移出「假冲突」。
（本次提交未改动此配置，避免与并发会话的改动交叉。）

---

## 5. 本次落地记录

- 两会话在 13:30–13:54 交叉改同一工作区，做到文件级互不覆盖，但**提交只能合并**。
- 提交前先跑语法检查与三套验收：65 + 23 + 14 项全过，确认是完整状态。
- 提交 `975cc9f`：`23 files changed, 1806 insertions(+), 179 deletions(-)`，
  包含两个会话的全部改动、测试脚本、方案文档与 4 张验收截图。
- 提交后 `git status --short` 为空。
- 下次按第 2 节用 worktree 隔离，目标是把「合并快照」拆成各会话自己的小提交。

---

## 6. 参考资料

- [Git 官方文档：git-worktree](https://git-scm.com/docs/git-worktree) —— 共享对象/refs、独立 HEAD/index、add/list/remove/prune/lock/repair 的准确语义。
- [在 AI 编码 Agent 中使用 Git Worktrees（OpenReplay）](https://blog.openreplay.com/zh/git-worktrees-ai-%E4%BB%A3%E7%90%86) —— 静默覆盖与 `index.lock` 两类失败；「worktree 绑定任务而非 agent」。
- [Git worktree + Claude Code 后台会话：并行开发实战](https://devpress.csdn.net/awstech/6a72d83d662f9a54cb98003b.html) —— 派单提示词四要素、合并前三检。
- [多 agent 编程工作流：Cursor + Claude Code + Codex 不冲突](https://aitoolsguidebook.com/zh/articles/multi-agent-coding-workflow) —— 四个核心问题：工作区归属、共享约定、分支合并纪律、运行时隔离；2–4 个 agent 的现实上限。
- [并行编程 Agent 工作流配方](https://followagents.com/zh/stacks/safe-parallel-coding) —— 权限护栏、端口/临时库隔离、合并前自检清单。
- [多智能体并行：编码智能体的任务分片](https://alishangtian.com/article/user-86820006aa) —— 六步工作流（分片→worktree→派单→执行→各自验证→串行合并）。
- [多个智能体同时 push 同一个仓库：冲突从哪来](https://juejin.cn/post/7709311318859989028) —— ref 锁 / index 锁 / 内容冲突三分法；「分片 + 串行队列」组合。
- [多智能体同时改一个仓库，我踩到的三个合并陷阱](https://blog.gitcode.com/db0b79ba66f6cea626fca16ceab60a7e.html) —— 生成物与锁文件的「伪冲突」、CRLF 漂移、暂存区本身也是共享状态。
