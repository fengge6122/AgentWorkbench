/* keys.js —— 快捷键：动作表 / 键值归一 / 冲突检测（纯逻辑，无 DOM）
 *
 * 约定：一个组合键归一成 "Ctrl+Alt+Shift+Key"（修饰键顺序固定，主键小写）。
 *   "Ctrl+z" / "Control+Z" / "Cmd+Z" 都归一到 "Ctrl+z"
 *   " " → "Space"，"Escape" → "Esc"，其余功能键原样（F2 / ArrowUp / Enter / Tab…）
 */
(function (root) {
  "use strict";

  var SCOPES = [
    { id: "srs", name: "背单词" },
    { id: "root", name: "词根" },
    { id: "syn", name: "同义词速记" },
    { id: "paper", name: "做题 / 复盘" },
    { id: "memo", name: "默写" },
    { id: "global", name: "全局" }
  ];

  var ACTS = [
    { id: "srs.flip", label: "翻面（看释义）", scope: "srs", def: "Space", note: "点击空白处同效" },
    { id: "srs.enter", label: "翻面 / 认识（回车继续）", scope: "srs", def: "Enter", note: "没翻面就翻面；翻开了直接算「认识」" },
    { id: "srs.g1", label: "不认识", scope: "srs", def: "1" },
    { id: "srs.g2", label: "模糊", scope: "srs", def: "2" },
    { id: "srs.g3", label: "认识", scope: "srs", def: "3" },
    { id: "srs.ex", label: "换下一组例句", scope: "srs", def: "4" },
    { id: "srs.g4", label: "太熟了，不再出现", scope: "srs", def: "0" },
    { id: "srs.say", label: "朗读单词", scope: "srs", def: "R" },
    { id: "srs.lex", label: "显示/隐藏词族释义", scope: "srs", def: "j", note: "同根/派生/同义/形近后的中文" },
    { id: "srs.list", label: "打开生词库", scope: "srs", def: "L" },
    { id: "srs.undo", label: "撤销上次评级", scope: "srs", def: "Ctrl+z" },
    { id: "srs.exit", label: "退出背单词", scope: "srs", def: "Esc" },
    { id: "root.flip", label: "翻面（看含义）", scope: "root", def: "Space", note: "点击空白处同效" },
    { id: "root.say", label: "朗读（例词 / 词根）", scope: "root", def: "R", note: "在「学」页按 R 直接去背" },
    { id: "root.g1", label: "不认识", scope: "root", def: "1" },
    { id: "root.g2", label: "模糊", scope: "root", def: "2" },
    { id: "root.g3", label: "认识", scope: "root", def: "3" },
    { id: "root.g4", label: "太熟了，不再出现", scope: "root", def: "0" },
    { id: "root.undo", label: "撤销上次评级", scope: "root", def: "Ctrl+z" },
    { id: "root.start", label: "开始背 / 翻面 / 认识（回车）", scope: "root", def: "Enter" },
    { id: "root.exit", label: "退出词根", scope: "root", def: "Esc" },
    { id: "sens.flip", label: "翻面（看落词）", scope: "sens", def: "Space", note: "点击空白处同效" },
    { id: "sens.say", label: "朗读单词", scope: "sens", def: "R" },
    { id: "sens.g1", label: "不认识 / 练习选 A", scope: "sens", def: "1" },
    { id: "sens.g2", label: "模糊 / 练习选 B", scope: "sens", def: "2" },
    { id: "sens.g3", label: "认识 / 练习选 C", scope: "sens", def: "3" },
    { id: "sens.g4", label: "太熟了，不再出现", scope: "sens", def: "0" },
    { id: "sens.pickD", label: "练习选 D", scope: "sens", def: "D" },
    { id: "sens.undo", label: "撤销上次评级", scope: "sens", def: "Ctrl+z" },
    { id: "sens.start", label: "开始 / 翻面 / 认识 / 下一题（回车）", scope: "sens", def: "Enter" },
    { id: "sens.exit", label: "退出义项", scope: "sens", def: "Esc" },
    { id: "syn.pick1", label: "选 A", scope: "syn", def: "a" },
    { id: "syn.pick2", label: "选 B", scope: "syn", def: "b" },
    { id: "syn.pick3", label: "选 C", scope: "syn", def: "c" },
    { id: "syn.pick4", label: "选 D", scope: "syn", def: "d" },
    { id: "syn.g1", label: "不认识（重置到第 1 箱）", scope: "syn", def: "1" },
    { id: "syn.g2", label: "模糊（半天后再来）", scope: "syn", def: "2" },
    { id: "syn.g3", label: "认识（进下一箱）", scope: "syn", def: "3" },
    { id: "syn.next", label: "看答案 / 下一题", scope: "syn", def: "Space" },
    { id: "syn.undo", label: "撤销上一题", scope: "syn", def: "Ctrl+z" },
    { id: "syn.exit", label: "退出速记", scope: "syn", def: "Esc" },
    { id: "review.bold", label: "选中加粗", scope: "paper", def: "Ctrl+b" },
    { id: "review.underline", label: "选中下划线", scope: "paper", def: "Ctrl+u" },
    { id: "dash.toggle", label: "唤醒 / 收起标注仪表盘", scope: "paper", def: "Alt+z" },
    { id: "dash.bold", label: "加粗工具（点单词生效）", scope: "paper", def: "Alt+b" },
    { id: "dash.ul", label: "下划线工具（点单词生效）", scope: "paper", def: "Alt+u" },
    { id: "dash.pen", label: "自由画笔", scope: "paper", def: "Alt+p" },
    { id: "dash.eraser", label: "橡皮擦", scope: "paper", def: "Alt+r" },
    { id: "dash.select", label: "选择 / 浏览", scope: "paper", def: "Alt+v" },
    { id: "dash.undo", label: "撤销上一步（标注/画笔）", scope: "paper", def: "Ctrl+z" },
    { id: "dash.redo", label: "还原（重做）", scope: "paper", def: "Ctrl+Shift+z" },
    { id: "memo.submit", label: "提交校对", scope: "memo", def: "Ctrl+Enter", note: "输入框里也能用" },
    { id: "memo.next", label: "下一句", scope: "memo", def: "Enter", note: "判分后生效；焦点在输入框时按 Enter 仍是换行" },
    { id: "memo.retry", label: "再默一遍", scope: "memo", def: "Alt+R", note: "保留上次文本，只改错处时用" },
    { id: "memo.clear", label: "清空书写板", scope: "memo", def: "Alt+Backspace", note: "输入框里也能用；不动历史错点" },
    { id: "memo.peek", label: "偷看答案", scope: "memo", def: "?", note: "未判分时可用；Alt+P 同效" },
    { id: "mode.do", label: "切到「做题」", scope: "global", def: "Alt+1" },
    { id: "mode.fix", label: "切到「订正」", scope: "global", def: "Alt+2" },
    { id: "mode.review", label: "切到「复盘」", scope: "global", def: "Alt+3" },
    { id: "mode.again", label: "切到「二刷」", scope: "global", def: "" }
  ];

  /* 浏览器/系统会截走的组合键：能绑，但一定不生效，提前拦 */
  var RESERVED = {
    "Ctrl+w": "关闭标签页", "Ctrl+t": "新建标签页", "Ctrl+n": "新窗口",
    "Ctrl+r": "刷新页面", "Ctrl+s": "保存网页", "Ctrl+p": "打印",
    "Ctrl+d": "收藏网页", "Ctrl+l": "聚焦地址栏", "Ctrl+Tab": "切换标签页",
    "Ctrl+Shift+i": "开发者工具", "Ctrl+Shift+j": "控制台", "Ctrl+Shift+c": "检查元素",
    "Ctrl+Shift+n": "无痕窗口", "F5": "刷新页面", "F11": "全屏", "F12": "开发者工具",
    "Alt+F4": "关闭窗口"
  };

  var MODS = ["Ctrl", "Alt", "Shift"];

  function isModOnly(e) {
    return /^(Control|Shift|Alt|Meta|CapsLock)$/.test(e.key || "");
  }

  function keyToken(e) {
    var k = e.key;
    if (k == null) return "";
    if (k === " " || k === "Spacebar") return "Space";
    if (k === "Escape") return "Esc";
    if (k.length === 1) return k.toLowerCase();
    return k;
  }

  function fromEvent(e) {
    var mods = [];
    if (e.ctrlKey || e.metaKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    var t = keyToken(e);
    if (!t) return "";
    return mods.length ? mods.join("+") + "+" + t : t;
  }

  var KEYMAP = {
    space: "Space", spacebar: "Space", esc: "Esc", escape: "Esc",
    enter: "Enter", return: "Enter", tab: "Tab", backspace: "Backspace",
    delete: "Delete", arrowup: "ArrowUp", arrowdown: "ArrowDown",
    arrowleft: "ArrowLeft", arrowright: "ArrowRight", plus: "+", minus: "-"
  };

  function norm(str) {
    var raw = String(str == null ? "" : str);
    if (raw === " " || /^\s*space(bar)?\s*$/i.test(raw)) return "Space";
    var s = raw.trim();
    if (!s) return "";
    var parts = s.split("+").filter(function (x) { return x !== ""; });
    /* 末尾若是字面 "+" 键，会被 split 吃掉，这里补回 */
    if (/\+$/.test(s)) parts.push("+");
    var mods = [], key = "";
    parts.forEach(function (p) {
      var l = p.toLowerCase();
      if (l === "ctrl" || l === "control" || l === "cmd" || l === "meta" || l === "command") {
        if (mods.indexOf("Ctrl") < 0) mods.push("Ctrl");
      } else if (l === "alt" || l === "option" || l === "opt") {
        if (mods.indexOf("Alt") < 0) mods.push("Alt");
      } else if (l === "shift") {
        if (mods.indexOf("Shift") < 0) mods.push("Shift");
      } else {
        key = KEYMAP[l] || (p.length === 1 ? p.toLowerCase() : p);
      }
    });
    if (!key) return "";
    var ordered = MODS.filter(function (m) { return mods.indexOf(m) >= 0; });
    return ordered.length ? ordered.join("+") + "+" + key : key;
  }

  function label(key) {
    var k = norm(key);
    if (!k) return "未设置";
    var parts = k.split("+");
    var last = parts.pop();
    var show = last === "Space" ? "空格" : (last.length === 1 ? last.toUpperCase() : last);
    return parts.concat([show]).join("+");
  }

  function defaults() {
    var m = {};
    ACTS.forEach(function (a) { m[a.id] = a.def; });
    return m;
  }

  function actById(id) {
    for (var i = 0; i < ACTS.length; i++) if (ACTS[i].id === id) return ACTS[i];
    return null;
  }

  function scopeOf(id) {
    var a = actById(id);
    return a ? a.scope : "";
  }

  /* 单个动作的合法性：返回错误文案，空串=没问题 */
  function check(id, key, map) {
    var k = norm(key);
    var a = actById(id);
    if (!a) return "";
    if (!k) return a.def ? "" : "";                     /* 允许留空（= 不绑） */
    if (RESERVED[k]) return "「" + label(k) + "」被浏览器占用（" + RESERVED[k] + "），换了也不会生效";
    if ((a.scope === "paper" || a.scope === "memo") && k.split("+").length === 1 && /^[a-z0-9]$/.test(k)) {
      return "做题/复盘/默写里的单键会和输入、点词冲突，请加 Ctrl 或 Alt";
    }
    if (map) {
      for (var id2 in map) {
        if (id2 === id || !map[id2]) continue;
        if (scopeOf(id2) !== a.scope) continue;
        if (norm(map[id2]) === k) {
          var other = actById(id2);
          return "「" + label(k) + "」已被「" + (other ? other.label : id2) + "」占用";
        }
      }
    }
    return "";
  }

  /* 一次性找出整张表的冲突（给"检查冲突"按钮用） */
  function conflicts(map) {
    var out = [], seen = {};
    ACTS.forEach(function (a) {
      var k = norm((map || {})[a.id]);
      if (!k) return;
      if (RESERVED[k]) out.push({ type: "reserved", id: a.id, key: k, msg: "「" + label(k) + "」被浏览器占用（" + RESERVED[k] + "）" });
      var sig = a.scope + "|" + k;
      if (seen[sig]) {
        out.push({ type: "dup", id: a.id, with: seen[sig], key: k,
                   msg: "「" + (actById(seen[sig]) || {}).label + "」和「" + a.label + "」都绑了 " + label(k) });
      } else seen[sig] = a.id;
    });
    return out;
  }

  /* 合并默认值 + 用户配置，非法值静默回退，重复的后者让位 */
  function apply(defs, saved) {
    var out = {}, taken = {};
    ACTS.forEach(function (a) {
      var want = saved && saved[a.id] != null ? norm(saved[a.id]) : norm(defs[a.id]);
      var k = want;
      if (k && RESERVED[k]) k = norm(defs[a.id]);
      if (k && taken[a.scope + "|" + k] && taken[a.scope + "|" + k] !== a.id) k = norm(defs[a.id]);
      if (k && taken[a.scope + "|" + k] && taken[a.scope + "|" + k] !== a.id) k = "";
      if (k) taken[a.scope + "|" + k] = a.id;
      out[a.id] = k || "";
    });
    return out;
  }

  root.KY = root.KY || {};
  root.KY.keys = {
    scopes: SCOPES, list: ACTS, defaults: defaults, norm: norm, label: label,
    fromEvent: fromEvent, isModOnly: isModOnly, check: check, conflicts: conflicts,
    apply: apply, actById: actById, reserved: function (k) { return RESERVED[norm(k)] || ""; }
  };
})(typeof window !== "undefined" ? window : globalThis);
