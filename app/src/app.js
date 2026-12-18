/* app.js —— 做题 / 订正 / 复盘 / 二刷 主逻辑（原生 JS，无框架） */
(function () {
  "use strict";
  var D = window.__KY__ || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  };
  var CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

  var SCORE = { s1: 0.5, s2a: 2, s2b: 2 };
  var KIND = { cloze: "完形填空", reading: "阅读理解", matching: "匹配", translate: "翻译", writing: "写作" };
  var FIELD_ORDER = ["答案", "判型", "线索", "验证", "拆句", "定位", "候选项", "锚点", "对照", "依据", "辨邻", "术语", "主旨", "参考译文", "译文", "意群", "调序", "衔接"];

  var S = null;          // 会话
  var WDONLY = false;    // 复盘「背单词」模式：只留生词高亮，其余批注/答案/译文/划线/解析全藏
  var AKEY = {};         // 题号 -> 答案解析（当前卷，用于判分）
  var LAZY = D.lazy || {};   // 懒笔记结构化解析：paperId -> {secs, q}
  var LZ = null;             // 当前卷的懒笔记
  var LOCS = {};             // 段落 id -> [{s,e,no}] 定位句（精确到句）
  var LOCINFO = {};          // 题号 -> {paraId,s,e,p,en,zh}
  var SYNS = {};            // 段落 id -> [{s,e,no}] 同义替换的原文片段
  var DASH = null;           // 标注仪表盘（KY.dash.init 的实例）
  var TEXTMAP = {};          // paraId -> {text, label}（段落 / 题干 / 选项统一寻址）
  var PAPERS = D.papers || {};        // 内置卷：id -> {docxB64, seed, title}
  var ANSWERKEYS = D.answerKeys || {};  // 内置卷：id -> 答案库
  var IMPORTS = {};                    // 用户导入的卷：id -> {title, docxB64, key, at}
  function mergeImports(obj) {
    IMPORTS = obj || {};
    Object.keys(IMPORTS).forEach(function (pid) {
      var it = IMPORTS[pid];
      if (!it || !it.docxB64) return;
      PAPERS[pid] = { title: it.title || pid, docxB64: it.docxB64, seed: null };
      ANSWERKEYS[pid] = it.key || {};
    });
  }
  var curPid = D.defaultPaper || "2026-english-two";
  /* 向后兼容：旧单卷结构（answerKey/docxB64/seed）包装成 papers/answerKeys */
  if (D.answerKey && !ANSWERKEYS[curPid]) {
    ANSWERKEYS[curPid] = D.answerKey;
    if (!PAPERS[curPid]) PAPERS[curPid] = { title: "英语二", docxB64: D.docxB64 || "", seed: D.seed || null };
  }
  if (D.seed && PAPERS[curPid] && !PAPERS[curPid].seed) PAPERS[curPid].seed = D.seed;
  var WB = new Map();    // 单词 -> 词条
  var PAPER_WORDS = new Set();
  var T46 = [];
  var timer = null;

  /* ---------------- 存储 ---------------- */
  var KB = "ky2:";
  function ls(k, d) { try { var v = localStorage.getItem(KB + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  /* localStorage 只是"同步镜像"，真数据在磁盘 study.json。
     配额（同源约 5MB）满时，旧版只会弹一句"保存失败"然后什么都不做，
     而每小时快照 srsBak 又是"先判断要新建→新建失败→旧的一个也删不掉"的死锁：
     一旦写满，就再也恢复不了。下面这版：先清掉可再生的快照腾地方，再重试。 */
  var QUOTA_TOAST_AT = 0;
  function lsKeys(prefix) {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && (!prefix || k.indexOf(prefix) === 0)) out.push(k);
      }
    } catch (e) {}
    return out;
  }
  function lsUsage() {
    var n = 0, items = [];
    try {
      lsKeys("").forEach(function (k) {
        var v = localStorage.getItem(k) || "";
        n += k.length + v.length;
        items.push({ k: k, n: k.length + v.length });
      });
    } catch (e) {}
    items.sort(function (a, b) { return b.n - a.n; });
    return { chars: n, items: items };
  }
  /* 只删"可再生"的东西：srsBak 每小时快照（真进度在 ky2:srs 与 study.json 里） */
  function purgeBaks(keep) {
    var ks = lsKeys(KB + "srsBak:");
    ks.sort();
    var freed = 0;
    while (ks.length > keep) {
      var k = ks.shift();
      try { freed += (localStorage.getItem(k) || "").length; localStorage.removeItem(k); } catch (e) {}
    }
    return freed;
  }
  function isQuotaErr(e) {
    return !!(e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      e.code === 22 || e.code === 1014));
  }
  function ss(k, v) {
    var text;
    try { text = JSON.stringify(v); } catch (e) { return false; }
    try { localStorage.setItem(KB + k, text); return true; } catch (e) {
      if (!isQuotaErr(e)) { toast("保存失败：浏览器本地存储异常（磁盘文件不受影响）"); return false; }
    }
    var steps = [2, 0], ok = false;
    for (var i = 0; i < steps.length && !ok; i++) {
      purgeBaks(steps[i]);
      try { localStorage.setItem(KB + k, text); ok = true; } catch (e2) {}
    }
    if (ok) return true;
    if (Date.now() - QUOTA_TOAST_AT > 60000) {
      QUOTA_TOAST_AT = Date.now();
      toast("浏览器缓存已满（约 " + Math.round(lsUsage().chars / 10240) / 100 + " 万字符）· 磁盘文件照常保存");
    }
    return false;
  }
  /* 启动体检：缓存超量就先清可再生快照，别让整个会话卡在"写不进"里 */
  function compactLocal(force) {
    var u = lsUsage();
    var LIMIT = 3200000;                       /* 约 5MB 配额的 6 成多 */
    if (!force && u.chars < LIMIT) return 0;
    var dir = false;
    try { dir = !!(window.KY.store && window.KY.store.getStatus().mode === "dir"); } catch (e) {}
    return purgeBaks(dir ? 1 : 3);             /* 有目录：磁盘已有小时快照，浏览器只留 1 份兜底 */
  }
  function save() {
    if (!S) return;
    var payload = {
      paper: S.paper, marks: S.marks, annots: S.annots || [], answers: S.answers, ansAt: S.ansAt,
      etags: S.etags || {},
      vocab: S.vocab, longs: S.longs, rounds: S.rounds, elapsed: S.elapsed,
      wordHi: S.wordHi, mode: S.mode === "again" ? "do" : S.mode, reviewRound: S.reviewRound,
      scope: S.scope, navOpen: S.navOpen, seedApplied: S.seedApplied, seedV: S.seedV,
      ink: S.ink || []
    };
    ss("p:" + S.paper.id, payload);
    if (window.KY.store) window.KY.store.syncPaper(S.paper.id, payload);
  }
  function listPapers() {
    var out = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(KB + "p:") === 0) {
        try { out.push(JSON.parse(localStorage.getItem(k))); } catch (e) {}
      }
    }
    return out;
  }
  function newSession(paper) {
    return {
      paper: paper, marks: [], annots: [], answers: {}, ansAt: {}, etags: {}, vocab: [], longs: [], rounds: [],
      mode: "do", elapsed: 0, reviewRound: -1, wordHi: true, hits: {}, settings: settings(),
      scope: "all", navOpen: {}, seedApplied: 0, seedV: 0, ink: []
    };
  }

  /* ---------------- 我的同义组（真题里手动框选的同义替换） ----------------
   * 不再自动识别：同义替换一律由用户在正文 / 题干 / 选项里框选后手动加入。
   * 一条记录 = 一组，a=b=c 就是同一组里的 3 个词：
   *   { id, terms:[{w, zh, mark:{paraId,start,end}|null}], y, no, from, at }
   * 沿用 localStorage 的 mypairs：老数据（只有 a/b 两个字段）读的时候自动升级成两组词。 */
  var MYG = null;        // 组缓存
  var MYSYN = null;      // paraId -> [{s,e,gid}] 正文高亮缓存
  var SE = null;         // 正在编辑的同义组面板状态

  function myIsWord(s) { return /^[A-Za-z][A-Za-z'\-]*$/.test(String(s || "").trim()); }

  function myPackTerm(t) {
    var w = String((t && t.w) || "").trim();
    if (!w) return null;
    var mk = t.mark && t.mark.paraId && t.mark.end > t.mark.start
      ? { paraId: String(t.mark.paraId), start: +t.mark.start || 0, end: +t.mark.end || 0 } : null;
    return { w: w, zh: String((t && t.zh) || "").trim(), mark: mk };
  }
  function myTermsOf(r) {
    var terms = [];
    if (r && r.terms && r.terms.length) {
      r.terms.forEach(function (t) { var x = myPackTerm(t); if (x) terms.push(x); });
    } else if (r) {
      if (r.a) terms.push(myPackTerm({ w: r.a, zh: r.a_zh, mark: r.ma }));
      if (r.b) terms.push(myPackTerm({ w: r.b, zh: r.b_zh, mark: r.mb }));
    }
    /* 同组内去重（大小写不敏感），保留先出现的 */
    var seen = {}, out = [];
    terms.forEach(function (t) {
      if (!t) return;
      var k = t.w.toLowerCase();
      if (seen[k]) {
        if (!seen[k].zh && t.zh) seen[k].zh = t.zh;
        if (!seen[k].mark && t.mark) seen[k].mark = t.mark;
        return;
      }
      seen[k] = t; out.push(t);
    });
    return out;
  }
  function myGroups() {
    if (MYG) return MYG;
    var raw = ls("mypairs", []);
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (r, i) {
      if (!r) return;
      var terms = myTermsOf(r);
      if (terms.length < 2) return;
      out.push({
        id: String(r.id || "g" + (+(r.at) || 0) + i),
        terms: terms,
        y: +r.y || 0, no: +r.no || 0, from: r.from || "", at: +r.at || 0
      });
    });
    MYG = out;
    return out;
  }
  function myPack(g) {
    var ts = g.terms || [], a = ts[0] || { w: "" }, b = ts[1] || { w: "" };
    return {
      id: g.id, terms: ts,
      /* a / b 两列留着：老版本代码、study.json 与云端都还按这两个字段读 */
      a: a.w, b: b.w, a_zh: a.zh || "", b_zh: b.zh || "",
      kind: ts.length && ts.every(function (t) { return myIsWord(t.w); }) ? "word" : "phrase",
      y: g.y || 0, no: g.no || 0, from: g.from || "", at: g.at || Date.now()
    };
  }
  function mySaveGroups() {
    var data = (MYG || myGroups()).map(myPack);
    ss("mypairs", data);
    if (window.KY.store && window.KY.store.syncPairs) window.KY.store.syncPairs(data);
    MYG = null; MYSYN = null; SYNP = null; SYN_IDX = null;
  }
  /* 组 → 两两展开的对子（synPairs / 搜索 / 速记 都还用这个老接口） */
  function myPairs() {
    var out = [];
    myGroups().forEach(function (g) {
      var base = g.terms[0];
      for (var i = 1; i < g.terms.length; i++) {
        out.push({
          gid: g.id, a: base.w, b: g.terms[i].w, a_zh: base.zh, b_zh: g.terms[i].zh,
          y: g.y, no: g.no, from: g.from, at: g.at
        });
      }
    });
    return out;
  }
  function myHas(a, b) {
    var na = String(a || "").toLowerCase(), nb = String(b || "").toLowerCase();
    if (!na || !nb) return false;
    return myGroups().some(function (g) {
      var ws = g.terms.map(function (t) { return t.w.toLowerCase(); });
      return ws.indexOf(na) >= 0 && ws.indexOf(nb) >= 0;
    });
  }
  /* 加一组。首词已经在某一组里 → 并进去（a=b=c 就是连着加两次）
   * terms: [{w, zh, mark}] 或 ["a","b"] */
  function myAddGroup(terms, ctx) {
    ctx = ctx || {};
    var ts = [];
    (terms || []).forEach(function (t) {
      var x = myPackTerm(typeof t === "string" ? { w: t } : t);
      if (!x) return;
      if (!x.zh) x.zh = briefOf(x.w);
      if (ts.some(function (y) { return y.w.toLowerCase() === x.w.toLowerCase(); })) return;
      ts.push(x);
    });
    if (ts.length < 2) { toast("同义组至少要有两个词"); return false; }
    var list = myGroups(), key0 = ts[0].w.toLowerCase(), g = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].terms.some(function (t) { return t.w.toLowerCase() === key0; })) { g = list[i]; break; }
    }
    if (g) {
      ts.forEach(function (t) {
        var hit = null;
        g.terms.forEach(function (x) { if (x.w.toLowerCase() === t.w.toLowerCase()) hit = x; });
        if (hit) {
          if (!hit.zh && t.zh) hit.zh = t.zh;
          if (!hit.mark && t.mark) hit.mark = t.mark;
        } else g.terms.push(t);
      });
      if (ctx.y && !g.y) g.y = +ctx.y;
      if (ctx.no && !g.no) g.no = +ctx.no;
      g.at = Date.now();
    } else {
      list.unshift({
        id: "g" + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100),
        terms: ts, y: +ctx.y || 0, no: +ctx.no || 0, from: ctx.from || "", at: Date.now()
      });
    }
    mySaveGroups();
    return true;
  }
  /* 兼容老调用：两个词 = 一个两词组 */
  function myAddPair(a, b, ctx) {
    return myAddGroup([{ w: a, zh: (ctx && ctx.a_zh) || "" }, { w: b, zh: (ctx && ctx.b_zh) || "" }], ctx);
  }
  function myGroupById(id) {
    var list = myGroups();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function myUpdateGroup(id, terms) {
    var g = myGroupById(id);
    if (!g) return myAddGroup(terms);
    var ts = [];
    (terms || []).forEach(function (t) {
      var x = myPackTerm(t);
      if (!x) return;
      if (ts.some(function (y) { return y.w.toLowerCase() === x.w.toLowerCase(); })) return;
      ts.push(x);
    });
    if (ts.length < 2) { toast("同义组至少要有两个词"); return false; }
    g.terms = ts; g.at = Date.now();
    mySaveGroups();
    return true;
  }
  function myDelGroup(id) {
    MYG = myGroups().filter(function (g) { return g.id !== id; });
    mySaveGroups();
  }
  function myDelPair(a, b) {
    var na = String(a || "").toLowerCase(), nb = String(b || "").toLowerCase();
    var g = myGroups().filter(function (x) {
      var ws = x.terms.map(function (t) { return t.w.toLowerCase(); });
      return ws.indexOf(na) >= 0 && ws.indexOf(nb) >= 0;
    })[0];
    if (!g) return;
    if (g.terms.length <= 2) { myDelGroup(g.id); return; }
    g.terms = g.terms.filter(function (t) { return t.w.toLowerCase() !== nb; });
    g.at = Date.now();
    mySaveGroups();
  }
  /* 正文高亮：只来自手动标记的那几段（不再按题自动匹配） */
  function mySynMarks() {
    if (MYSYN) return MYSYN;
    var out = {};
    myGroups().forEach(function (g) {
      g.terms.forEach(function (t) {
        if (!t.mark) return;
        (out[t.mark.paraId] = out[t.mark.paraId] || []).push({ s: t.mark.start, e: t.mark.end, gid: g.id });
      });
    });
    MYSYN = out;
    return out;
  }
  /* ---------------- 快捷键 ---------------- */
  var KEYMAP = null;
  function keysMap() {
    if (!KEYMAP) {
      var K = window.KY && window.KY.keys;
      var saved = (S && S.settings && S.settings.keys) || ls("settings", {}).keys || {};
      KEYMAP = K ? K.apply(K.defaults(), saved) : {};
    }
    return KEYMAP;
  }
  function keysReload() { KEYMAP = null; }
  function kLabel(id) {
    var K = window.KY && window.KY.keys;
    if (!K) return "";
    return K.label(keysMap()[id] || "");
  }
  function matchAction(e, scope) {
    var K = window.KY && window.KY.keys;
    if (!K) return "";
    var k = K.fromEvent(e);
    if (!k) return "";
    var map = keysMap(), list = K.list;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.scope !== scope) continue;
      if (map[a.id] && map[a.id] === k) return a.id;
    }
    return "";
  }
  function srsKeyAct(act) {
    if (!srsUI) return;
    /* 生词库视图下只认「退出 / 回卡片」，别在看不见卡片时误评级 */
    if (srsUI.view === "list") {
      if (act === "srs.exit") { closeSRS(); return; }
      if (act === "srs.list") { srsUI.view = "card"; renderSRS(); srsSave(); return; }
      return;
    }
    var st = pStore(), c = st.cards[srsUI.q[srsUI.i]] || pCard(srsUI.q[srsUI.i]);
    if (act === "srs.exit") { closeSRS(); return; }
    if (act === "srs.enter") { srsEnter(); return; }
    if (act === "srs.flip") { srsFlip(); return; }
    if (act === "srs.undo") { srsUndo(); return; }
    if (act === "srs.list") { srsUI.view = "list"; renderSRS(); return; }
    if (act === "srs.say") { if (c) srsSay(c.w); return; }
    if (act === "srs.lex") { srsToggleLex(); return; }
    if (!srsUI.shown) return;                       /* 评级/换例句要先看到释义 */
    if (act === "srs.g1") { srsRate(1); return; }
    if (act === "srs.g2") { srsRate(2); return; }
    if (act === "srs.g3") { srsRate(3); return; }
    if (act === "srs.g4") { srsRate(4); toast("已标记熟知，不再出现"); return; }
    if (act === "srs.ex") { srsNextEx(); return; }
  }
  /* 同义词速记的键盘动作（作用域 syn） */
  function synKeyAct(act) {
    if (!SYNUI) return;
    var d = SYNUI.drill;
    if (act === "syn.exit") {
      if (d) { SYNUI.drill = null; renderSyn(); } else closeSyn();
      return;
    }
    if (!d || d.i >= d.q.length) return;
    if (act === "syn.undo") { synUndo(); return; }
    if (act === "syn.next") { synBlank(); return; }
    if (act.indexOf("syn.pick") === 0) { synPick(+act.slice(8) - 1); return; }
    if (act === "syn.g1" || act === "syn.g2" || act === "syn.g3") {
      if (!d.reveal) { d.reveal = true; renderSyn(); return; }   /* 先看答案，再评级 */
      synCommit(+act.slice(5));
      return;
    }
  }

  function modeKeyAct(act) {    if (!S) return;
    if (act === "mode.do") setMode("do");
    else if (act === "mode.fix") setMode("check");
    else if (act === "mode.review") setMode("review");
    else if (act === "mode.again") startAgain();
  }

  function settings() {
    var s = Object.assign({
      apiKey: "", baseUrl: "https://api.deepseek.com",
      modelLong: "deepseek-reasoner", modelWord: "deepseek-chat"
    }, ls("settings", {}));
    /* 朗读配置单独合一次，避免旧配置里没有 tts 时被整体覆盖掉 */
    s.tts = Object.assign({
      auto: true, before: true, after: true, times: 2, rate: 0.9, voice: ""
    }, s.tts || {});
    s.keys = s.keys || {};
    return s;
  }


  /* 复制到剪贴板：优先 Clipboard API，file:// 或旧浏览器降级 */
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; })
        .catch(function () { return legacyCopy(txt); });
    }
    return Promise.resolve(legacyCopy(txt));
  }
  function legacyCopy(txt) {
    try {
      var ta = document.createElement("textarea");
      ta.value = txt; ta.style.position = "fixed"; ta.style.left = "-9999px"; ta.style.top = "0";
      document.body.appendChild(ta); ta.focus(); ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* ---------------- 小工具 ---------------- */
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }
  function mmss(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function normWord(w) {
    w = String(w || "").toLowerCase().replace(/[^a-z\-' ]/g, "").trim();
    if (w.length > 4) {
      if (/ies$/.test(w)) return w.slice(0, -3) + "y";
      if (/(ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
      if (/s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
      if (/ied$/.test(w)) return w.slice(0, -3) + "y";
      if (/ed$/.test(w)) return w.slice(0, /eed$/.test(w) ? -1 : -2);
      if (/ing$/.test(w)) return w.slice(0, /ing$/.test(w) ? -3 : -3);
    }
    return w;
  }
  var IRREG = { has: "have", was: "be", were: "be", is: "be", are: "be", went: "go", gone: "go", made: "make", took: "take", taken: "take", gave: "give", given: "give", found: "find", thought: "think", brought: "bring", held: "hold", kept: "keep", left: "leave", lost: "lose", paid: "pay", said: "say", saw: "see", seen: "see", sold: "sell", sent: "send", spent: "spend", stood: "stand", told: "tell", wrote: "write", written: "write", children: "child", people: "person", men: "man", women: "woman" };
  function lemma(w) { var k = String(w || "").toLowerCase().trim(); return IRREG[k] || normWord(k); }

  function mixHTML(text) {
    // 中英混排：英文正常、中文灰一点，便于扫读
    var out = "", buf = "", cur = null;
    for (var i = 0; i < text.length; i++) {
      var isC = CJK.test(text[i]);
      if (cur === null) { cur = isC; buf = text[i]; continue; }
      if (isC === cur) { buf += text[i]; }
      else { out += cur ? '<span class="zh">' + esc(buf) + "</span>" : esc(buf); cur = isC; buf = text[i]; }
    }
    if (buf) out += cur ? '<span class="zh">' + esc(buf) + "</span>" : esc(buf);
    return out.replace(/\n/g, "<br>");
  }

  /* ---------------- 数据索引 ---------------- */
  function indexAnswerKey(obj) {
    var m = {};
    (obj && obj.questions || []).forEach(function (q) { m[q.no] = q; });
    return m;
  }

  /* ---- 懒笔记解析索引 ---- */
  /* 题干 / 选项也当作"段落"来标注：paraId 用 q<no>s / q<no>o<X> */
  function qpid(no, kind) { return "q" + no + (kind || "s"); }

  function lazyQ(no) { return (LZ && LZ.q && LZ.q[no]) || null; }

  function lazySec(no, lz) {
    lz = lz || LZ;
    if (!lz || !lz.secs) return null;
    var ks = Object.keys(lz.secs);
    for (var i = 0; i < ks.length; i++) {
      var s = lz.secs[ks[i]];
      if (s && s.n && s.n.indexOf(+no) >= 0) return s;
    }
    return null;
  }

  /* 段落 → 译文：先按序号对齐（docx 与懒笔记通常 1:1），再按文本包含兜底 */
  function paraZhOf(sec, idx, en) {
    if (!sec || !sec.p || !sec.p.length || !en) return "";
    var pair = sec.p[idx];
    if (pair && pair[0] && pair[1] && sameStart(pair[0], en)) return pair[1];
    var key = normEn(en).slice(0, 60);
    for (var i = 0; i < sec.p.length; i++) {
      var p = sec.p[i];
      if (p && p[0] && p[1] && key && normEn(p[0]).indexOf(key) === 0) return p[1];
    }
    return "";
  }
  function normEn(s) { return String(s || "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim(); }
  function sameStart(a, b) { return normEn(a).slice(0, 40) === normEn(b).slice(0, 40); }

  /* 全卷可标注文本表：段落 + 题干 + 选项（供划线/生词/长难句取原文）
   * zh 一起存下来：卡片例句的译文靠「段译按句对齐」拿，不用再回头翻懒笔记。 */
  function buildTextmap() {
    TEXTMAP = {};
    if (!S || !S.paper) return;
    S.paper.sections.forEach(function (sec) {
      sec.texts.forEach(function (h) {
        var lsec = (h.questions && h.questions.length && lazySec(h.questions[0].no)) || null;
        (h.paragraphs || []).forEach(function (p, i) {
          TEXTMAP[p.id] = {
            text: p.en,
            label: [h.title || sec.name, "第" + (i + 1) + "段"].filter(Boolean).join(" · "),
            zh: paraZhOf(lsec, i, p.en)
          };
        });
        (h.questions || []).forEach(function (q) {
          var lq = lazyQ(q.no) || {};
          if (q.stem) TEXTMAP[qpid(q.no, "s")] = { text: q.stem, label: "第 " + q.no + " 题 · 题干", zh: lq.sz || "" };
          (q.options || []).forEach(function (o) {
            var zo = "";
            (lq.o || []).forEach(function (x) { if (!zo && x[0] === o.key) zo = x[2] || ""; });
            TEXTMAP[qpid(q.no, "o" + o.key)] = { text: o.text, label: "第 " + q.no + " 题 · " + o.key + " 项", zh: zo };
          });
        });
      });
    });
  }

  /* 任意卷：paraId -> { en, idx, block }（回填老卡片时用，结果缓存） */
  var PARAMAP = {};
  function parseParagraphs(paper) {
    var key = (paper && (paper.id || paper.title)) || "cur";
    if (PARAMAP[key]) return PARAMAP[key];
    var out = {};
    ((paper && paper.sections) || []).forEach(function (s) {
      (s.texts || []).forEach(function (h) {
        paragraphsOf(h).forEach(function (p, i) {
          if (p && p.id) out[p.id] = { en: p.en, idx: i, block: h };
        });
      });
    });
    PARAMAP[key] = out;
    return out;
  }

  /* PDF 抽取的老解析里残留 LaTeX 转义（\_\_、\[A\]），显示前统一洗掉 */
  function cleanTxt(s) {
    return String(s == null ? "" : s)
      .replace(/\\_/g, "_")
      .replace(/\\\[/g, "[")
      .replace(/\\\]/g, "]")
      .replace(/\\([^a-zA-Z0-9])/g, "$1");
  }

  function indexWordbank(rows) {
    var m = new Map();
    (rows || []).forEach(function (r) {
      var rec = { word: r[0], cefr: r[1], gloss: r[2], freq: r[3] };
      m.set(r[0].toLowerCase(), rec);
      var l = lemma(r[0]);
      if (!m.has("~" + l)) m.set("~" + l, rec);
    });
    return m;
  }
  function wbGet(word) {
    var k = String(word || "").toLowerCase();
    return WB.get(k) || WB.get("~" + lemma(k)) || WB.get("~" + normWord(k)) || null;
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    if (typeof popOpen !== "undefined" && popOpen) closePop();
    buildTextmap();
    computeLocs();
    $("#main").classList.toggle("review", S.mode === "review");
    $("#main").classList.toggle("wdonly", !!(WDONLY && S.mode === "review"));
    document.body.classList.toggle("wdonly", !!(WDONLY && S.mode === "review"));
    var pt = $("#ptitle"); if (pt) pt.textContent = S.paper.title || "";
    renderHeader(); renderNav(); renderPaper(); renderAnnots(); renderSide();
  }

  function renderHeader() {
    var qs = allQuestions();
    var done = qs.filter(function (q) { return S.answers[q.no]; }).length;
    var sc = scoreOf(S.answers);
    var last = S.rounds.length ? S.rounds[S.rounds.length - 1] : null;
    /* 模式名不在这里重复显示：上面 #modes 那组按钮已经有高亮态了 */
    $("#hstat").innerHTML =
      '<span class="pill">已答 <b>' + done + "</b>/" + qs.length + "</span>" +
      '<span class="pill">计时 <b id="clock">' + mmss(S.elapsed) + "</b></span>" +
      (last ? '<span class="pill">上轮' + (last.scopeLabel ? "·" + esc(last.scopeLabel) : "") + ' <b>' + fmt(last.score) + "</b>/" + fmt(last.total) + "</span>" : "");
    $$("#modes button").forEach(function (b) { b.classList.toggle("on", b.dataset.mode === S.mode); });
    $("#btn-submit").style.display = (S.mode === "do" || S.mode === "again") ? "" : "none";
    $("#btn-again").classList.toggle("on", S.mode === "again");
    var bw = $("#btn-wdonly");
    if (bw) {
      bw.style.display = S.mode === "review" ? "" : "none";
      bw.classList.toggle("on", !!WDONLY);
      bw.textContent = WDONLY ? "退出背词" : "只背生词";
      bw.title = WDONLY ? "恢复批注 / 译文 / 划线 / 解析"
        : "背单词模式：只留生词高亮，隐藏批注、答案、译文、划线与解析";
    }
    var sel = $("#scope");
    if (sel) {
      var units = scopeUnits();
      sel.innerHTML = units.map(function (u) {
        return '<option value="' + esc(u.key) + '">' + esc(u.label) + "</option>";
      }).join("");
      sel.value = units.some(function (u) { return u.key === (S.scope || "all"); }) ? (S.scope || "all") : "all";
    }
    var bh = $("#btn-hist");
    if (bh) bh.textContent = "记录 " + S.rounds.length;
    renderStoreBadge();
    /* 顶栏角标 = 三本词书到期之和 + 词根今天要做的（同义在背诵中心里单独显示） */
    var badge = $("#srs-badge");
    var nDue = 0;
    try { nDue = booksDueTotal(); } catch (e) { nDue = 0; }
    if (badge) {
      badge.textContent = nDue ? nDue : "";
      badge.style.display = nDue ? "" : "none";
    }
    var mb = $("#memo-badge");
    if (mb) {
      var rn = 0;
      try { rn = (window.KY && KY.roots && KY.roots.pending) ? KY.roots.pending() : 0; } catch (e) { rn = 0; }
      var sn = 0;
      try { sn = (window.KY && KY.senses && KY.senses.pending) ? KY.senses.pending() : 0; } catch (e) { sn = 0; }
      var all = nDue + rn + sn;
      mb.textContent = all ? all : "";
      mb.style.display = all ? "" : "none";
    }
  }

  /* ---------------- 练习范围 ---------------- */
  function inScope(sec, h) {
    if (!S.scope || S.scope === "all") return true;
    if (S.scope.indexOf("s:") === 0) return sec.id === S.scope.slice(2);
    if (S.scope.indexOf("b:") === 0) return h && h.id === S.scope.slice(2);
    return true;
  }
  function scopeUnits() {
    var out = [{ key: "all", label: "全卷" }];
    S.paper.sections.forEach(function (s) {
      if (s.kind === "reading") {
        s.texts.forEach(function (h) {
          if ((h.questions || []).length) out.push({ key: "b:" + h.id, label: h.title || "Text" });
        });
      } else {
        var fixed = { s1: "完形填空", s2b: "Part B 匹配", s3: "英译汉", s4: "写作" }[s.id];
        out.push({ key: "s:" + s.id, label: fixed || s.name });
      }
    });
    return out;
  }
  function scopeLabel() {
    var lab = "全卷";
    scopeUnits().forEach(function (u) { if (u.key === (S.scope || "all")) lab = u.label; });
    return lab;
  }
  function setScope(key) {
    S.scope = key || "all";
    if (S.scope.indexOf("b:") === 0) S.navOpen[S.scope.slice(2)] = true;
    S.mode = (S.mode === "check" || S.mode === "review") && !S.rounds.length ? "do" : S.mode;
    save(); render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function allQuestions() {
    var out = [];
    S.paper.sections.forEach(function (s) {
      s.texts.forEach(function (h) {
        if (!inScope(s, h)) return;
        (h.questions || []).forEach(function (q) { q._sec = s.id; out.push(q); });
      });
    });
    return out;
  }

  function navGrid(qs) {
    var html = '<div class="nav-grid">';
    qs.forEach(function (q) {
      var cls = "navq";
      var a = S.answers[q.no], key = AKEY[q.no];
      if (a) cls += " answered";
      if (S.mode === "check" && key) cls += (a === key.answer ? " ok" : (a ? " bad" : " blank"));
      html += '<button class="' + cls + '" data-goto="' + q.no + '">' + q.no + "</button>";
    });
    return html + "</div>";
  }

  function renderNav() {
    var html = "";
    S.paper.sections.forEach(function (s) {
      var blocks = s.texts.filter(function (h) { return inScope(s, h); });
      if (!blocks.length) return;
      var shortName = { s1: "完形", s2a: "阅读A", s2b: "匹配", s3: "翻译", s4: "写作" }[s.id] || s.name;
      html += '<div class="nav-sec" title="' + esc(s.name) + '">' + esc(shortName) + "</div>";
      var qs = [];
      blocks.forEach(function (h) { (h.questions || []).forEach(function (q) { qs.push(q); }); });
      if (!qs.length) { html += '<div class="nav-empty">—</div>'; return; }
      if (blocks.length > 1) {                       // 阅读：先按篇分组，点开才出题号
        blocks.forEach(function (h) {
          var hq = h.questions || []; if (!hq.length) return;
          var open = !!S.navOpen[h.id];
          html += '<div class="nav-grp' + (open ? " open" : "") + '" data-grp="' + h.id + '">' +
            "<span>" + esc(h.title || "Text") + "</span><i>" + (open ? "▾" : "▸") + "</i></div>";
          if (open) html += navGrid(hq);
        });
      } else {
        html += navGrid(qs);
      }
    });
    $("#nav").innerHTML = html;
  }

  function paragraphsOf(h) { return h.paragraphs || []; }

  function renderPaper() {
    var html = "";
    S.paper.sections.forEach(function (s) {
      var blocks = s.texts.filter(function (h) { return inScope(s, h); });
      if (!blocks.length) return;
      html += '<section class="sec" id="sec-' + s.id + '"><h2>' + esc(s.name) +
              '<small>' + esc(KIND[s.kind] || "") + "</small></h2>";
      blocks.forEach(function (h) {
        if (h.type === "task") html += taskHTML(h, s);
        else html += textHTML(h, s);
      });
      html += "</section>";
    });
    $("#paper").innerHTML = html;
    applyTimer();
    if (DASH) DASH.sync();
  }

  function onlyBtn(h, s) {
    var key = s.kind === "reading" ? "b:" + h.id : "s:" + s.id;
    if (S.scope === key) return "";
    return '<button class="mini only" data-scope="' + key + '">只做本篇</button>';
  }

  function textHTML(h, s) {
    var qs = h.questions || [];
    var html = '<div class="block" id="b-' + h.id + '">';
    html += '<div class="bhead"><span class="btitle">' + esc(h.title || "") + "</span>" +            '<span class="bmeta">' + qs.length + " 题</span>" + onlyBtn(h, s) + "</div>";
    if (h.directions) html += '<div class="dirs">' + esc(h.directions) + "</div>";
    html += '<div class="passage">';
    /* 段落下方挂懒笔记的段译（仅复盘模式渲染） */
    var lsec = (qs.length && lazySec(qs[0].no)) || null;
    paragraphsOf(h).forEach(function (p, i) {
      html += paraHTML(p.en, p.id, paraZhOf(lsec, i, p.en));
    });
    html += "</div>";
    if (h.images && h.images.length) html += '<div class="figs">' + h.images.map(function (src) {
      return '<img src="' + src + '" alt="图表">';
    }).join("") + "</div>";
    if (s.kind === "matching") html += poolHTML(qs);
    html += '<div class="qs">';
    qs.forEach(function (q) { html += qHTML(q, s); });
    html += "</div></div>";
    return html;
  }

  function poolHTML(qs) {
    var pool = (qs[0] && qs[0].options) || [];
    return '<div class="pool"><div class="pool-t">备选（7 选 5）</div>' +
      pool.map(function (o) {
        return '<div class="pool-i"><b>' + o.key + "</b>" + esc(o.text) + "</div>";
      }).join("") + "</div>";
  }

  function taskHTML(h, s) {
    var html = '<div class="block task" id="b-' + h.id + '">';
    html += '<div class="bhead"><span class="btitle">' + esc(h.title) + "</span><span class=\"bmeta\">" + esc(KIND[s.kind] || "") + "</span></div>";
    if (h.directions) html += '<div class="dirs">' + esc(h.directions) + "</div>";
    if (h.prompt && h.prompt.length) html += '<div class="passage small">' + h.prompt.map(function (t) {
      return "<p>" + esc(t) + "</p>";
    }).join("") + "</div>";
    if (h.images && h.images.length) html += '<div class="figs">' + h.images.map(function (src) {
      return '<img src="' + src + '" alt="图表">';
    }).join("") + "</div>";
    var draft = S.drafts && S.drafts[h.no] ? S.drafts[h.no] : "";
    html += '<textarea class="draft" data-task="' + h.no + '" placeholder="在这里写译文/作文草稿（自动保存）">' + esc(draft) + "</textarea>";
    html += "</div>";
    return html;
  }

  function paraHTML(text, pid, zh) {
    var h = '<p class="para" data-para="' + pid + '">' + paint(text, pid) + "</p>";
    /* 译文只在复盘出现，且紧贴在原文段落下方；背单词模式一律不渲染 */
    if (zh && S.mode === "review" && !WDONLY) h += '<p class="para-zh">' + esc(zh) + "</p>";
    return h;
  }

  /* 标注分层：做题只显示自己划的加粗/下划线；订正外加生词；只有复盘才出定位高亮 */
  var SHOW = { do: { mark: 1 }, check: { mark: 1, voc: 1 }, review: { mark: 1, voc: 1, hit: 1, loc: 1, syn: 1, cmp: 1, long: 1, annot: 1 }, again: {} };

  function overlays(pid) {
    var list = [], show = WDONLY ? { voc: 1 } : (SHOW[S.mode] || {});
    if (show.mark) S.marks.forEach(function (m) {
      if (m.paraId === pid) list.push({ s: m.start, e: m.end, cls: "mk-" + m.type });
    });
    if (show.voc) S.vocab.forEach(function (v, i) {
      if (v.paraId === pid) list.push({ s: v.start, e: v.end, cls: "mk-voc", v: i });
    });
    if (show.long) S.longs.forEach(function (l, i) {
      var sps = (l.spans && l.spans.length) ? l.spans
        : (l.paraId && l.end > l.start ? [{ paraId: l.paraId, start: l.start, end: l.end }] : []);
      sps.forEach(function (sp) {
        if (sp.paraId === pid && sp.end > sp.start) list.push({ s: sp.start, e: sp.end, cls: "mk-long", l: i });
      });
    });
    if (show.annot && S.annots) S.annots.forEach(function (a, i) {
      if (a.paraId === pid && a.end > a.start) list.push({ s: a.start, e: a.end, cls: "mk-annot", an: i });
    });
    /* 精确到句的定位高亮（懒笔记）——优先于按题整段匹配的旧兜底 */
    if (show.loc && LOCS[pid]) LOCS[pid].forEach(function (l) {
      list.push({ s: l.s, e: l.e, cls: "mk-loc", loc: l.no });
    });
    /* 手动框选的同义组：只在用户标过的那几段上高亮（不再按题自动识别） */
    if (show.syn) {
      (mySynMarks()[pid] || []).forEach(function (l) {
        list.push({ s: l.s, e: l.e, cls: "mk-syn", synG: l.gid });
      });
    }
    /* 对比面板里选中某个选项时，它在原文的对应片段同步标出 */
    if (show.cmp && CMP.pid === pid) CMP.spans.forEach(function (sp) {
      list.push({ s: sp.s, e: sp.e, cls: "mk-cmpsyn" });
    });
    if (show.hit && S.hits[pid]) S.hits[pid].forEach(function (hh) {
      if (LOCINFO[hh.q]) return;   /* 这题已经有精确句定位，不再整段刷绿 */
      list.push({ s: hh.s, e: hh.e, cls: "mk-hit" });
    });
    return list.filter(function (o) { return o.e > o.s; });
  }

  function paint(text, pid) {
    var ov = overlays(pid).sort(function (a, b) { return a.s - b.s || b.e - a.e; });
    if (!ov.length) return esc(text);
    var pts = { 0: 1 };
    pts[text.length] = 1;
    ov.forEach(function (o) { pts[Math.max(0, o.s)] = 1; pts[Math.min(text.length, o.e)] = 1; });
    var keys = Object.keys(pts).map(Number).sort(function (a, b) { return a - b; });
    var out = "";
    for (var i = 0; i < keys.length - 1; i++) {
      var a = keys[i], b = keys[i + 1];
      if (b <= a) continue;
      var cls = [], voc = null, lng = null, an = null, loc = null, synp = null, head = false;
      ov.forEach(function (o) {
        if (o.s <= a && o.e >= b) {
          cls.push(o.cls);
          if (o.cls === "mk-voc") voc = o.v;
          if (o.cls === "mk-long") lng = o.l;
          if (o.cls === "mk-annot") an = o.an;
          if (o.cls === "mk-syn" && o.synG) synp = o;
          if (o.cls === "mk-loc") { loc = o.loc; if (o.s === a) head = true; }
        }
      });
      if (head) cls.push("loc-head");
      var attr = (voc != null ? ' data-vocab="' + voc + '"' : "") + (lng != null ? ' data-long="' + lng + '"' : "") +
                 (an != null ? ' data-an="go:' + an + '"' : "") +
                 (loc != null ? ' data-locq="' + loc + '"' : "") +
                 (synp ? ' data-synpair="' + esc(synp.synG) + '"' : "");
      var seg = esc(text.slice(a, b));
      out += cls.length ? '<span class="' + cls.join(" ") + '"' + attr + ">" + seg + "</span>" : seg;
      /* 角标只在批注区间结束时补一次，跟左侧卡片的编号对齐 */
      if (an != null && S.annots && b >= S.annots[an].end) {
        out += '<sup class="an-n" data-an="go:' + an + '">' + (an + 1) + "</sup>";
      }
    }
    return out;
  }

  /* 选项在懒笔记里的译文（lq.o = [key, en, zh]）；懒笔记没给时用单词库兜底（完形题选项是单词） */
  function optZhOf(lq, key, en) {
    if (lq && lq.o && lq.o.length) {
      for (var i = 0; i < lq.o.length; i++) {
        var it = lq.o[i];
        if (it && it[0] === key && it[2]) return it[2];
      }
    }
    /* 兜底：单词选项查高频词库（"illusion" -> 释义） */
    var w = String(en || "").trim();
    if (w && /^[A-Za-z][A-Za-z' -]*$/.test(w) && w.split(/\s+/).length <= 3) {
      var rec = wbGet(w);
      if (rec && rec.gloss) return String(rec.gloss).replace(/…$/, "");
    }
    return "";
  }

  function qHTML(q, s) {
    var key = AKEY[q.no] || {};
    var lq = lazyQ(q.no) || {};
    var picked = S.answers[q.no] || "";
    var checking = S.mode === "check";
    var canPick = S.mode === "do" || S.mode === "again";
    var isReview = S.mode === "review";
    var revShow = isReview && !WDONLY;      /* 背单词模式：题干/选项译文、解析入口都不出 */
    var cls = "q";
    if (checking) cls += picked ? (picked === key.answer ? " right" : " wrong") : " blank";
    var html = '<div class="' + cls + '" data-q="' + q.no + '" id="q-' + q.no + '">';
    /* 题干也能划线/标生词/摘长难句 */
    var sid = qpid(q.no, "s");
    html += '<div class="qline"><span class="qno">' + q.no + '</span><span class="stem" data-para="' + sid + '">' +
      paint(q.stem || "", sid) + "</span></div>";
    /* 复盘模式：题干下方紧跟中文翻译（懒笔记 sz） */
    if (revShow && lq.sz) html += '<div class="stem-zh">' + esc(lq.sz) + "</div>";
    html += '<div class="opts' + (s.kind === "matching" ? " narrow" : "") + '">';
    (q.options || []).forEach(function (o) {
      var c = "opt", oid = qpid(q.no, "o" + o.key);
      if (picked === o.key && !checking) c += " picked";
      if (checking && key.answer && !WDONLY) {
        if (o.key === key.answer) c += " is-answer";
        else if (picked === o.key) c += " is-wrong";
      }
      var body = "<i>" + o.key + '</i><span class="opt-en" data-para="' + oid + '">' + paint(o.text, oid) + "</span>";
      /* 复盘模式：每个选项英文下方紧跟中文翻译（懒笔记） */
      var ozh = revShow ? optZhOf(lq, o.key, o.text) : "";
      if (ozh) body += '<span class="opt-zh">' + esc(ozh) + "</span>";
      html += canPick
        ? '<button class="' + c + '" data-pick="' + q.no + '" data-k="' + o.key + '">' + body + "</button>"
        : '<div class="' + c + ' static">' + body + "</div>";
    });
    html += "</div>";
    if (checking && !WDONLY) html += fbHTML(q, key, picked);
    if (revShow) {
      var hasLoc = (lq.r || []).some(function (row) { return row.type === "locate"; }) ||
        (key.fields && key.fields["定位"]);
      html += '<div class="qfoot"><button class="mini" data-ana="' + q.no + '">解析</button>' +
        (hasLoc ? '<button class="mini" data-loc="' + q.no + '">定位原文</button>' : "") + "</div>";
    }
    html += "</div>";
    return html;
  }

  function fbHTML(q, key, picked) {
    if (!key.answer) return '<div class="fb">（题库里没有这道题的答案，无法判分）</div>';
    if (!picked) return '<div class="fb">未作答 · 正确答案 <b class="ok">' + key.answer + "</b></div>";
    if (picked === key.answer) return '<div class="fb ok">✓ 选对了 <b>' + key.answer + "</b> · " + esc(typeLabel(key.type)) + "</div>";
    var tag = tagOf((key.optionNotes || {})[picked]);
    return '<div class="fb bad">✗ 你选 <b>' + picked + "</b>" + (tag ? "（" + esc(tag) + "）" : "") +
      ' · 正确答案 <b class="ok">' + key.answer + "</b></div>";
  }

  function renderSide() {
    var side = $("#side");
    var show = S.mode === "review";
    side.classList.toggle("on", show);
    if (!show) return;
    var st = stats();
    var html = "";
    html += '<div class="side-tabs"><button class="on" data-tab="st">统计</button><button data-tab="vo">生词 ' + st.words + "</button><button data-tab=\"lo\">长难句 " + st.longs + "</button></div>";
    html += '<div class="side-body">';
    html += '<div class="stat-box"><div class="big">' + (st.words + st.longs) + '</div><div class="cap">总知识点</div>' +
      '<div class="row"><span>单词去重</span><b>' + st.words + "</b></div>" +
      '<div class="row"><span>长难句</span><b>' + st.longs + "</b></div>" +
      '<div class="row"><span>错题</span><b>' + st.wrong + "</b></div>" +
      '<div class="row"><span>本轮正确率</span><b>' + st.rate + "%</b></div></div>" +
      '<button class="wide ghost" id="btn-wrong" style="margin-top:6px">错题聚类 · ' + st.wrong + " 题</button>";
    var bt = st.byType;
    var keys = Object.keys(bt).sort(function (a, b) { return bt[a].n - bt[b].n; }).reverse();
    if (keys.length) {
      html += '<div class="panel"><div class="pt">题型正确率</div>';
      keys.forEach(function (k) {
        var p = bt[k].n ? Math.round(bt[k].r / bt[k].n * 100) : 0;
        html += '<div class="bar"><span class="bl">' + esc(k) + "</span>" +
          '<span class="bt"><i style="width:' + p + '%"></i></span>' +
          '<span class="bn">' + bt[k].r + "/" + bt[k].n + "</span></div>";
      });
      html += "</div>";
    }
    if (st.rounds.length > 1) {
      html += '<div class="panel"><div class="pt">历次得分</div>';
      st.rounds.forEach(function (r) {
        var p = r.total ? Math.round(r.score / r.total * 100) : 0;
        html += '<div class="bar"><span class="bl" title="' + esc(r.scopeLabel || "") + '">第' + r.n + "轮</span>" +
          '<span class="bt"><i style="width:' + p + '%"></i></span>' +
          '<span class="bn">' + fmt(r.score) + "</span></div>";
      });
      html += '<button class="mini" data-hist="1" style="width:100%;margin-top:4px">全部记录 / 删除</button></div>';
    }
    var ps = SRS.plan(srsLoad(), Date.now(), srsLoad().cfg);
    html += '<div class="panel"><div class="pt">间隔复习（FSRS）</div>' +
      '<div class="srs-line"><span>今日到期</span><b>' + ps.dueAll + "</b></div>" +
      '<div class="srs-line"><span>待学新词</span><b>' + ps.newAll + "</b></div>" +
      '<div class="srs-line"><span>已掌握</span><b>' + ps.known + "</b></div>" +
      '<button class="wide" id="btn-srs-start">开始背单词' + (ps.dueAll ? " · " + ps.dueAll : "") + "</button></div>";
    if (ST && ST.getStatus().mode !== "dir") {
      html += '<div class="hint" style="margin:2px 0 8px">数据已保存在浏览器（重启不丢）；点顶栏【数据】可再写一份本地文件，一次设置后每次改动自动同步。</div>';
    }
    html += '<button class="wide" id="btn-list">复制打卡清单</button>';
    html += '<button class="wide ghost" id="btn-export">导出备份 JSON</button>';
    html += '<button class="wide ghost" id="btn-word">导出 Word（.doc）</button>';
    html += "</div>";
    side.innerHTML = html;
  }

  function stats() {
    var wset = {};
    S.vocab.forEach(function (v) { wset[lemma(v.headword)] = 1; });
    var sc = scoreOf(S.answers);
    var byType = {};
    allQuestions().forEach(function (q) {
      var k = AKEY[q.no]; if (!k) return;
      var t = typeLabel(k.type);
      byType[t] = byType[t] || { r: 0, n: 0 };
      byType[t].n++;
      if (S.answers[q.no] === k.answer) byType[t].r++;
    });
    return {
      words: Object.keys(wset).length, longs: S.longs.length,
      wrong: sc.wrong, rate: sc.total ? Math.round(sc.got / sc.total * 100) : 0,
      byType: byType, rounds: S.rounds
    };
  }

  function scoreOf(answers) {
    var got = 0, total = 0, right = 0, wrong = 0, blank = 0, streak = 0, best = 0, dist = {};
    allQuestions().forEach(function (q) {
      var k = AKEY[q.no]; if (!k) return;
      var w = SCORE[q._sec] || 0;
      total += w;
      var a = answers[q.no];
      if (!a) { blank++; streak = 0; return; }
      if (a === k.answer) { got += w; right++; streak++; best = Math.max(best, streak); }
      else {
        wrong++; streak = 0;
        var tag = effTag(q.no, tagOf((k.optionNotes || {})[a]));
        if (tag && tag !== "正解") dist[tag] = (dist[tag] || 0) + 1;
      }
    });
    return { got: got, total: total, right: right, wrong: wrong, blank: blank, best: best, dist: dist };
  }
  function fmt(n) { return Math.round(n * 10) / 10; }

  /* 从选项归因里抽出错因标签：阅读是「偷换概念 …」，完形是「afraid ✗ 荒谬不合逻辑 …」 */
  var TAG_LIST = ["偷换概念", "无中生有", "过度推断", "答非所问", "以偏概全", "张冠李戴",
                  "正反混淆", "范围扩大", "范围缩小", "因果倒置", "绝对化", "无据推断", "同义替换"];
  var TAGS = new RegExp("(" + TAG_LIST.join("|") + ")");
  function tagOf(note) {
    if (!note) return "";
    if (/✓/.test(note)) return "正解";
    var m = note.match(/✗\s*([^\s，。；、]{2,10})/);
    if (m) return m[1];
    m = note.match(TAGS);
    return m ? m[1] : "";
  }
  /* 用户可以在答案库的自动归因之上改错因：改过的存 S.etags[题号]。
   * 聚类、交卷小结都走这里，保证「我改过的」和「自动判的」是同一套口径。 */
  function effTag(no, fallback) {
    var c = S && S.etags && S.etags[no];
    return (c && String(c).trim()) ? String(c).trim() : (fallback || "");
  }
  function myTags() {
    var seen = {}, out = TAG_LIST.slice();
    TAG_LIST.forEach(function (t) { seen[t] = 1; });
    Object.keys((S && S.etags) || {}).forEach(function (no) {
      var t = String(S.etags[no] || "").trim();
      if (t && !seen[t]) { seen[t] = 1; out.push(t); }
    });
    return out;
  }

  /* ---------------- 错题聚类（复盘用） ----------------
   * 两个维度：题型（命题人考什么）+ 错因（我为什么错）。
   * 错因来自答案库每个选项的归因文字（tagOf），没有归因的归到「未归类」。
   * 聚类本身不改数据，只做跳转 / 顺序刷，避免误伤已经交卷的答案。 */
  var WCB = false;    /* 是否把「未作答」也算进来 */
  function wrongClusters() {
    var byType = {}, byTag = {}, list = [], typeTotal = {};
    allQuestions().forEach(function (q) {
      var k = AKEY[q.no];
      if (!k || !k.answer) return;
      var t = typeLabel(k.type);
      typeTotal[t] = (typeTotal[t] || 0) + 1;
      var a = S.answers[q.no] || "";
      if (a === k.answer) return;
      if (!a && !WCB) return;
      var note = a ? ((k.optionNotes || {})[a] || "") : "";
      var tag = effTag(q.no, a ? (tagOf(note) || "未归类") : "未作答");
      if (tag === "正解") tag = "未归类";
      var rec = { no: +q.no, picked: a, ans: k.answer, type: t, tag: tag,
                  auto: a ? (tagOf(note) || "未归类") : "未作答",
                  mine: !!(S.etags && S.etags[q.no] && S.etags[q.no] !== (a ? (tagOf(note) || "未归类") : "未作答")),
                  stem: String(q.stem || "").replace(/\s+/g, " ").slice(0, 40), note: note };
      list.push(rec);
      (byType[t] = byType[t] || []).push(rec);
      (byTag[tag] = byTag[tag] || []).push(rec);
    });
    list.sort(function (x, y) { return x.no - y.no; });
    return { list: list, byType: byType, byTag: byTag, typeTotal: typeTotal };
  }

  var WCQ = [];
  /* 只给「题号 + 另一个维度的标签」，正确选项和我选了什么都不写出来——
   * 复盘时先看见 B 或 D，重刷就变成认字母而不是读文章了。
   * 说「自己选了什么」在【看解析】里，说「答案」在【看答案】里。
   * alt=1 时标签换成题型（按错因分组里，错因已经写在组标题上了）。 */
  function wcChip(r, alt) {
    return '<span class="wc-item">' +
      '<button class="wc-chip" data-wc="jump:' + r.no + '">' +
      "<b>" + r.no + "</b>" +
      '<span class="wc-why' + (r.mine && !alt ? " mine" : "") + '">' + esc(alt ? r.type : r.tag) + "</span></button>" +
      '<button class="wc-ed" data-wc="etag:' + r.no + '" title="改这道题的错因（可自定义）">改</button>' +
      "</span>";
  }
  function wcGroup(title, arr, total, gi, withTotal, alt) {
    var p = total ? Math.round(arr.length / total * 100) : 0;
    return '<div class="wc-grp"><div class="gh"><b>' + esc(title) + "</b>" +
      '<span class="n">' + arr.length + (withTotal && total ? "/" + total : "") + "</span>" +
      '<span class="bar" title="' + p + '%"><i style="width:' + Math.min(100, p) + '%"></i></span>' +
      '<span class="pc">' + p + "%</span>" +
      '<button class="go" data-wc="drill:' + gi + '">顺序刷</button></div>' +
      '<div class="wc-chips">' + arr.map(function (r) { return wcChip(r, alt); }).join("") + "</div></div>";
  }

  function openWrong() {
    var c = wrongClusters();
    if (!c.list.length) { toast(WCB ? "这轮没有错题" : "这轮没有选错的题（想连空题一起看，点右上「含未作答」）"); return; }
    var sc = scoreOf(S.answers);
    var tot = sc.right + sc.wrong + sc.blank;
    var h = '<div class="wc-h"><b>错题聚类</b><span>错 ' + sc.wrong + " 题 · 答对 " + sc.right + "/" + tot +
      " 题（按题数，不是分值）· 点「改」可把错因换成自己的说法</span>" +
      '<button class="wc-chip" data-wc="blank" style="margin-left:auto">' +
      (WCB ? "已含未作答 " + sc.blank + " 题" : "含未作答 " + sc.blank + " 题") + "</button></div>";

    WCQ = [];
    h += '<div class="wc-sec"><div class="t">按题型（命题人考什么）</div>';
    Object.keys(c.byType).sort(function (a, b) { return c.byType[b].length - c.byType[a].length; })
      .forEach(function (t) {
        WCQ.push(c.byType[t].map(function (r) { return r.no; }));
        h += wcGroup(t, c.byType[t], c.typeTotal[t] || 0, WCQ.length - 1, true);
      });
    h += "</div>";

    h += '<div class="wc-sec"><div class="t">按错因（我为什么错）</div>';
    Object.keys(c.byTag).sort(function (a, b) { return c.byTag[b].length - c.byTag[a].length; })
      .forEach(function (t) {
        WCQ.push(c.byTag[t].map(function (r) { return r.no; }));
        h += wcGroup(t, c.byTag[t], c.list.length, WCQ.length - 1, false, true);
      });
    h += "</div>";

    h += '<div class="wd-f"><button class="mini" data-wc="copy">复制错题清单</button>' +
      '<button class="mini" data-wc="all">按题号顺序刷全部</button>' +
      '<button class="mini grow" data-close="1">关闭</button></div>';
    modal(h, { wide: true });
  }

  /* ---------- 改 / 自定义错因 ----------
   * 自动归因只认答案库的用词；同一道题为什么错，本人往往有更准的说法。
   * 自定义标签只覆盖这一道题（S.etags[题号]），不碰答案库，交卷数据也不受影响。 */
  function openETag(no) {
    var k = AKEY[no] || {};
    var picked = S.answers[no] || "";
    var auto = picked ? (tagOf((k.optionNotes || {})[picked]) || "未归类") : "未作答";
    var cur = (S.etags && S.etags[no]) || "";
    var list = myTags();
    var h = '<div class="et" data-no="' + no + '"><h3>第 ' + no + " 题 · 错因</h3>" +
      '<p class="et-sub">答案库判的是「' + esc(auto) + "」。可以改成自己的说法，比如「没定位到」「句子读反了」「选项没读完」；" +
      "改完聚类会按新标签重排，只影响第 " + no + " 题。</p>" +
      '<input id="et-in" class="et-in" value="' + esc(cur) + '" placeholder="写一个你自己的错因，回车保存" autocomplete="off">' +
      '<div class="et-sug">' + list.map(function (t) {
        return '<button class="et-tag' + (t === cur ? " on" : "") + '" data-wc="eset:' + no + ":" + encodeURIComponent(t) + '">' +
          esc(t) + "</button>";
      }).join("") + "</div>" +
      '<div class="af"><button class="mini primary" data-wc="esave:' + no + '">保存</button>' +
      '<button class="mini" data-wc="eclear:' + no + '">恢复自动判定</button>' +
      '<button class="mini grow" data-close="1">取消</button></div></div>';
    modal(h);
    setTimeout(function () { var i = $("#et-in"); if (i) { i.focus(); i.select(); } }, 30);
  }
  function etagSave(no, tag) {
    tag = String(tag || "").trim().slice(0, 12);
    S.etags = S.etags || {};
    if (!tag) delete S.etags[no];
    else S.etags[no] = tag;
    save(); closeModal(); openWrong();
    toast(tag ? "第 " + no + " 题错因已改为「" + tag + "」" : "第 " + no + " 题已恢复自动判定");
  }

  /* 顺序刷：逐题跳转 + 闪一下 + 可当场看解析；不改作答数据 */
  var WORQ = null;
  function startWrongDrill(nos) {
    if (!nos || !nos.length) return;
    WORQ = { nos: nos.slice(), i: 0, ans: false };
    closeModal();
    wrqJump(0);
  }
  function wrqJump(i) {
    if (!WORQ) return;
    WORQ.i = Math.max(0, Math.min(WORQ.nos.length - 1, i));
    WORQ.ans = false;   /* 换题就把答案收起来，别顺手把下一题答案也漏了 */
    var no = WORQ.nos[WORQ.i];
    goTo(no);
    var el = $("#q-" + no);
    if (el) {
      $$(".q.hot").forEach(function (x) { x.classList.remove("hot"); });
      el.classList.add("mk-hot");
      setTimeout(function () { el.classList.remove("mk-hot"); }, 1500);
    }
    renderWrq();
  }
  function renderWrq() {
    var bar = $("#wrq");
    if (!bar) return;
    if (!WORQ) { bar.hidden = true; return; }
    bar.hidden = false;
    var no = WORQ.nos[WORQ.i];
    var k = AKEY[no] || {};
    bar.innerHTML = "<span>错题重刷 <b>" + (WORQ.i + 1) + " / " + WORQ.nos.length + "</b> · 第 " + no + " 题" +
      (WORQ.ans && k.answer ? "（答案 " + esc(k.answer) + "）" : "") + "</span>" +
      '<button data-wc="prev">上一题</button><button data-wc="next">下一题</button>' +
      (k.answer ? '<button data-wc="ans">' + (WORQ.ans ? "收起答案" : "看答案") + "</button>" : "") +
      '<button data-wc="ana:' + no + '">看解析</button><button data-wc="exit">退出</button>';
  }

  /* 仪表盘工具激活时：点单词直接加粗 / 划线（优先于定位跳转与点词翻译） */
  document.addEventListener("click", function (e) {
    if (!DASH) return;
    var tl = DASH.tool();
    if (tl !== "bold" && tl !== "ul") return;
    var para = e.target.closest && e.target.closest("#paper [data-para]");
    if (!para) return;
    var sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && String(sel).trim()) return;
    var info = wordAtPoint(e.clientX, e.clientY);
    if (!info) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hideToolbar();
    dashWord(info, tl === "bold" ? "bold" : "underline");
  });

  /* ---------------- 定位句：对比面板 / 跳转 / 返回条 ---------------- */
  document.addEventListener("click", function (e) {
    var bar = e.target.closest("[data-locbar]");
    if (bar) {
      var b = bar.dataset.locbar;
      if (b === "back") { var no = lastLocNo; hideLocBar(); openAnalysis(no); }
      if (b === "close") { hideLocBar(); }
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    /* 对比面板上的操作 */
    var cm = e.target.closest("[data-cmp]");
    if (cm) {
      var act = String(cm.dataset.cmp || "");
      e.preventDefault();
      e.stopImmediatePropagation();
      if (act === "close") { closeCompare(); return; }
      if (act === "ana") { var cn = CMP.no; closeCompare(); openAnalysis(cn); return; }
      if (act === "go") { locGo(CMP.no, { fromAnalysis: true }); return; }
      if (act.indexOf("open:") === 0) { openCompare(act.slice(5)); return; }
      return;
    }
    var co = e.target.closest("[data-cmpopt]");
    if (co) {
      e.preventDefault();
      e.stopImmediatePropagation();
      pickCmpOpt(co.dataset.cmpopt);
      return;
    }
    var go = e.target.closest("[data-locgo]");
    if (go) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeCompare();
      locGo(go.dataset.locgo, { fromAnalysis: !!go.closest(".sheet") });
      return;
    }
    /* 手动同义组的高亮：点它看这一组（a=b=c 也一次看全），不是整句对比 */
    var sy = e.target.closest("[data-synpair]");
    if (sy && S && S.mode === "review") {
      if (DASH && DASH.tool && DASH.tool() !== "select") return;
      var sel0 = window.getSelection();
      if (sel0 && !sel0.isCollapsed && String(sel0).trim()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openSynGroupPop(sy.getAttribute("data-synpair"), e.clientX, e.clientY, sy.getBoundingClientRect());
      return;
    }
    var lc = e.target.closest(".mk-loc");
    if (lc && lc.dataset.locq) {
      /* 正在用加粗 / 划线 / 画笔时不抢点击；正在拖选文字也不抢 */
      if (DASH && DASH.tool && DASH.tool() !== "select") return;
      var sel = window.getSelection();
      if (sel && !sel.isCollapsed && String(sel).trim()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openCompare(lc.dataset.locq);
      return;
    }
  });

  /* 解析里的同义替换行：一键收进「我的同义生词本」 */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-mypair]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var v = String(b.dataset.mypair || "").split("|");
    var a = decodeURIComponent(v[0] || ""), bb = decodeURIComponent(v[1] || "");
    if (myAddPair(a, bb, { no: +b.dataset.myno || 0, from: "解析 · 同义替换" })) {
      b.textContent = "✓"; b.disabled = true; b.classList.add("done");
      toast("已收入同义生词本：" + a + " ↔ " + bb);
    }
  });

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-wc]");
    if (!b) return;
    var v = String(b.dataset.wc || "").split(":");
    var act = v[0], arg = v[1];
    if (act === "blank") { WCB = !WCB; openWrong(); return; }
    if (act === "etag") { openETag(+arg); return; }
    if (act === "eset") {
      var v2 = String(b.dataset.wc || "").split(":");
      etagSave(+v2[1], decodeURIComponent(v2.slice(2).join(":")));
      return;
    }
    if (act === "esave") { etagSave(+arg, $("#et-in") ? $("#et-in").value : ""); return; }
    if (act === "eclear") { etagSave(+arg, ""); return; }
    if (act === "jump") { closeModal(); goTo(arg); var el = $("#q-" + arg); if (el) { el.classList.add("mk-hot"); setTimeout(function () { el.classList.remove("mk-hot"); }, 1500); } return; }
    if (act === "drill") { startWrongDrill(WCQ[+arg] || []); return; }
    if (act === "all") { startWrongDrill(wrongClusters().list.map(function (r) { return r.no; })); return; }
    if (act === "prev") { wrqJump(WORQ ? WORQ.i - 1 : 0); return; }
    if (act === "next") { wrqJump(WORQ ? WORQ.i + 1 : 0); return; }
    if (act === "ans") { if (WORQ) { WORQ.ans = !WORQ.ans; renderWrq(); } return; }
    if (act === "ana") { openAnalysis(arg); return; }
    if (act === "exit") { WORQ = null; renderWrq(); return; }
    if (act === "copy") {
      var c = wrongClusters();
      var txt = "错题 " + c.list.length + " 题（不带答案、不带我当时的选项，自己再做一遍）\n" + c.list.map(function (r) {
        return r.no + ".　[" + r.type + "·" + r.tag + "] " + r.stem;
      }).join("\n");
      copyText(txt).then(function (ok) { toast(ok ? "已复制错题清单" : "复制失败"); });
      return;
    }
  });

  /* ---------------- 计时 ---------------- */
  function applyTimer() {
    clearInterval(timer);
    if (S.mode !== "do" && S.mode !== "again") return;
    timer = setInterval(function () {
      S.elapsed++;
      var c = $("#clock"); if (c) c.textContent = mmss(S.elapsed);
      if (S.elapsed % 20 === 0) save();
    }, 1000);
  }

  /* ---------------- 交互 ---------------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("button, [data-close], [data-vocab], [data-scope], [data-grp], [data-srs], [data-long], [data-syn], [data-an], [data-memo]");
    if (!t) return;
    if (t.dataset.an) { annotAct(t.dataset.an, t); return; }
    if (t.dataset.memo) { memoAct(t.dataset.memo); return; }
    if (t.dataset.srs) { srsAct(t.dataset.srs, t); return; }
    if (t.dataset.syn) { synAct(t.dataset.syn, t); return; }
    if (t.dataset.pop) { popAct(t.dataset.pop); return; }
    if (t.dataset.pick) { pick(t.dataset.pick, t.dataset.k); return; }
    if (t.dataset.mode) { setMode(t.dataset.mode); return; }
    if (t.dataset.goto) { goTo(t.dataset.goto); return; }
    if (t.dataset.grp) { S.navOpen[t.dataset.grp] = !S.navOpen[t.dataset.grp]; save(); renderNav(); return; }
    if (t.dataset.scope) { setScope(t.dataset.scope); return; }
    if (t.dataset.ana) { openAnalysis(t.dataset.ana); return; }
    if (t.dataset.loc) { locate(t.dataset.loc); return; }
    if (t.dataset.vocab != null) { showVocabCard(+t.dataset.vocab); return; }
    if (t.dataset.long != null) { openLongCard(+t.dataset.long); return; }
    if (t.id === "btn-submit") { submit(); return; }
    if (t.id === "btn-again") { startAgain(); return; }
    if (t.id === "btn-wdonly") {
      WDONLY = S.mode === "review" ? !WDONLY : false;
      hideToolbar(); closePop(); render();
      toast(WDONLY ? "背单词模式：只留生词，其余都收起来了" : "已恢复批注 / 译文 / 划线 / 解析");
      return;
    }
    if (t.id === "btn-hist") { openHistory(); return; }
    if (t.id === "btn-comp") { if (window.KY && KY.comp) KY.comp.open(); return; }
    if (t.id === "btn-memo") { openMemo(); return; }
    if (t.id === "btn-srs") { openSRS(); return; }
    if (t.id === "btn-syn") { openSyn(); return; }
    if (t.id === "btn-data") { openData(); return; }
    if (t.id === "btn-annot") { $("#afile").click(); return; }
    if (t.id === "btn-srs-start") { openSRS(); return; }
    if (t.id === "btn-wrong") { openWrong(); return; }
    if (t.dataset.hist) { openHistory(); return; }
    if (t.dataset.viewround != null) { viewRound(+t.dataset.viewround); return; }
    if (t.dataset.delround != null) { delRound(+t.dataset.delround); return; }
    if (t.id === "btn-hclear") { clearRounds(); return; }
    if (t.id === "btn-upload") { openChangePaper(); return; }
    if (t.id === "imp-go") { doImport(); return; }
    if (t.id === "imp-close") { closeImp(); return; }
    if (t.id === "imp-all") {
      var on = !impData || impData.words.every(function (x) { return x.on; });
      impData.words.forEach(function (x) { if (!x.dup) x.on = !on; });
      impData.blocks.forEach(function (x) { if (!x.dup) x.on = !on; });
      renderImp(); return;
    }
    if (t.id === "btn-settings") { openSettings(); return; }
    if (t.id === "btn-export") { exportJSON(); return; }
    if (t.id === "btn-word") { exportDoc(); return; }
    if (t.id === "btn-list") { copyList(); return; }
    if (t.dataset.tab) { sideTab(t.dataset.tab); return; }
    if (t.dataset.close) { closeModal(); return; }
  });

  function pick(no, key) {
    if (S.mode !== "do" && S.mode !== "again") { toast("只有「做题」「二刷」能改答案"); return; }
    S.answers[no] = (S.answers[no] === key) ? "" : key;
    if (!S.answers[no]) delete S.answers[no];
    S.ansAt[no] = Date.now();
    save();
    var el = $("#q-" + no);
    if (el) {
      $$(".opt", el).forEach(function (b) {
        b.classList.toggle("picked", b.dataset.k === S.answers[no]);
      });
    }
    renderHeader(); renderNav();
  }

  function setMode(m) {
    if (m === "check" && !S.rounds.length) { toast("先交卷才有订正"); return; }
    if (cmpIsOpen()) closeCompare();
    S.mode = m;
    if (m !== "review") WDONLY = false;
    if (m === "review") computeHits();
    save(); render(); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startAgain() {
    if (!S.rounds.length) { toast("先交卷一次，再来一遍"); return; }
    var lab = scopeLabel();
    if (!confirm("重做「" + lab + "」：只清空这个范围的作答，历史记录会保留。继续？")) return;
    allQuestions().forEach(function (q) { delete S.answers[q.no]; delete S.ansAt[q.no]; });
    S.elapsed = 0; S.mode = "again"; S.hits = {};
    save(); render(); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------------- 历史记录 ---------------- */
  function roundTime(r) {
    var d = new Date(r.at || Date.now());
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function openHistory() {
    var h = '<div class="st"><h3>刷题记录（' + S.rounds.length + "）</h3>";
    if (!S.rounds.length) {
      h += '<div class="empty">还没有记录。做完点「交卷」，每轮都会存下来。</div>';
    } else {
      S.rounds.map(function (r, i) { return { r: r, i: i }; }).reverse().forEach(function (x) {
        var r = x.r;
        h += '<div class="hrow' + (x.i === S.reviewRound && S.mode !== "do" ? " cur" : "") + '">' +
          '<span class="hn">第' + (x.i + 1) + "轮</span>" +
          '<span class="hi">' + esc(r.scopeLabel || "全卷") +
            "<small>" + roundTime(r) + " · 对 " + (r.right || 0) + " / 错 " + (r.wrong || 0) +
            " / 空 " + (r.blank || 0) + " · " + mmss(r.spent) + "</small></span>" +
          '<span class="hs">' + fmt(r.score) + '<small>/' + fmt(r.total) + "</small></span>" +
          '<span class="ha"><button class="mini" data-viewround="' + x.i + '">查看</button>' +
          '<button class="mini" data-delround="' + x.i + '">删除</button></span></div>';
      });
    }
    h += '<div class="ana-f"><button class="mini" data-close="1">关闭</button>' +
      (S.rounds.length ? '<button class="mini" id="btn-hclear">清空全部记录</button>' : "") + "</div></div>";
    modal(h, { wide: true });
  }
  function viewRound(i) {
    var r = S.rounds[i]; if (!r) return;
    if (!confirm("载入第 " + (i + 1) + " 轮（" + (r.scopeLabel || "全卷") + "）的答案来看？\n当前未交卷的作答会被覆盖。")) return;
    S.scope = r.scope || "all";
    S.answers = Object.assign({}, r.answers || {});
    S.mode = "check"; S.reviewRound = i;
    computeHits(); save(); render(); closeModal();
    toast("已载入第 " + (i + 1) + " 轮");
  }
  function delRound(i) {
    var r = S.rounds[i]; if (!r) return;
    if (!confirm("删除第 " + (i + 1) + " 轮记录（" + (r.scopeLabel || "全卷") + " " + fmt(r.score) + " 分）？删掉就找不回了。")) return;
    S.rounds.splice(i, 1);
    if (S.reviewRound >= S.rounds.length) S.reviewRound = S.rounds.length - 1;
    save(); renderHeader(); openHistory();
    toast("已删除");
  }
  function clearRounds() {
    if (!confirm("清空全部 " + S.rounds.length + " 条刷题记录？只删记录，标注与生词保留。")) return;
    S.rounds = []; S.reviewRound = -1;
    save(); renderHeader(); openHistory();
    toast("记录已清空");
  }

  function submit() {
    var qs = allQuestions();
    var blank = qs.filter(function (q) { return !S.answers[q.no]; });
    if (blank.length && !confirm("「" + scopeLabel() + "」还有 " + blank.length + " 题没选，确定交卷？")) return;
    var sc = scoreOf(S.answers);
    S.rounds.push({
      id: "r" + Date.now(), at: Date.now(), scope: S.scope || "all", scopeLabel: scopeLabel(),
      answers: Object.assign({}, S.answers), score: sc.got, total: sc.total,
      right: sc.right, wrong: sc.wrong, blank: sc.blank, spent: S.elapsed,
      n: S.rounds.length + 1
    });
    S.mode = "check"; S.reviewRound = S.rounds.length - 1;
    computeHits(); save(); render();
    var banner = resultBanner(sc);
    modal('<div class="mx">' + banner + "</div>", { wide: true });
  }

  function resultBanner(sc) {
    var prev = S.rounds.length > 1 ? S.rounds[S.rounds.length - 2] : null;
    var cmp = "";
    if (prev) {
      var d = fmt(sc.got - prev.score);
      cmp = '<div class="cmp ' + (d > 0 ? "up" : d < 0 ? "down" : "flat") + '">' +
        "第 " + prev.n + " 轮 " + fmt(prev.score) + " → 本轮 " + fmt(sc.got) +
        "（" + (d > 0 ? "+" : "") + d + "）</div>";
    }
    var dist = Object.keys(sc.dist).sort(function (a, b) { return sc.dist[b] - sc.dist[a]; });
    var one = dist.length ? "这次主要死在「" + dist[0] + "」上（" + sc.dist[dist[0]] + " 题）。"
      : sc.wrong === 0 ? "全对，稳。" : "错题没有共性错因，逐题看解析。";
    return '<div class="res"><div class="score">' + fmt(sc.got) + '<small>/' + fmt(sc.total) + "</small></div>" +
      '<div class="resline">正确 ' + sc.right + " · 错 " + sc.wrong + " · 空 " + sc.blank +
      " · 最高连对 " + sc.best + " · 用时 " + mmss(S.elapsed) + "</div>" + cmp +
      '<div class="one">' + esc(one) + "</div>" +
      '<button class="wide" data-close="1">看错题与解析</button></div>';
  }

  function goTo(no) {
    var el = $("#q-" + no);
    if (el) el.scrollIntoView({ block: "center" });
  }

  /* ---------------- 定位句：精确到「一句」 ----------------
   * 懒笔记的【定位】行给了整句 en + 段号 p。这里把 en 对回 docx 正文，
   * 得到段内精确区间，正文高亮、解析里的链接、悬停预览共用这一份坐标。 */
  function sentenceSpans(text) {
    var out = [], re = /[^.!?]+[.!?]+["'”’)\]]*|[^.!?]+$/g, m;
    while ((m = re.exec(text))) {
      var raw = m[0];
      var lead = (raw.match(/^\s*/) || [""])[0].length;
      var body = raw.trim();
      if (!body) continue;
      out.push({ s: m.index + lead, e: m.index + lead + body.length, t: body });
    }
    return out;
  }
  function wordSet(t) {
    var m = String(t || "").toLowerCase().match(/[a-z']{2,}/g) || [];
    var set = {};
    m.forEach(function (w) { set[w] = 1; });
    return { list: m, set: set };
  }
  function coverScore(sent, quote) {
    var q = wordSet(quote), s = wordSet(sent);
    if (!q.list.length) return 0;
    var hit = 0;
    q.list.forEach(function (w) { if (s.set[w]) hit++; });
    return hit / q.list.length;
  }
  /* 返回 {s,e,score}：先精确找，再按句取词覆盖度最高的一句 */
  function bestSentenceSpan(text, quote) {
    var q = String(quote || "").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();
    if (!q || !text) return null;
    var i = text.indexOf(q);
    if (i >= 0) return { s: i, e: i + q.length, score: 1 };
    var best = null, bs = 0;
    sentenceSpans(text).forEach(function (sn) {
      var sc = coverScore(sn.t, q);
      if (sc > bs) { bs = sc; best = sn; }
    });
    if (best && bs >= 0.55) return { s: best.s, e: best.e, score: bs };
    return null;
  }

  function synPairsOf(lq) {
    var out = [];
    (lq && lq.r || []).forEach(function (r) {
      if (r.type !== "verdicts") return;
      (r.items || []).forEach(function (it) {
        (it.pairs || []).forEach(function (p) {
          if (p && p[0]) out.push({ src: p[0], dst: p[1] || "", ok: !!it.ok, key: it.key });
        });
      });
    });
    return out;
  }

  /* 短词组定位：直接 indexOf，失败再按词序列容错；绝不像句子匹配那样把整句吞掉 */
  function phraseSpan(text, phrase) {
    var p = String(phrase || "").trim();
    if (!p) return null;
    var i = String(text).toLowerCase().indexOf(p.toLowerCase());
    if (i >= 0) return { s: i, e: i + p.length };
    var words = p.split(/\s+/).filter(Boolean);
    if (words.length < 2) return null;
    var pat = words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("[\\s\\S]{0,6}?");
    var m = String(text).match(new RegExp(pat, "i"));
    return m ? { s: m.index, e: m.index + m[0].length } : null;
  }

  function computeLocs() {
    LOCS = {}; LOCINFO = {}; SYNS = {};
    if (!LZ || !S || !S.paper) return;
    S.paper.sections.forEach(function (sec) {
      (sec.texts || []).forEach(function (h) {
        var paras = h.paragraphs || [];
        if (!paras.length) return;
        (h.questions || []).forEach(function (q) {
          var lq = lazyQ(q.no);
          if (!lq) return;
          var row = (lq.r || []).filter(function (r) { return r.type === "locate"; })[0];
          var pick = null;
          if (row && row.en) {
            var want = row.p ? parseInt(String(row.p).replace(/[^0-9]/g, ""), 10) - 1 : -1;
            if (want >= 0 && paras[want]) {
              var r0 = bestSentenceSpan(paras[want].en, row.en);
              if (r0 && r0.score >= 0.7) pick = { p: paras[want], r: r0 };
            }
            if (!pick) {
              var bestSc = 0;
              paras.forEach(function (p) {
                var r = bestSentenceSpan(p.en, row.en);
                if (r && r.score > bestSc) { bestSc = r.score; pick = { p: p, r: r }; }
              });
              if (pick && bestSc < 0.55) pick = null;
            }
          }
          if (!pick) return;
          /* 懒笔记有时把 2–3 句一起放进【定位】，正文高亮只取第一句——
           * 用户要的是「精确到某一句话」，不是一小段。完整原文仍在解析里展示。 */
          var rr = pick.r;
          var sents = sentenceSpans(pick.p.en);
          for (var si = 0; si < sents.length; si++) {
            var sn = sents[si];
            if (rr.s >= sn.s && rr.s < sn.e) {
              if (sn.e < rr.e) rr = { s: rr.s, e: sn.e, score: rr.score };
              break;
            }
          }
          var pid = pick.p.id;
          (LOCS[pid] = LOCS[pid] || []).push({ s: rr.s, e: rr.e, no: q.no });
          LOCINFO[q.no] = {
            paraId: pid, start: rr.s, end: rr.e, p: row.p || "",
            en: row.en, zh: row.zh || "", text: pick.p.en, score: rr.score
          };
          /* 同义替换不再自动识别：正文里的黄绿高亮只来自用户手动框选的同义组
           * （见 mySynMarks / SE 编辑器）。题目解析里的配对仍按懒笔记原样展示。 */
        });
      });
    });
  }

  function computeHits() {
    S.hits = {};
    var inSet = {};
    allQuestions().forEach(function (q) { inSet[q.no] = 1; });
    var paras = {};
    S.paper.sections.forEach(function (s) {
      s.texts.forEach(function (h) { paragraphsOf(h).forEach(function (p) { paras[p.id] = p.en; }); });
    });
    Object.keys(AKEY).forEach(function (no) {
      if (!inSet[no]) return;
      var f = AKEY[no].fields || {};
      var loc = f["定位"] || f["候选项"];
      if (!loc) return;
      var en = String(loc).split(/(?=[\u4e00-\u9fff])/)[0];
      en = en.replace(/\\_/g, "_").replace(/\s+/g, " ").trim();
      if (en.length < 12) return;
      Object.keys(paras).forEach(function (pid) {
        var r = fuzzyFind(paras[pid], en);
        if (r) (S.hits[pid] = S.hits[pid] || []).push({ s: r.s, e: r.e, q: +no });
      });
    });
  }

  function fuzzyFind(text, quote) {
    var q = quote.replace(/[\u201c\u201d"]/g, "").replace(/\s+/g, " ").trim();
    var i = text.indexOf(q);
    if (i >= 0) return { s: i, e: i + q.length };
    var words = q.split(" ").filter(Boolean);
    if (words.length < 4) return null;
    var pat = words.slice(0, 10).map(function (w) {
      return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("[\\s\\S]{0,4}?");
    var m = text.match(new RegExp(pat, "i"));
    if (m) return { s: m.index, e: m.index + m[0].length };
    return null;
  }

  /* ---------------- 定位跳转 / 返回条 / 悬停预览 ---------------- */
  var lastLocNo = 0;

  function locEls(no) { return $$('#paper .mk-loc[data-locq="' + no + '"]'); }

  function showLocBar(no, info) {
    var bar = $("#locbar");
    if (!bar) return;
    bar.hidden = false;
    bar.innerHTML = '<span>已定位 <b>Q' + esc(String(no)) + "</b>" +
      (info && info.p ? " · " + esc(info.p) : "") + "</span>" +
      '<button data-locbar="back">← 返回解析</button>' +
      '<button data-locbar="close">关闭</button>';
  }
  function hideLocBar() { var b = $("#locbar"); if (b) b.hidden = true; }

  function locGo(no, opts) {
    opts = opts || {};
    no = +no;
    var info = LOCINFO[no];
    lastLocNo = no;
    if (info) {
      var pel = document.querySelector('#paper [data-para="' + info.paraId + '"]');
      if (pel) {
        closeModal();
        closeCompare();
        pel.scrollIntoView({ block: "center" });
        locEls(no).forEach(function (el) {
          el.classList.add("flash");
          setTimeout(function () { el.classList.remove("flash"); }, 2200);
        });
        showLocBar(no, info);
        return;
      }
    }
    locate(no);   /* 没有懒笔记定位的卷，退回按答案库匹配 */
    showLocBar(no, null);
  }

  /* ---------------- 对比面板：原文 ↔ 题干/选项（同屏对照） ---------------- */
  var CMP = { no: 0, key: "", pid: "", spans: [] };
  function cmpIsOpen() { var b = $("#cmp"); return !!b && !b.hidden; }

  function cmpVerdict(no, key) {
    var lq = lazyQ(no) || {};
    var rows = lq.r || [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].type !== "verdicts") continue;
      var its = rows[i].items || [];
      for (var j = 0; j < its.length; j++) if (String(its[j].key) === String(key)) return its[j];
    }
    return null;
  }

  /* 定位句 + 前后各一句（让「这一句在说什么」有上下文） */
  function cmpLocParts(no, srcs) {
    var info = LOCINFO[+no];
    var lq = lazyQ(no) || {};
    var row = (lq.r || []).filter(function (r) { return r.type === "locate"; })[0] || {};
    var out = { pre: "", hit: "", post: "", zh: "", p: "", pid: "" };
    if (info) {
      out.p = info.p || row.p || "";
      out.pid = info.paraId;
      out.zh = info.zh || row.zh || "";
      var sents = sentenceSpans(info.text), k = -1;
      sents.forEach(function (sn, i) { if (info.start >= sn.s && info.start < sn.e) k = i; });
      if (k >= 0) {
        /* 前后各留一句做上下文；同义替换片段如果落在更远的句子里，
         * 就把范围扩到能覆盖它，免得「对应处」跑到面板外面看不见。 */
        var lo = Math.max(0, k - 1), hi = Math.min(sents.length - 1, k + 1);
        (srcs || []).forEach(function (src) {
          var idx = -1;
          sents.forEach(function (sn, i) { if (idx < 0 && phraseSpan(sn.t, src)) idx = i; });
          if (idx < 0) return;
          if (idx < lo) lo = idx;
          if (idx > hi) hi = idx;
        });
        if (hi - lo > 5) { if (k - lo > 2) lo = k - 2; if (hi - k > 3) hi = k + 3; }
        if (k > lo) out.pre = sents.slice(lo, k).map(function (x) { return x.t; }).join(" ");
        out.hit = sents[k].t;
        if (hi > k) out.post = sents.slice(k + 1, hi + 1).map(function (x) { return x.t; }).join(" ");
      } else {
        out.hit = String(info.text).slice(info.start, info.end);
      }
    } else if (row.en) {
      out.hit = row.en; out.p = row.p || ""; out.zh = row.zh || "";
    }
    return out;
  }

  /* 把「同义替换的原文片段」在句子里染黄，和右侧选项说法一眼对上 */
  function markPairs(text, pairs) {
    var t = String(text || "");
    var spans = [];
    (pairs || []).forEach(function (p) {
      var src = String((p && p[0]) || "").trim();
      if (src.length < 3) return;
      var i = t.toLowerCase().indexOf(src.toLowerCase()), e0;
      if (i >= 0) {
        e0 = i + src.length;
      } else {
        var sp = phraseSpan(t, src);
        if (!sp) return;
        i = sp.s; e0 = sp.e;
      }
      if (e0 <= i) return;
      spans.push({ s: i, e: e0 });
    });
    if (!spans.length) return esc(t);
    spans.sort(function (a, b) { return a.s - b.s; });
    var out = "", pos = 0;
    spans.forEach(function (sp) {
      if (sp.s < pos) return;
      out += esc(t.slice(pos, sp.s)) + '<span class="cmp-syn">' + esc(t.slice(sp.s, sp.e)) + "</span>";
      pos = sp.e;
    });
    return out + esc(t.slice(pos));
  }

  /* 选项里的「说法」用绿色底纹，和解析里的 .syn-dst 同色，与原文的黄底一一对上 */
  function markDst(text, dsts) {
    var t = String(text || ""), spans = [];
    (dsts || []).forEach(function (d) {
      d = String(d || "").trim();
      if (d.length < 2) return;
      var sp = phraseSpan(t, d);
      if (sp && sp.e > sp.s) spans.push(sp);
    });
    if (!spans.length) return esc(t);
    spans.sort(function (a, b) { return a.s - b.s; });
    var out = "", pos = 0;
    spans.forEach(function (sp) {
      if (sp.s < pos) return;
      out += esc(t.slice(pos, sp.s)) + '<span class="cmp-dst">' + esc(t.slice(sp.s, sp.e)) + "</span>";
      pos = sp.e;
    });
    return out + esc(t.slice(pos));
  }

  function closeCompare() {
    var b = $("#cmp");
    if (b) { b.hidden = true; b.setAttribute("aria-hidden", "true"); b.innerHTML = ""; }
    var had = CMP.spans.length > 0;
    CMP.no = 0; CMP.key = ""; CMP.pid = ""; CMP.spans = [];
    document.body.classList.remove("cmp-on");
    if (had) { var y = window.scrollY; renderPaper(); window.scrollTo(0, y); }
  }

  function openCompare(no) {
    no = +no;
    var lq = lazyQ(no);
    if (!lq) { openAnalysis(no); return; }          /* 没有懒笔记的旧卷：退回原解析 */
    if (S.mode !== "review") { toast("切到「复盘」才能原文/选项对照"); return; }
    CMP.no = no; CMP.key = ""; CMP.pid = ""; CMP.spans = [];
    hideLocBar();
    closeModal();
    var box = $("#cmp");
    if (!box) return;
    box.hidden = false;
    box.setAttribute("aria-hidden", "false");
    document.body.classList.add("cmp-on");
    cmpPaint();
    cmpRevealLoc(true);
    setTimeout(function () { if (cmpIsOpen()) cmpRevealLoc(false); }, 80);
  }

  /* 选中某一项：把它的同义替换片段在正文里也标出来 */
  function pickCmpOpt(key) {
    CMP.key = CMP.key === key ? "" : key;
    CMP.pid = ""; CMP.spans = [];
    var info = LOCINFO[CMP.no];
    var it = CMP.key ? cmpVerdict(CMP.no, CMP.key) : null;
    if (info && it && it.pairs && it.pairs.length) {
      var spans = [];
      it.pairs.forEach(function (p) {
        var sp = phraseSpan(info.text, p[0]);
        if (sp && sp.e - sp.s >= 4) spans.push({ s: sp.s, e: sp.e });
      });
      if (spans.length) { CMP.pid = info.paraId; CMP.spans = spans; }
    }
    var y = window.scrollY;
    if (S.mode === "review") { renderPaper(); window.scrollTo(0, y); }
    cmpPaint();
    if (CMP.key) {
      cmpRevealLoc(false);
      var body = $("#cmp .cmp-body"), det = $("#cmp .cmp-det");
      if (body && det) {
        var br = body.getBoundingClientRect(), dr = det.getBoundingClientRect();
        if (dr.bottom > br.bottom - 6) body.scrollTop += dr.bottom - br.bottom + 10;
      }
    }
  }

  /* 让定位句留在视野里（面板遮不到它） */
  function cmpRevealLoc(flash) {
    var info = LOCINFO[CMP.no];
    if (!info) return;
    var pel = document.querySelector('#paper [data-para="' + info.paraId + '"]');
    if (!pel) return;
    var r = pel.getBoundingClientRect();
    if (r.top < 70 || r.bottom > window.innerHeight - 40) pel.scrollIntoView({ block: "center" });
    if (flash) locEls(CMP.no).forEach(function (el) {
      el.classList.add("flash");
      setTimeout(function () { el.classList.remove("flash"); }, 1800);
    });
  }

  function cmpPaint() {
    var box = $("#cmp");
    if (!box || box.hidden) return;
    var no = CMP.no;
    var lq = lazyQ(no) || {};
    var ans = lq.a || (AKEY[no] && AKEY[no].answer) || "";
    var type = typeLabel(lq.ty || "");
    /* 同义替换是「标识」，常驻显示：本题正确项的所有对子都标，点错选项也不会消失 */
    var pairs = synPairsOf(lq).filter(function (p) { return p.ok; }).map(function (p) { return [p.src, p.dst]; });
    var parts = cmpLocParts(no, pairs.map(function (p) { return p[0]; }));

    var h = '<div class="cmp-h"><span class="cmp-q">Q' + no + "</span>" +
      '<span class="cmp-meta">' + (parts.p ? esc(parts.p) + " · " : "") + "原文 ↔ 题目</span>" +
      (ans ? '<span class="cmp-ans">答案 ' + esc(ans) + "</span>" : "") +
      '<button class="cmp-ico" data-cmp="close" title="关闭（Esc）">✕</button></div>' +
      '<div class="cmp-body">';

    if (parts.hit) {
      h += '<div class="cmp-sec"><div class="cmp-sec-h">原文' +
        (parts.p ? "<b>" + esc(parts.p) + "</b>" : "") + "<i>定位句已框出</i></div>" +
        '<p class="cmp-txt">' +
        (parts.pre ? '<span class="dim">' + markPairs(parts.pre, pairs) + " </span>" : "") +
        '<span class="cmp-hit">' + markPairs(parts.hit, pairs) + "</span>" +
        (parts.post ? '<span class="dim"> ' + markPairs(parts.post, pairs) + "</span>" : "") +
        "</p>" +
        (parts.zh ? '<p class="cmp-zh">' + esc(cleanTxt(parts.zh)) + "</p>" : "") + "</div>";
    } else {
      h += '<div class="cmp-sec"><div class="cmp-sec-h">原文</div>' +
        '<p class="cmp-empty">懒笔记里这题没有定位行，先看题干和选项。</p></div>';
    }

    if (lq.s) {
      h += '<div class="cmp-sec"><div class="cmp-sec-h">题干' +
        (type && type !== "未分类" ? "<b>" + esc(type) + "</b>" : "") + "</div>" +
        '<p class="cmp-stem">' + esc(cleanTxt(lq.s)) + "</p>" +
        (lq.sz ? '<p class="cmp-stemzh">' + esc(cleanTxt(lq.sz)) + "</p>" : "") + "</div>";
    }

    if ((lq.o || []).length) {
    h += '<div class="cmp-sec"><div class="cmp-sec-h">选项<i>点一项，原文对应处同步标出</i></div><div class="cmp-opts">';
    (lq.o || []).forEach(function (o) {
      var key = o[0], en = o[1] || "", zh = o[2] || "";
      var v = cmpVerdict(no, key);
      var cls = "cmp-opt";
      if (CMP.key === key) cls += " on";
      if (v && v.ok) cls += " ok"; else if (v && v.flag) cls += " bad";
      h += '<button class="' + cls + '" data-cmpopt="' + esc(key) + '"><b>' + esc(key) + "</b>" +
        '<span class="en">' + markDst(cleanTxt(en), (v && v.pairs || []).map(function (p) { return p[1]; })) +
        (zh ? '<span class="zh">' + esc(cleanTxt(zh)) + "</span>" : "") + "</span>" +
        (v && v.flag ? '<span class="fl">' + esc(cleanTxt(v.flag)) + "</span>" : "") + "</button>";
      if (CMP.key === key) {
        h += '<div class="cmp-det">';
        var dp = (v && v.pairs) || [];
        if (dp.length) {
          dp.forEach(function (p) {
            h += '<p class="cmp-pair"><span class="src">' + esc(cleanTxt(p[0])) +
              '</span><span class="arrow">↔</span><span class="dst">' + esc(cleanTxt(p[1])) + "</span></p>";
          });
        } else {
          h += '<p class="cmp-empty">这一项没有同义替换对照，看下面的归因。</p>';
        }
        if (v && v.note) h += '<p class="cmp-note">' + mixHTML(cleanTxt(v.note)) + "</p>";
        h += "</div>";
      }
    });
    h += "</div></div>";
    }

    h += '<div class="cmp-f"><button class="go" data-cmp="go">跳到原文</button>' +
      '<button data-cmp="ana">完整解析</button></div>';
    h += "</div>";
    box.innerHTML = h;
  }

  function locate(no) {
    /* 懒笔记已经算出了精确句：优先滚动到那句 */
    var info = LOCINFO[+no];
    if (info) {
      var pel = document.querySelector('#paper [data-para="' + info.paraId + '"]');
      if (pel) {
        closeModal();
        pel.scrollIntoView({ block: "center" });
        locEls(no).forEach(function (el) {
          el.classList.add("flash");
          setTimeout(function () { el.classList.remove("flash"); }, 2200);
        });
        return;
      }
    }
    /* 懒笔记给了精确段号（P7），直接滚到那一段 */
    var lq = lazyQ(no);
    if (lq) {
      var row = (lq.r || []).filter(function (r) { return r.type === "locate"; })[0];
      var n = row && row.p ? parseInt(String(row.p).replace(/[^0-9]/g, ""), 10) : 0;
      if (n) {
        var qel = document.getElementById("q-" + no);
        var block = qel ? qel.closest(".block") : null;
        var paras = block ? block.querySelectorAll("p.para") : [];
        var el = paras[n - 1];
        if (el) {
          closeModal();
          el.scrollIntoView({ block: "center" });
          el.classList.add("flash");
          setTimeout(function () { el.classList.remove("flash"); }, 1700);
          return;
        }
      }
    }
    var k = AKEY[no]; if (!k) return;
    var hit = null;
    Object.keys(S.hits).some(function (pid) {
      return S.hits[pid].some(function (h) { if (h.q === +no) { hit = pid; return true; } return false; });
    });
    if (!hit) { toast("原文里没匹配到定位句（可以在正文手动下划线定位）"); return; }
    closeModal();
    S.mode = "review"; render();
    var el2 = $('[data-para="' + hit + '"]');
    if (el2) { el2.scrollIntoView({ block: "center" }); el2.classList.add("flash"); setTimeout(function () { el2.classList.remove("flash"); }, 1600); }
  }

  /* ---------------- 解析面板 ---------------- */
  /* 解析 PDF 的【定位】块尾部会粘上题干和 ABCD 选项，显示前裁掉 */
  function tidyField(name, val, no) {
    var v = String(val || "").replace(/[ 　]/g, " ");
    if (name === "定位" || name === "候选项") {
      v = v.split(/\\?\[\s*A\s*\\?\]/)[0];
      v = v.replace(new RegExp("\\s+" + no + "\\s*[.、]\\s*[A-Z][\\s\\S]*$"), "");
      v = v.replace(new RegExp("\\n\\s*" + no + "\\s*[.、][\\s\\S]*$"), "");
    }
    return v.replace(/[ \t]{2,}/g, " ").split("\n").map(function (x) { return x.trim(); })
      .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  /* 选项归因：✓/✗ 交给字母块表达，正文合并成一段 */
  function tidyNote(t) {
    var v = String(t || "").replace(/[ 　]/g, " ").replace(/[✓✗√×]/g, "");
    v = v.replace(/\s+/g, " ").trim();
    return v.replace(/^(正确|正解|答案正确)\s*[:：]?\s*/, "").trim();
  }
  function typeLabel(t) {
    t = String(t || "未分类");
    if (/^信息在第/.test(t)) return "信息定位题";
    return t.replace(/^[（(]\s*|\s*[）)]$/g, "").trim() || "未分类";
  }

  /* ---------------- 解析面板（懒笔记结构） ---------------- */
  /* 把定位句里的「同义替换原文片段」用底纹标出来（不破坏转义） */
  function synQuoteHTML(text, no) {
    var t = String(text || "");
    var srcs = synPairsOf(lazyQ(no)).filter(function (p) { return p.ok; }).map(function (p) { return p.src; });
    var spans = [];
    srcs.forEach(function (src) {
      if (!src) return;
      var i = t.toLowerCase().indexOf(String(src).toLowerCase());
      if (i >= 0) spans.push({ s: i, e: i + String(src).length });
    });
    if (!spans.length) return esc(t);
    spans.sort(function (a, b) { return a.s - b.s; });
    var out = "", pos = 0;
    spans.forEach(function (sp) {
      if (sp.s < pos) return;
      out += esc(t.slice(pos, sp.s)) + '<span class="syn-src">' + esc(t.slice(sp.s, sp.e)) + "</span>";
      pos = sp.e;
    });
    return out + esc(t.slice(pos));
  }

  function lzRowHTML(row, ansKey, no) {
    var tag = esc(cleanTxt(row.tag || ""));
    if (row.type === "locate") {
      var has = !!LOCINFO[no];
      return '<div class="fld lz-loc" data-locbox="' + esc(String(no || "")) + '">' +
        '<div class="fk">' + tag +
        (row.p ? '<span class="pill">' + esc(row.p) + "</span>" : "") +
        '<a class="loc-link" href="javascript:void(0)" data-cmp="open:' + esc(String(no || "")) + '" title="在右侧并排看原文与题目/选项">' +
        (has ? "对比原文 ⇄" : "对比题目 ⇄") + "</a></div>" +
        '<p class="loc-en" data-cmp="open:' + esc(String(no || "")) + '" title="点一下：右侧并排看原文与题目/选项">' +
        synQuoteHTML(cleanTxt(row.en), no) + "</p>" +
        (row.zh ? '<p class="loc-zh">' + esc(cleanTxt(row.zh)) + "</p>" : "") + "</div>";
    }
    if (row.type === "reason") {
      return '<div class="fld"><div class="fk">' + tag + '</div><div class="fv">' +
        (row.core ? '<p class="lz-core">' + mixHTML(cleanTxt(row.core)) + "</p>" : "") +
        (row.detail ? '<p class="lz-detail">' + mixHTML(cleanTxt(row.detail)) + "</p>" : "") + "</div></div>";
    }
    if (row.type === "verdicts") {
      var h = '<div class="opts-note"><div class="fk">' + tag + "</div>";
      (row.items || []).forEach(function (it) {
        h += '<div class="onote ' + (it.ok ? "ok" : "no") + '">' +
          '<div class="onote-h"><b>' + esc(it.key) + ")</b>" +
          (it.word ? '<span class="w">' + esc(it.word) + "</span>" : "") +
          (it.flag ? '<span class="flag">' + esc(cleanTxt(it.flag)) + "</span>" : "") + "</div>";
        if (it.pairs && it.pairs.length) {
          h += '<div class="syn-list">' + it.pairs.map(function (p) {
            var pa = cleanTxt(p[0]), pb = cleanTxt(p[1]);
            return '<div class="syn-row"><span class="syn-tag">同义替换</span>' +
              '<span class="syn-src">' + esc(pa) + "</span>" +
              '<span class="syn-arrow">↔</span>' +
              '<span class="syn-dst">' + esc(pb) + "</span>" +
              '<button class="syn-add" data-mypair="' + encodeURIComponent(pa) + "|" + encodeURIComponent(pb) +
              '" data-myno="' + esc(String(no || "")) + '" title="收进我的同义生词本">＋</button></div>';
          }).join("") + "</div>";
        }
        if (it.note) h += '<p class="note">' + mixHTML(cleanTxt(it.note)) + "</p>";
        h += "</div>";
      });
      return h + "</div>";
    }
    return '<div class="fld"><div class="fk">' + tag + '</div><div class="fv">' +
      mixHTML(cleanTxt(row.text || "")) + "</div></div>";
  }

  function openAnalysisLazy(no, q) {
    var k = AKEY[no] || {};
    var ansKey = q.a || k.answer || "";
    var type = typeLabel(q.ty || k.type || "");
    var chosen = S.answers[no] || "";
    var synN = synPairsOf(q).filter(function (p) { return p.ok; }).length;
    var h = '<div class="ana ana-lz"><div class="ana-h"><span class="qno">' + no + "</span>" +
      '<span class="ans">【答案】<b>' + esc(ansKey || "?") + "</b>" +
      (q.w ? '<i class="aw">' + esc(q.w) + "</i>" : "") + "</span>" +
      (type && type !== "未分类" ? '<span class="tag">' + esc(type) + "</span>" : "") +
      (synN ? '<span class="tag syn-count">同义替换 ×' + synN + "</span>" : "") +
      (chosen ? '<span class="tag ' + (chosen === ansKey ? "ok" : "no") + '">你选 ' + esc(chosen) + "</span>" : "") +
      "</div>";
    if (q.s) {
      h += '<div class="lz-stem"><p class="en">' + esc(cleanTxt(q.s)) + "</p>" +
        (q.sz ? '<p class="zh">' + esc(cleanTxt(q.sz)) + "</p>" : "") + "</div>";
    }
    if (q.o && q.o.length) {
      h += '<div class="lz-opts">';
      q.o.forEach(function (o) {
        var ok = o[0] === ansKey, bad = chosen === o[0] && !ok;
        h += '<div class="lz-opt' + (ok ? " ok" : bad ? " bad" : "") + '"><b>' + esc(o[0]) + ")</b>" +
          '<div class="lz-opt-t"><span class="en">' + esc(cleanTxt(o[1])) + "</span>" +
          (o[2] ? '<span class="zh">' + esc(cleanTxt(o[2])) + "</span>" : "") + "</div></div>";
      });
      h += "</div>";
    }
    (q.r || []).forEach(function (row) { h += lzRowHTML(row, ansKey, no); });
    var hasLoc = (q.r || []).some(function (r) { return r.type === "locate"; });
    h += '<div class="ana-f">' +
      (hasLoc ? '<button class="mini" data-loc="' + no + '">定位原文</button>' : "") +
      '<a class="pop-lnk" target="_blank" rel="noreferrer" href="' + lazyPageURL(no) + '">懒笔记原页 ↗</a>' +
      '<button class="mini" data-close="1">关闭</button></div></div>';
    modal(h, { wide: true });
    /* 从「返回解析」回来时，直接停在定位句那一块 */
    if (lastLocNo === +no) {
      setTimeout(function () {
        var box = $('.sheet .lz-loc');
        if (box) box.scrollIntoView({ block: "center" });
      }, 60);
    }
  }

  /* 该题在懒笔记的页面地址（供对照原文） */
  function lazyPageURL(no) {
    var pid = (S && S.paper && S.paper.id) || curPid || "";
    var year = (pid.match(/^(\d{4})/) || [])[1];
    if (!year) return "https://english-exam.lazynote.cn/kaoyan/";
    var slug = year + "-english-two";
    var sec = null;
    if (LZ && LZ.secs) {
      Object.keys(LZ.secs).forEach(function (key) {
        if (!sec && (LZ.secs[key].n || []).indexOf(+no) >= 0) sec = key;
      });
    }
    return "https://english-exam.lazynote.cn/kaoyan/sections/" + slug + "/" + (sec || "section1") + "/";
  }

  function openAnalysis(no) {
    var lq = lazyQ(no);
    if (lq) { openAnalysisLazy(no, lq); return; }
    var k = AKEY[no]; if (!k) { toast("题库里没有这道题的解析"); return; }
    var h = '<div class="ana"><div class="ana-h"><span class="qno">' + no + '</span>' +
      '<span class="ans">答案 <b>' + (k.answer || "?") + "</b></span>" +
      (k.type ? '<span class="tag">' + esc(typeLabel(k.type)) + "</span>" : "") + "</div>";
    var f = k.fields || {};
    var used = {};
    FIELD_ORDER.forEach(function (name) {
      if (!f[name] || name === "答案") return;
      used[name] = 1;
      h += '<div class="fld"><div class="fk">' + name + '</div><div class="fv">' + mixHTML(cleanTxt(tidyField(name, f[name], no))) + "</div></div>";
    });
    Object.keys(f).forEach(function (name) {
      if (used[name] || name === "答案") return;
      h += '<div class="fld"><div class="fk">' + esc(name) + '</div><div class="fv">' + mixHTML(cleanTxt(tidyField(name, f[name], no))) + "</div></div>";
    });
    var notes = k.optionNotes || {};
    if (Object.keys(notes).length) {
      h += '<div class="opts-note"><div class="fk">选项归因</div>';
      ["A", "B", "C", "D", "E", "F", "G"].forEach(function (key) {
        if (!notes[key]) return;
        var cls = key === k.answer ? "ok" : "no";
        h += '<div class="onote ' + cls + '"><b>' + key + "</b>" + mixHTML(cleanTxt(tidyNote(notes[key]))) + "</div>";
      });
      h += "</div>";
    }
    h += '<div class="ana-f"><button class="mini" data-loc="' + no + '">定位原文</button>' +
      '<button class="mini" data-close="1">关闭</button></div></div>';
    modal(h, { wide: true });
  }

  /* ---------------- 弹窗 ---------------- */
  function modal(inner, opt) {
    opt = opt || {};
    var m = $("#modal");
    m.innerHTML = '<div class="mask" data-close="1"></div><div class="sheet' + (opt.wide ? " wide" : "") + '">' + inner + "</div>";
    var srsEl = document.getElementById("srs");
    m.classList.toggle("top", !!(srsEl && !srsEl.hidden));
    m.classList.add("on");
    document.body.classList.add("locked");
  }
  function closeModal() {
    $("#modal").classList.remove("on");
    $("#modal").innerHTML = "";
    document.body.classList.remove("locked");
  }

  /* ---------------- 选区工具条 ---------------- */
  var lastSel = null;
  document.addEventListener("mouseup", function (e) {
    var tg = e.target;
    if (!tg || !tg.closest) return;
    if (tg.closest("#toolbar") || tg.closest(".sheet") || tg.closest("#srs") || tg.closest("#annot") || tg.closest("#comp")) return;
    setTimeout(inspectSelection, 10);
  });
  document.addEventListener("keydown", function (e) {
    /* 搜索面板开着时，Esc 先关面板，不要直接退出背单词 */
    if (e.key === "Escape" && SR && SR.open) { e.preventDefault(); srClose(); return; }
    var tag = e.target && e.target.tagName;
    var typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    /* 词根面板：只认 root 作用域的键 */
    if (window.KY && KY.roots && KY.roots.isOpen()) {
      if (typing) return;
      var actR = matchAction(e, "root");
      if (!actR) return;
      e.preventDefault();
      if (e.repeat && actR.indexOf("root.g") === 0) return;
      KY.roots.keyAct(actR);
      return;
    }

    /* 义项面板：只认 sens 作用域的键 */
    if (window.KY && KY.senses && KY.senses.isOpen()) {
      if (typing) return;
      var actN = matchAction(e, "sens");
      if (!actN) return;
      e.preventDefault();
      if (e.repeat) return;
      KY.senses.keyAct(actN);
      return;
    }

    /* 背单词弹层：只认 srs 作用域的键，其它一律吞掉，避免误触标注 */
    if (srsIsOpen() && srsUI) {
      if (typing) return;
      var act = matchAction(e, "srs");
      if (!act) return;
      e.preventDefault();
      if (e.repeat && act.indexOf("srs.g") === 0) return;   /* 长按不连评 */
      srsKeyAct(act);
      return;
    }

    /* 同义词速记：A/B/C/D 选项、1/2/3 评级、空格下一题、Ctrl+Z 撤销 */
    if (SYNUI && SYNUI.tab === "drill") {
      if (typing) return;
      var actS = matchAction(e, "syn");
      if (!actS) return;
      e.preventDefault();
      if (e.repeat) return;                                  /* 长按不连评 */
      synKeyAct(actS);
      return;
    }

    /* 关弹层：Esc 永远可用（设置里改了 exit 键也留着这条后路） */
    if (e.key === "Escape") {
      if (memoIsOpen()) { e.preventDefault(); closeMemo(); return; }
      var compEl = document.getElementById("comp");
      if (compEl && !compEl.hidden) return;      /* 作文面板自己处理 Esc，别顺手关掉别人的弹层 */
      if (SE) { closeSynEditor(); e.preventDefault(); return; }
      if (DASH && DASH.tool() !== "select") { DASH.setTool("select"); e.preventDefault(); return; }
      if (!$("#imp").hidden) { closeImp(); return; }
      if (popOpen) { closePop(); return; }
      if (cmpIsOpen()) { closeCompare(); return; }
      closeModal(); hideToolbar(); closeCompare(); hideLocBar();
      var dEl = document.getElementById("dash");
      if (DASH && dEl && !dEl.hidden && !dEl.classList.contains("min")) DASH.min();
      return;
    }
    if (typing) return;
    var compBox = document.getElementById("comp");
    if (compBox && !compBox.hidden) return;   /* 作文面板开着时不触发阅读快捷键 */

    var act2 = matchAction(e, "paper");
    if (act2 === "review.bold" || act2 === "review.underline") {
      var info = selInfo();
      if (info) {
        e.preventDefault();
        addMark(info, act2 === "review.bold" ? "bold" : "underline");
        hideToolbar();
      }
    } else if (act2 && act2.indexOf("dash.") === 0) {
      e.preventDefault();
      dashKeyAct(act2);
    }
    var act3 = matchAction(e, "global");
    if (act3) { e.preventDefault(); modeKeyAct(act3); }
  });

  function dashKeyAct(a) {
    if (!DASH) return;
    if (a === "dash.toggle") { DASH.toggle(); return; }
    if (a === "dash.undo") { DASH.undo(); return; }
    if (a === "dash.redo") { DASH.redo(); return; }
    var map = { "dash.bold": "bold", "dash.ul": "ul", "dash.pen": "pen", "dash.eraser": "eraser", "dash.select": "select" };
    if (map[a]) { DASH.show(); DASH.setTool(map[a]); }
  }

  function selInfo() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var r = sel.getRangeAt(0);
    var a = r.startContainer.parentElement && r.startContainer.parentElement.closest("[data-para]");
    var b = r.endContainer.parentElement && r.endContainer.parentElement.closest("[data-para]");
    if (!a || a !== b) return null;
    var pre = r.cloneRange(); pre.selectNodeContents(a); pre.setEnd(r.startContainer, r.startOffset);
    var end = r.cloneRange(); end.selectNodeContents(a); end.setEnd(r.endContainer, r.endOffset);
    var start = pre.toString().length, stop = end.toString().length;
    if (stop <= start) return null;
    return { paraId: a.dataset.para, start: start, end: stop, text: r.toString() };
  }

  function inspectSelection() {
    var info = selInfo();
    if (!info || info.text.trim().length < 1) { hideToolbar(); return; }
    lastSel = info;
    var tb = $("#toolbar");
    var inReview = !!(S && S.mode === "review");
    if (SE) {
      /* 同义组面板开着：这时候框选，唯一目的就是「把这段加进这一组」 */
      tb.innerHTML = '<button data-act="syncap">用这段作替换词</button><button data-act="copy">复制</button>';
    } else if (WDONLY) {
      /* 背单词模式：只留「标生词 / 复制」，别在这里又开出划线、批注、长难句 */
      tb.innerHTML = '<button data-act="vocab">标生词</button><button data-act="copy">复制</button>';
    } else {
      tb.innerHTML = '<button data-act="bold" title="Ctrl+B">B</button>' +
        '<button data-act="underline" title="Ctrl+U"><u>U</u></button>' +
        '<button data-act="clear">清除</button>' +
        '<span class="div"></span>' +
        '<button data-act="vocab">标生词</button>' +
        '<button data-act="annot">批注</button>' +
        '<button data-act="long">解析这句</button>' +
        (inReview ? '<button data-act="syn" title="把这段收进一个同义组（a = b = c）">同义</button>' : "") +
        '<button data-act="copy">复制</button>';
    }
    tb.style.display = "flex";
    var rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
    tb.style.left = Math.max(8, rect.left + rect.width / 2 - tb.offsetWidth / 2) + "px";
    tb.style.top = (rect.top + window.scrollY - 46) + "px";
  }
  function hideToolbar() { $("#toolbar").style.display = "none"; }

  $("#toolbar").addEventListener("mousedown", function (e) { e.preventDefault(); });
  $("#toolbar").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b || !lastSel) return;
    var act = b.dataset.act;
    if (act === "bold" || act === "underline") addMark(lastSel, act);
    if (act === "clear") clearMarks(lastSel);
    if (act === "vocab") openVocab(lastSel);
    if (act === "annot") addAnnot(lastSel);
    if (act === "long") openLong(lastSel);
    if (act === "syn") synStartFromSel(lastSel);
    if (act === "syncap") seAddFromSel(lastSel);
    if (act === "copy") { copyText(lastSel.text).then(function (ok) { toast(ok ? "已复制" : "复制失败，请手动选中复制"); }); }
    hideToolbar();
  });

  /* 同义组编辑器：输入框与按钮都是动态渲染的，用委托 */
  document.addEventListener("input", function (e) {
    if (!SE) return;
    var el = e.target;
    if (!el || !el.dataset || !el.dataset.se) return;
    var parts = String(el.dataset.se).split(":"), kind = parts[0], i = +parts[1];
    if (!SE.terms[i]) return;
    SE.terms[i][kind === "w" ? "w" : "zh"] = el.value;
    /* 改英文时，中文还空着就自动补词库释义 */
    if (kind === "w" && !String(SE.terms[i].zh || "").trim()) {
      var bz = briefOf(el.value.trim());
      if (bz) {
        SE.terms[i].zh = bz;
        var zi = el.parentElement && el.parentElement.querySelector(".se-z");
        if (zi) zi.value = bz;
      }
    }
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-syned]");
    if (!b || !SE) return;
    e.preventDefault(); e.stopPropagation();
    var act = String(b.dataset.syned || "");
    if (act === "close") { closeSynEditor(); return; }
    if (act === "add") {
      seSyncInputs();
      SE.terms.push({ w: "", zh: "", mark: null });
      renderSynEditor();
      var ws = $$("#syned .se-w");
      var last = ws[ws.length - 1];
      if (last) { try { last.focus({ preventScroll: true }); } catch (err) { last.focus(); } }
      return;
    }
    if (act.indexOf("del:") === 0) {
      seSyncInputs();
      SE.terms.splice(+act.slice(4), 1);
      while (SE.terms.length < 2) SE.terms.push({ w: "", zh: "", mark: null });
      renderSynEditor();
      return;
    }
    if (act === "save") { seSave(); return; }
  });

  function addMark(info, type) {
    var rec = { paraId: info.paraId, start: info.start, end: info.end, type: type };
    S.marks.push(rec);
    if (DASH) DASH.push({
      undo: function () { var i = S.marks.indexOf(rec); if (i >= 0) S.marks.splice(i, 1); save(); renderPaper(); },
      redo: function () { S.marks.push(rec); save(); renderPaper(); }
    });
    save(); renderPaper(); renderNav();
  }
  /* 点击单个单词加粗 / 划线：同区间同类型再点一次=取消 */
  function dashWord(info, type) {
    if (!info || info.end <= info.start) return;
    var idx = -1;
    S.marks.forEach(function (m, i) {
      if (m.type === type && m.paraId === info.paraId && m.start === info.start && m.end === info.end) idx = i;
    });
    if (idx >= 0) {
      var removed = S.marks.splice(idx, 1)[0];
      if (DASH) DASH.push({
        undo: function () { S.marks.push(removed); save(); renderPaper(); },
        redo: function () { var k = S.marks.indexOf(removed); if (k >= 0) S.marks.splice(k, 1); save(); renderPaper(); }
      });
    } else {
      var rec = { paraId: info.paraId, start: info.start, end: info.end, type: type };
      S.marks.push(rec);
      if (DASH) DASH.push({
        undo: function () { var k = S.marks.indexOf(rec); if (k >= 0) S.marks.splice(k, 1); save(); renderPaper(); },
        redo: function () { S.marks.push(rec); save(); renderPaper(); }
      });
    }
    save(); renderPaper();
  }
  function clearMarks(info) {
    var keep = [], gone = [];
    S.marks.forEach(function (m) {
      if (m.paraId === info.paraId && m.start < info.end && m.end > info.start) gone.push(m);
      else keep.push(m);
    });
    S.marks = keep;
    if (DASH && gone.length) DASH.push({
      undo: function () { gone.forEach(function (m) { S.marks.push(m); }); save(); renderPaper(); },
      redo: function () {
        S.marks = S.marks.filter(function (m) { return gone.indexOf(m) < 0; });
        save(); renderPaper();
      }
    });
    save(); renderPaper();
  }

  /* ---------------- 复盘批注（左侧栏 + 划线对应） ----------------
   * 数据：S.annots[{id, paraId, start, end, text, note, at}]
   * 只在复盘模式显示；划线是淡紫底 + 下划线，和生词的黄色、定位的绿色区分开。
   * 编号（角标 ①②③）是划线与左侧卡片的唯一对应关系，不靠像素对齐——
   * 页面一滚就错位的绝对定位方案在长文里不可靠。 */
  function annotShow() { return ls("anShow", true) !== false; }

  function annotOrder() {
    var out = [], seen = {};
    $$("#paper .mk-annot").forEach(function (el) {
      var v = el.dataset.an || "";
      if (v.indexOf("go:") !== 0) return;
      var i = +v.slice(3);
      if (seen[i]) return;
      seen[i] = 1; out.push(i);
    });
    (S.annots || []).forEach(function (a, i) { if (!seen[i]) out.push(i); });
    return out;
  }

  function renderAnnots() {
    var box = $("#annot"), main = $("#main");
    var n = (S.annots || []).length;
    var has = n > 0;
    var base = S.mode === "review" && has && !WDONLY;      /* 有批注才占这一列；背单词模式整列收起 */
    var open = base && annotShow();
    if (main) {
      main.classList.toggle("an", base);
      main.classList.toggle("min", base && !open);
    }
    if (!box) return;
    box.hidden = !base;
    box.classList.toggle("min", base && !open);
    if (!base) { box.innerHTML = ""; return; }
    /* 收起后留一条竖条，点它就能再展开——否则「收起」等于把入口一起关了 */
    if (!open) {
      box.innerHTML = '<button class="an-tab" data-an="show" title="展开批注">批注 ' + n + " 条</button>";
      return;
    }
    var list = annotOrder();
    var h = '<div class="an-bar"><b>' + n + "</b> 条批注" +
      '<button data-an="toggle">收起</button></div>';
    if (!list.length) {
      h += '<div class="an-empty">选中正文 → 点浮条上的「批注」，<br>批注会按段落顺序排在这里，<br>划线和卡片用编号对应。</div>';
    } else {
      list.forEach(function (i) {
        var a = S.annots[i]; if (!a) return;
        var it = TEXTMAP[a.paraId] || {};
        h += '<div class="an-card" data-an="card:' + i + '" id="anc-' + i + '">' +
          '<div class="qh"><span class="n">' + (i + 1) + "</span><span>" + esc(it.label || "正文") + "</span></div>" +
          '<div class="qt">「' + esc(String(a.text || "").slice(0, 90)) + '」</div>' +
          '<textarea data-an="edit:' + i + '" placeholder="写批注…">' + esc(a.note || "") + "</textarea>" +
          '<div class="af"><span>' + (a.at ? new Date(a.at).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }) : "") +
          '</span><button data-an="del:' + i + '">删除</button></div>' +
          "</div>";
      });
    }
    box.innerHTML = h;
  }

  function addAnnot(info) {
    S.annots = S.annots || [];
    var a = { id: "a" + Date.now() + Math.floor(Math.random() * 99), paraId: info.paraId,
              start: info.start, end: info.end, text: String(info.text || "").slice(0, 160), note: "", at: Date.now() };
    S.annots.push(a);
    ss("anShow", true);   /* 新加批注一定要看到它：收起状态下自动展开 */
    save(); renderPaper(); renderAnnots();
    setTimeout(function () {
      var t = $('#anc-' + (S.annots.length - 1) + ' textarea');
      if (t) { t.focus(); t.scrollIntoView({ block: "nearest" }); }
    }, 30);
    toast("已加批注，左侧写内容");
  }

  function annotGo(i) {
    var el = $('#paper [data-an="go:' + i + '"]');
    var card = $("#anc-" + i);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.add("hot");
      setTimeout(function () { el.classList.remove("hot"); }, 1500);
    }
    if (card) {
      $$("#annot .an-card").forEach(function (c) { c.classList.remove("on"); });
      card.classList.add("on");
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  function annotAct(act, el) {
    var v = act.split(":");
    var i = +v[1];
    if (v[0] === "toggle") { ss("anShow", false); renderAnnots(); return; }
    if (v[0] === "show") { ss("anShow", true); renderAnnots(); return; }
    if (v[0] === "card") { annotGo(i); return; }
    if (v[0] === "go") { annotGo(i); return; }
    if (v[0] === "del") {
      var a = (S.annots || [])[i];
      if (!a) return;
      if (!confirm("删除这条批注？")) return;
      S.annots.splice(i, 1);
      save(); renderPaper(); renderAnnots();
      toast("已删除");
      return;
    }
    if (v[0] === "edit") { return; }
  }

  /* 批注内容边打边存（不重渲染，避免光标被踢走） */
  function annotInput(el) {
    var v = String(el.dataset.an || "").split(":");
    if (v[0] !== "edit") return;
    var i = +v[1], a = (S.annots || [])[i];
    if (!a) return;
    a.note = el.value;
    save();
    var card = el.closest(".an-card");
    if (card && !card.querySelector(".saved")) {
      var tag = document.createElement("span");
      tag.className = "saved";
      tag.textContent = "已存";
      tag.style.cssText = "font-size:10px;color:#1e7a46;margin-left:6px";
      card.querySelector(".af").appendChild(tag);
      setTimeout(function () { if (tag.parentNode) tag.parentNode.removeChild(tag); }, 1200);
    }
  }

  /* ---------------- 划词 / 点词翻译（复盘模式） ---------------- */
  var popOpen = false, popInfo = null;

  /* 点击位置 → 段落内的词区间 */
  function wordAtPoint(x, y) {
    var r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) {
      var p = document.caretPositionFromPoint(x, y);
      if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); }
    }
    if (!r || !r.startContainer || r.startContainer.nodeType !== 3) return null;
    var node = r.startContainer;
    var el = node.parentElement && node.parentElement.closest("[data-para]");
    if (!el) return null;
    var pre = document.createRange();
    pre.selectNodeContents(el);
    try { pre.setEnd(node, r.startOffset); } catch (e) { return null; }
    var b = KY.text.wordBounds(el.textContent, pre.toString().length);
    if (!b) return null;
    var rect = r.getBoundingClientRect();
    return { paraId: el.dataset.para, start: b.start, end: b.end, text: b.text, rect: rect };
  }

  /* 任意文本节点上点词（背单词卡片 / 例句也能查词，不依赖 data-para） */
  function wordNodeAtPoint(x, y) {
    var r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) {
      var p = document.caretPositionFromPoint(x, y);
      if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); }
    }
    if (!r || !r.startContainer || r.startContainer.nodeType !== 3) return null;
    var node = r.startContainer, s = node.nodeValue || "", i = r.startOffset, a = i, b = i;
    while (a > 0 && /[A-Za-z'\-]/.test(s.charAt(a - 1))) a--;
    while (b < s.length && /[A-Za-z'\-]/.test(s.charAt(b))) b++;
    var txt = s.slice(a, b).replace(/^[-']+|[-']+$/g, "");
    if (!txt || !/[A-Za-z]/.test(txt)) return null;
    var rg = document.createRange();
    rg.setStart(node, a); rg.setEnd(node, b);
    var rect = rg.getBoundingClientRect();
    /* 例句所在的 .sx 里取整句当语境；词卡上点词则给收藏句 */
    var el = node.parentElement, ctx = "";
    var sx = el && el.closest ? el.closest(".sx") : null;
    if (sx) {
      var en = sx.querySelector(".sx-en");
      ctx = en ? en.textContent : "";
    } else if (el && el.closest && el.closest(".srs-card")) {
      var c = srsUI && srsUI.q.length ? pCard(srsUI.q[srsUI.i]) : null;
      ctx = (c && c.ex) || "";
    }
    return { text: txt, rect: rect, ctx: ctx };
  }

  /* ---------------- 全词库查词 ----------------
   * 依次问：生词本 → 本卷标注 → 高频词库(1199) → 考研词库(5528) → 同义替换；
   * 全都没有才算「词库未收录」，这时才去问 AI（结果会缓存，免得同一个词反复花钱）。 */
  function aiWordCache() {
    var c = ls("aiw", null);
    return (c && typeof c === "object") ? c : {};
  }
  function aiWordCached(w) {
    var c = aiWordCache()[String(w || "").toLowerCase()];
    return (c && c.zh) ? c.zh : "";
  }
  function aiWordStore(w, zh) {
    if (!w || !zh) return;
    var c = aiWordCache();
    c[String(w).toLowerCase()] = { zh: zh, at: Date.now() };
    ss("aiw", c);
  }

  function synChinese(k) {
    var arr = synPairs(), i, p;
    for (i = 0; i < arr.length; i++) {
      p = arr[i];
      if (p.a === k && p.a_zh) return p.a_zh;
      if (p.b === k && p.b_zh) return p.b_zh;
    }
    return "";
  }

  function lookupWord(w) {
    var out = { w: String(w || "").trim(), zh: "", src: "", cefr: "", freq: 0, hit: false };
    var k = out.w.toLowerCase().replace(/^[^a-z]+|[^a-z']+$/g, "");
    if (!k) return out;
    out.w = k;

    var st = srsLoad(), c = st.cards[k] || st.cards[lemma(k)];
    if (c) { out.cefr = c.cefr || ""; out.freq = c.freq || 0; }
    if (c && c.g) { out.zh = c.g; out.src = "生词本"; out.hit = true; return out; }

    var v = findVocab(k);
    if (v && v.gloss && v.gloss.length) {
      var g = v.gloss.map(function (x) { return x.zh; }).filter(Boolean).join("；");
      if (g) { out.zh = g; out.src = "本卷标注"; out.hit = true; out.cefr = out.cefr || v.cefr || ""; out.freq = out.freq || v.freq || 0; return out; }
    }

    var rec = wbGet(k);
    if (rec && rec.gloss) {
      out.zh = String(rec.gloss).replace(/…$/, "");
      out.src = "高频词库"; out.hit = true;
      out.cefr = out.cefr || rec.cefr; out.freq = out.freq || rec.freq;
      return out;
    }

    var lx = lexLook(k) || lexLook(lemma(k)) || lexLook(normWord(k));
    if (lx && lx.brief) {
      out.zh = lx.brief; out.src = "考研词库"; out.hit = true;
      out.freq = out.freq || lx.freq;
      return out;
    }

    var sz = synChinese(k);
    if (sz) { out.zh = sz; out.src = "同义替换"; out.hit = true; return out; }

    var ai = aiWordCached(k);
    if (ai) { out.zh = ai; out.src = "AI"; out.hit = true; }
    return out;
  }

  function closePop() {
    var p = $("#pop");
    if (p) { p.hidden = true; p.innerHTML = ""; p.classList.remove("top"); }
    popOpen = false; popInfo = null;
  }

  /* 弹层定位：优先贴着点击位置，空间不够就翻到上面 */
  function placePop(p, anchor, x, y, w, ph) {
    var vw = document.documentElement.clientWidth || window.innerWidth || 1200;
    var vh = document.documentElement.clientHeight || window.innerHeight || 800;
    var r = anchor || { left: x, right: x, top: y, bottom: y };
    var left = Math.min(Math.max(10, r.left - 12), vw - w - 10);
    var top = r.bottom + 8;
    if (top + ph > vh - 8) top = Math.max(8, r.top - ph - 8);
    p.style.width = w + "px";
    p.style.left = left + "px";
    p.style.top = top + "px";
  }

  function openWordPop(info, x, y, anchor, opts) {
    opts = opts || {};
    var word = String(info.text || "").trim().replace(/^[^A-Za-z]+|[^A-Za-z'\-]+$/g, "");
    if (!word) return;
    var d = lookupWord(word), ex = findVocab(word);
    var inBook = !!ex || !!srsLoad().cards[word.toLowerCase()];
    var ctx = info.ctx != null ? info.ctx : (info.paraId ? sentenceAt(info.paraId, info.start) : "");
    popInfo = { info: info, word: word, d: d, ex: ex, inBook: inBook, ctx: ctx, anchor: anchor, top: !!opts.top };

    var h = '<div class="pop-h"><b>' + esc(word) + "</b>" +
      '<span class="pop-tag">' + esc(d.src || "词库未收录") +
        (d.cefr ? " · " + esc(d.cefr) : "") + (d.freq ? " · 句频 " + d.freq : "") + "</span>" +
      '<button class="pop-x" data-pop="close" title="关闭（Esc）">×</button></div>';
    if (d.zh) h += '<div class="pop-g">' + esc(d.zh) + "</div>";
    else h += '<div class="pop-note" id="pop-note">' + (S.settings.apiKey ? "全词库未收录，正在问 AI…" : "全词库未收录（没配 API Key），可自己填") + "</div>" +
              '<input id="pop-gloss" class="pop-in" placeholder="填释义，回车加入">';
    if (ctx) h += '<div class="pop-ex"><span>' + (info.paraId ? "本卷例句" : "所在句") + "</span>" + esc(ctx.slice(0, 150)) + "</div>";
    h += '<div class="pop-f">' +
      (inBook ? '<button class="mini" data-pop="view">已在生词本</button>'
          : '<button class="mini primary" data-pop="add">加入生词</button>') +
      '<button class="mini" data-pop="ai">AI 释义</button>' +
      '<a class="pop-lnk" target="_blank" rel="noreferrer" href="' + wordURL(word) + '">词条 ↗</a>' +
      "</div>";

    if (!opts.top) hideToolbar();
    var p = $("#pop");
    p.innerHTML = h;
    p.hidden = false;
    p.classList.toggle("top", !!opts.top);
    placePop(p, anchor, x, y, 336, 200);
    popOpen = true;

    /* 词库全都没有 → 自动问一次 AI（有 Key 才问；结果缓存，不再重复花钱） */
    if (!d.hit) setTimeout(function () { autoAiWord(); }, 60);
  }

  function repaintPop() {
    var pi = popInfo;
    if (!pi) return;
    openWordPop(pi.info, 0, 0, pi.anchor, { top: pi.top });
  }

  function autoAiWord() {
    if (!popInfo || !popInfo.d || popInfo.d.hit) return;
    if (!S.settings.apiKey) return;
    var w = popInfo.word;
    if (aiBusy[w]) return;
    aiBusy[w] = 1;
    aiDefine(w, popInfo.ctx).then(function (g) {
      delete aiBusy[w];
      if (!g) return;
      aiWordStore(w, g);
      if (popInfo && popInfo.word === w) repaintPop();
    }).catch(function (e) {
      delete aiBusy[w];
      var n = $("#pop-note");
      if (n) n.textContent = "AI 失败：" + ((e && e.message) || e) + "，可自己填";
    });
  }
  var aiBusy = {};

  /* 只问 AI 要「中文释义」，返回字符串（/ai 按钮与自动兜底共用） */
  async function aiDefine(word, ctx) {
    var sys = "你是考研英语二词汇助手。只输出 JSON，不要解释。";
    var usr = "单词：" + word + "\n所在句：" + (ctx || "") +
      '\n请输出 {"gloss":[{"zh":"释义","tag":"高频 或 多义 或 空"}],"cefr":"A1-C2","root":"词根/构词，可空","confusable":"形近词辨析，可空"}';
    var txt = await aiCall(S.settings.modelWord, sys, usr, true);
    var o = parseJSON(txt);
    return (o.gloss || []).map(function (x) { return x.zh + (x.tag ? "（" + x.tag + "）" : ""); }).join("；");
  }

  /* 点正文里的同义组高亮：把这一组（a、b、c…）一次列清楚，可编辑 / 移除 */
  function openSynGroupPop(gid, x, y, anchor) {
    var g = myGroupById(gid);
    if (!g) return;
    popInfo = { kind: "syngroup", gid: gid };
    hideToolbar();
    var chain = g.terms.map(function (t) { return esc(t.w); }).join('<span class="pop-eq">=</span>');
    var h = '<div class="pop-h"><b class="syn-chain">' + chain + "</b>" +
      '<button class="pop-x" data-pop="close" title="关闭">×</button></div>';
    h += '<div class="pop-syn">' + g.terms.map(function (t, i) {
      return '<div class="pop-syn-row"><i>' + "abcde"[i] + "</i><b>" + esc(t.w) + "</b>" +
        '<span>' + esc(t.zh || briefOf(t.w) || "—") + "</span></div>";
    }).join("") + "</div>";
    if (g.no || g.from) {
      h += '<div class="pop-ex"><span>来源</span>' +
        esc(g.from || ("真题 · 第 " + g.no + " 题")) + "</div>";
    }
    h += '<div class="pop-f">' +
      '<button class="mini primary" data-pop="synedit">编辑</button>' +
      '<button class="mini" data-pop="synopen">去同义板块</button>' +
      '<button class="mini" data-pop="syndel">移除</button></div>';
    var p = $("#pop");
    p.innerHTML = h;
    p.hidden = false;
    var vw = document.documentElement.clientWidth || window.innerWidth || 1200;
    var vh = document.documentElement.clientHeight || window.innerHeight || 800;
    var w = 320;
    var r = anchor || { left: x, right: x, top: y, bottom: y };
    var left = Math.min(Math.max(10, r.left - 12), vw - w - 10);
    var ph = 82 + g.terms.length * 26;
    var top = r.bottom + 8;
    if (top + ph > vh - 8) top = Math.max(8, r.top - ph - 8);
    p.style.width = w + "px";
    p.style.left = left + "px";
    p.style.top = top + "px";
    popOpen = true;
  }

  /* ---------------- 同义组编辑器 ----------------
   * 入口只有两个：正文/题干/选项框选后点浮条「同义」；或同义板块里点「新建 / 编辑」。
   * 面板开着时再框选文字，浮条会只剩「用这段」，点一下就把这段填成下一个词。 */
  function openSynEditor(opt) {
    opt = opt || {};
    var terms = (opt.terms && opt.terms.length) ? opt.terms : [{ w: "", zh: "" }, { w: "", zh: "" }];
    SE = {
      id: opt.id || "",
      from: opt.from || "", no: +opt.no || 0,
      terms: terms.map(function (t) {
        return { w: String((t && t.w) || ""), zh: String((t && t.zh) || ""), mark: (t && t.mark) || null };
      })
    };
    while (SE.terms.length < 2) SE.terms.push({ w: "", zh: "", mark: null });
    hideToolbar();
    renderSynEditor();
    setTimeout(function () {
      var el = $('#syned .se-row:not(.filled) .se-w') || $('#syned .se-w');
      if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
    }, 30);
  }
  function closeSynEditor() {
    SE = null;
    var box = $("#syned");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }
  function renderSynEditor() {
    var box = $("#syned");
    if (!box || !SE) return;
    box.hidden = false;
    var h = '<div class="se-h"><b>' + (SE.id ? "编辑同义组" : "新建同义组") + "</b>" +
      '<span class="se-sub">a = b = c 算同一组</span>' +
      '<button class="se-x" data-syned="close" title="关闭">×</button></div>';
    h += '<div class="se-rows">';
    SE.terms.forEach(function (t, i) {
      h += '<div class="se-row' + (t.w ? " filled" : "") + '">' +
        '<span class="se-i">' + ("abcde"[i] || "·") + "</span>" +
        '<input class="se-w" data-se="w:' + i + '" value="' + esc(t.w) + '" placeholder="英文词 / 短语" autocomplete="off" spellcheck="false">' +
        '<input class="se-z" data-se="z:' + i + '" value="' + esc(t.zh) + '" placeholder="中文释义" autocomplete="off" spellcheck="false">' +
        (SE.terms.length > 2 ? '<button class="se-del" data-syned="del:' + i + '" title="删掉这个词">✕</button>' : "") +
        '<span class="se-mk' + (t.mark ? " on" : "") + '" title="' + (t.mark ? "已标在原文里" : "没在原文里标位置（只进词库，正文不画高亮）") + '">' +
        (t.mark ? "标" : "·") + "</span></div>";
    });
    h += "</div>";
    h += '<div class="se-tip">想加替换词：在正文 / 题干 / 选项里框选，点浮条上的「用这段」；也可以直接在上面打字。</div>';
    h += '<div class="se-f"><button class="mini" data-syned="add">＋ 再加一个词</button>' +
      '<span class="grow"></span>' +
      '<button class="mini primary" data-syned="save">保存</button>' +
      '<button class="mini" data-syned="close">取消</button></div>';
    box.innerHTML = h;
  }
  function seSyncInputs() {
    if (!SE) return;
    $$("#syned .se-row").forEach(function (row) {
      var wi = row.querySelector(".se-w"), zi = row.querySelector(".se-z");
      var i = +(String((wi && wi.dataset.se) || "w:0").split(":")[1] || 0);
      if (!SE.terms[i]) return;
      SE.terms[i].w = wi ? wi.value.trim() : "";
      SE.terms[i].zh = zi ? zi.value.trim() : "";
    });
  }
  function seSave() {
    if (!SE) return;
    seSyncInputs();
    var terms = [];
    SE.terms.forEach(function (t) {
      var w = String(t.w || "").trim();
      if (!w) return;
      if (terms.some(function (x) { return x.w.toLowerCase() === w.toLowerCase(); })) return;
      terms.push({ w: w, zh: String(t.zh || "").trim() || briefOf(w), mark: t.mark || null });
    });
    if (terms.length < 2) { toast("至少两个词才算同义组，比如 decide = determine"); return; }
    var ok = SE.id ? myUpdateGroup(SE.id, terms)
                   : myAddGroup(terms, { from: SE.from || "手动框选", no: SE.no || 0 });
    if (ok === false) return;
    var name = terms.map(function (t) { return t.w; }).join(" = ");
    closeSynEditor();
    if (S && S.paper) { renderPaper(); renderSide(); }
    if (SYNUI) renderSyn(true);
    toast("已保存同义组：" + name);
  }
  function seAddFromSel(info) {
    if (!SE || !info) return;
    var w = String(info.text || "").replace(/\s+/g, " ").trim();
    if (!w) return;
    if (SE.terms.some(function (t) { return t.w.toLowerCase() === w.toLowerCase(); })) {
      toast("这组里已经有「" + w + "」了"); return;
    }
    var idx = -1;
    for (var i = 0; i < SE.terms.length; i++) if (!String(SE.terms[i].w || "").trim()) { idx = i; break; }
    var term = { w: w, zh: briefOf(w), mark: { paraId: info.paraId, start: info.start, end: info.end } };
    if (idx >= 0) SE.terms[idx] = term; else SE.terms.push(term);
    if (SE.terms.length < 2) SE.terms.push({ w: "", zh: "", mark: null });
    renderSynEditor();
    toast("已加入：" + w + "（记得点保存）");
  }
  function synStartFromSel(info) {
    var w = String((info && info.text) || "").replace(/\s+/g, " ").trim();
    if (!w) { toast("先框选要收的词"); return; }
    openSynEditor({
      terms: [
        { w: w, zh: briefOf(w), mark: { paraId: info.paraId, start: info.start, end: info.end } },
        { w: "", zh: "", mark: null }
      ]
    });
  }

  function popAct(a) {
    if (!popInfo) return;
    if (a === "close") { closePop(); return; }
    if (a === "synedit" || a === "synopen" || a === "syndel") {
      if (popInfo.kind !== "syngroup") return;
      var gid = popInfo.gid, g = myGroupById(gid);
      if (a === "synedit") {
        closePop();
        if (g) openSynEditor({ id: g.id, terms: g.terms, from: g.from, no: g.no });
        return;
      }
      if (a === "syndel") {
        myDelGroup(gid);
        closePop();
        renderPaper(); renderSide();
        toast("已移除这一组");
        return;
      }
      closePop(); openSyn("mine"); return;
    }
    if (a === "view") {
      var idx = popInfo.ex ? S.vocab.indexOf(popInfo.ex) : -1;
      var w0 = popInfo.word;
      closePop();
      if (idx >= 0) { showVocabCard(idx); return; }
      if (srsIsOpen()) srGoto(w0);
      else toast("「" + w0 + "」已在生词本，打开「背单词」就能复习");
      return;
    }
    if (a === "ai") { aiWord(popInfo.word, popInfo.ctx); return; }
    if (a === "add") {
      var g = $("#pop-gloss") ? $("#pop-gloss").value.trim() : "";
      if (!g && popInfo.d && popInfo.d.zh) g = popInfo.d.zh;
      if (!g) {
        var box = $("#pop-gloss");
        if (box) { box.focus(); toast("填个释义，或点 AI 释义"); }
        return;
      }
      var info = popInfo.info, word = popInfo.word;
      var exTxt = String(popInfo.ctx || "").slice(0, 320);
      var zr = zhForCard(word, info.paraId, exTxt);
      var exZh = zr.zh, exZhAll = zr.whole ? 1 : 0;
      var cefr = (popInfo.d && popInfo.d.cefr) || "", freq = (popInfo.d && popInfo.d.freq) || 0;
      if (info.paraId) {
        S.vocab.push({
          id: "v" + Date.now(), headword: word, paraId: info.paraId, start: info.start, end: info.end,
          gloss: [{ zh: g }], cefr: cefr, freq: freq,
          url: wordURL(word), source: popInfo.d && popInfo.d.src === "高频词库" ? "bank" : "manual", verified: true,
          at: new Date().toISOString(), example: exTxt
        });
      }
      SRS.ensure(srsLoad(), {
        w: word, g: g, cefr: cefr, freq: freq,
        url: wordURL(word), src: info.paraId ? "review" : "look",
        ex: exTxt, exZh: exZh, exZhAll: exZhAll,
        exPid: info.paraId ? S.paper.id : "", exPara: info.paraId || "",
        exSrc: info.paraId ? paraLabel(S.paper, S.paper.id, info.paraId) : ""
      });
      srsSave(); save(); closePop();
      if (info.paraId) { renderPaper(); renderSide(); renderNav(); }
      toast("已加入生词：" + word);
    }
  }

  /* 加入生词时就带上这句的中文：例句库同句 → 句译索引 → 段译按句对齐 */
  function zhForCard(word, paraId, sent) {
    var SENT = window.KY && window.KY.sent;
    if (SENT && sent) {
      var bk = SENT.lookup(word);
      if (bk) {
        var nk = SENT.normKey(sent);
        for (var i = 0; i < bk.list.length; i++) {
          if (SENT.normKey(bk.list[i].en) === nk) return { zh: bk.list[i].zh || "", whole: false };
        }
      }
    }
    var sz = lookupSentZh(sent);
    if (sz && sz.zh) return { zh: sz.zh, whole: false };
    return paraId ? zhOfSent(paraId, sent) : { zh: "", whole: false };
  }

  /* 右键：优先翻译选中的词组，否则翻译右键处的单词 */
  document.addEventListener("contextmenu", function (e) {
    if (!S || S.mode !== "review") return;
    if (e.target.closest("#pop, #modal, #srs, #side, #toolbar, header")) return;
    var sel = selInfo();
    if (sel && sel.text && sel.text.trim()) {
      var sr = null;
      try { sr = window.getSelection().getRangeAt(0).getBoundingClientRect(); } catch (err) {}
      e.preventDefault(); openWordPop(sel, e.clientX, e.clientY, sr); return;
    }
    var hit = wordAtPoint(e.clientX, e.clientY);
    if (hit) { e.preventDefault(); openWordPop(hit, e.clientX, e.clientY, hit.rect); }
  });

  /* 单击词即翻译（复盘模式）；选字过程中不打扰 */
  document.addEventListener("click", function (e) {
    if (e.target.closest("#pop")) return;
    var had = popOpen;
    closePop();
    if (!S || S.mode !== "review") return;
    /* 复盘模式下选项是静态块（<div class="opt static">，非 button），可点词翻译；
       做题/二刷的选项是 <button data-pick>，已被上面 button 排除 */
    if (e.target.closest("#modal, #srs, #side, #toolbar, header, button, a, [data-vocab], [data-long], [data-ana], .navq")) return;
    if (e.detail > 1) return;                              // 双击留给系统选中
    var sel = window.getSelection();
    if (sel && String(sel).trim()) return;                  // 正在划词
    /* 先看是不是点在「同义组」高亮上：那样给的是整组，而不是单个词 */
    var synEl = e.target.closest("#paper [data-synpair]");
    if (synEl) {
      e.preventDefault();
      openSynGroupPop(synEl.getAttribute("data-synpair"), e.clientX, e.clientY, synEl.getBoundingClientRect());
      return;
    }
    var hit = wordAtPoint(e.clientX, e.clientY);
    if (hit) { openWordPop(hit, e.clientX, e.clientY, hit.rect); }
    else if (had) { /* 点到空白：已经关掉了 */ }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && popOpen && e.target && e.target.id === "pop-gloss") {
      e.preventDefault(); popAct("add");
    }
    if (e.key === "Enter" && e.target && e.target.id === "et-in") {
      e.preventDefault();
      var box = e.target.closest(".et");
      etagSave(+(box ? box.dataset.no : 0), e.target.value);
    }
  });

  /* 滚动时收起浮层，避免跟内容错位 */
  if (typeof window.addEventListener === "function") {
    window.addEventListener("scroll", function () { if (popOpen) closePop(); }, { passive: true });
  }

  /* 背单词里点词也能查词库：浮层要盖在 SRS 之上（.top） */
  document.addEventListener("click", function (e) {
    if (!srsIsOpen()) return;
    if (e.target.closest("#pop, #modal, #srs-sr")) return;
    closePop();
    if (e.target.closest("button, a, input, textarea, .srs-head, .srs-grades, .srs-pager, .srs-f")) return;
    if (e.detail > 1) return;
    var sel = window.getSelection();
    if (sel && String(sel).trim()) return;
    var hit = wordNodeAtPoint(e.clientX, e.clientY);
    if (!hit) return;
    srResetBox();                 /* 不是用搜索框查的，框里的旧词要清掉 */
    openWordPop({ text: hit.text, ctx: hit.ctx, paraId: "", start: 0, end: 0, rect: hit.rect },
      e.clientX, e.clientY, hit.rect, { top: true });
  });

  /* ---------------- 生词 ---------------- */
  function sentenceAt(paraId, start) {
    var it = TEXTMAP[paraId];
    return it ? expandSentence(it.text, start) : "";
  }

  function openVocab(info) {
    var word = info.text.trim().replace(/^[^A-Za-z]+|[^A-Za-z'\-]+$/g, "");
    if (!word) { toast("请选中一个英文单词"); return; }
    var d = lookupWord(word);
    var rec = d.hit ? { cefr: d.cefr, freq: d.freq, gloss: d.zh } : null;
    var ctx = sentenceAt(info.paraId, info.start);
    var body = '<div class="vw"><div class="vw-h"><b>' + esc(word) + "</b>" +
      (d.cefr || d.freq ? '<span class="tag">' + esc(d.cefr || "") + (d.freq ? " · 句频 " + d.freq : "") + "</span>" : "") + "</div>";
    if (rec) body += '<div class="vw-g">' + esc(rec.gloss) + "</div>";
    body += '<div class="vw-src">' + (d.src ? d.src + "命中" : "全词库未收录，可用 AI 生成") + "</div>";
    body += '<label class="lf">释义（可改，格式：释义（高频/多义）；）</label>' +
      '<input id="vw-gloss" value="' + esc(d.zh || "") + '">';
    body += '<div class="vw-ctx"><span>本卷例句</span><i>' + esc(ctx.slice(0, 220)) + "</i></div>";
    body += '<a class="lnk" target="_blank" rel="noreferrer" href="' + wordURL(word) + '">打开懒笔记词条 ↗</a>';
    body += '<div class="vw-f"><button class="mini" id="vw-ai">AI 释义</button>' +
      '<button class="mini primary" id="vw-save">保存标注</button></div></div>';
    modal(body);
    $("#vw-ai").onclick = function () { aiWord(word, ctx); };
    $("#vw-save").onclick = function () {
      var g = $("#vw-gloss").value.trim();
      if (!g) { toast("先填释义"); return; }
      S.vocab.push({
        id: "v" + Date.now(), headword: word, paraId: info.paraId, start: info.start, end: info.end,
        gloss: [{ zh: g }], cefr: d.cefr || "", freq: d.freq || 0,
        url: wordURL(word), source: d.src === "高频词库" ? "bank" : "manual", verified: true,
        at: new Date().toISOString(), example: ctx.slice(0, 320)
      });
      SRS.ensure(srsLoad(), {
        w: word, g: g, cefr: d.cefr || "", freq: d.freq || 0,
        url: wordURL(word), ex: ctx.slice(0, 320), exSrc: paraLabel(S.paper, S.paper.id, info.paraId),
        exZh: zhForCard(word, info.paraId, ctx).zh,
        exZhAll: zhForCard(word, info.paraId, ctx).whole ? 1 : 0,
        exPid: S.paper.id, exPara: info.paraId,
        src: d.src === "高频词库" ? "bank" : "manual"
      });
      srsSave();
      save(); closeModal(); renderPaper(); renderSide(); toast("已标注：" + word);
    };
  }

  function wordURL(w) {
    /* 懒笔记的词条页 /kaoyan/words/<w>/ 已 301 到失效的旧 COS 域名（cos-website...myqcloud.com），
       改用有道词典（稳定、国内可直连） */
    var q = encodeURIComponent(String(w).trim());
    return "https://dict.youdao.com/result?word=" + q + "&lang=en";
  }

  function showVocabCard(idx) {
    var v = S.vocab[idx]; if (!v) return;
    var html = '<div class="vw"><div class="vw-h"><b>' + esc(v.headword) + "</b>" +
      (v.cefr ? '<span class="tag">' + v.cefr + (v.freq ? " · 句频 " + v.freq : "") + "</span>" : "") + "</div>" +
      '<div class="vw-g">' + (v.gloss || []).map(function (g) { return esc(g.zh) + (g.tag ? "（" + esc(g.tag) + "）" : ""); }).join("；") + "</div>" +
      (v.example ? '<div class="vw-ctx"><span>出处</span><i>' + esc(v.example) + "</i></div>" : "") +
      '<a class="lnk" target="_blank" rel="noreferrer" href="' + v.url + '">打开懒笔记词条 ↗</a>' +
      '<div class="vw-f"><button class="mini" data-del="' + idx + '">删除标注</button><button class="mini" data-close="1">关闭</button></div></div>';
    modal(html);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-del]");
    if (b && b.dataset.del != null) { S.vocab.splice(+b.dataset.del, 1); save(); closeModal(); renderPaper(); renderSide(); }
  });

  /* ---------------- 长难句 ---------------- */
  function openLong(info) {
    var sent = expandSelSentence(info);
    var builtin = findT46(sent);
    var body = '<div class="lw"><div class="lw-h">长难句卡</div>' +
      '<div class="lw-src">' + esc(sent) + "</div>";
    if (builtin) {
      body += '<div class="lw-tag ok">命中内置意群（46 翻译官方解析）</div>' + longCardHTML(builtin);
      setTimeout(bindCopy, 0);
    } else {
      body += '<div class="lw-tag">需要 AI 生成（设置里填 DeepSeek Key）或手动粘贴</div>' +
        '<div class="lw-f"><button class="mini primary" id="lw-ai">AI 生成</button>' +
        '<button class="mini" id="lw-paste">手动粘贴</button></div><div id="lw-out"></div>';
    }
    body += '<div class="lw-f"><button class="mini" id="lw-save">存为长难句</button><button class="mini" data-close="1">关闭</button></div></div>';
    modal(body, { wide: true });
    window.__longPending = { info: info, sent: sent, card: builtin };
    if ($("#lw-ai")) $("#lw-ai").onclick = function () { aiLong(sent, null); };
    if ($("#lw-paste")) $("#lw-paste").onclick = function () { aiLong(sent, "manual"); };
    $("#lw-save").onclick = function () {
      var c = window.__longPending.card;
      if (!c) { toast("还没有解析内容"); return; }
      var lps = locateLong({ en: sent, chunks: c.chunks });
      if (!lps.length) lps = [{ paraId: info.paraId, start: info.start, end: info.end }];
      S.longs.push({
        id: "l" + Date.now(), spans: lps, paraId: lps[0].paraId, start: lps[0].start, end: lps[0].end, text: sent, en: sent,
        chunks: c.chunks, translation: c.translation,
        verified: !!c.verified, at: new Date().toISOString()
      });
      save(); closeModal(); renderPaper(); renderSide(); toast("已存长难句");
    };
  }

  function expandSelSentence(info) {
    var it = TEXTMAP[info.paraId];
    var t = it ? it.text : null;
    if (!t) return info.text;
    return expandSentence(t, Math.min(info.start, info.end));
  }

  function findT46(sent) {
    var n = sent.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
    for (var i = 0; i < T46.length; i++) {
      var m = T46[i].en.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
      if (m === n || (m.length > 40 && (n.indexOf(m) === 0 || m.indexOf(n) === 0))) {
        return { chunks: T46[i].chunks, translation: T46[i].translation, verified: true };
      }
    }
    return null;
  }

  function longCardHTML(card) {
    var out = longPlainText(card);
    return '<pre class="longtxt">' + esc(out) + "</pre>" +
      '<div class="lw-f"><button class="mini" id="lw-copy">复制纯文本</button></div>';
  }

  function longPlainText(card) {
    /* 英文部分优先用卡里存的整块（意群分行）；没有才用各块的 en */
    var lines = (card.en && String(card.en).trim())
      ? String(card.en).trim()
      : card.chunks.map(function (c) { return c.en; }).filter(Boolean).join("\n");
    var body = card.chunks.map(function (c) {
      var words = c.en.trim().split(/\s+/);
      var show = c.en ? c.en.replace(/\s+/g, " ") : (c.zh || "");
      if (c.en && words.length < 3 && c.zh) show = c.zh;
      return "[" + show + "]【" + c.role + "】";
    }).join("\n");
    return lines + "\n\n" + body + "\n翻译：" + card.translation;
  }

  /* ---------------- 背单词：间隔重复 ---------------- */
  var SRS = window.KY.srs;
  var srsStore = null, srsUI = null;

  function srsIsOpen() { return !$("#srs").hidden; }

  function srsLoad() {
    if (srsStore) return srsStore;
    var raw = null, bad = false;
    try {
      var txt = localStorage.getItem("ky2:srs");
      if (txt) { try { raw = JSON.parse(txt); } catch (e) { bad = true; } }
    } catch (e) { bad = true; }
    /* 数据坏了别急着重建空库：先看最近的备份还能不能救 */
    if (bad || !raw) {
      var baks = srsScanBackups();
      for (var i = 0; i < baks.length; i++) {
        if (baks[i].progressed > 0) {
          srsStore = baks[i].srs;
          try { ss("srs", srsStore); } catch (e) {}
          setTimeout(function () { toast("背诵数据读取异常，已从 " + baks[0].progressed + " 张卡的备份恢复"); }, 800);
          break;
        }
      }
    }
    srsStore = srsStore || raw || SRS.emptyStore();
    srsStore.cards = srsStore.cards || {};
    srsStore.day = srsStore.day || {};
    srsStore.cfg = Object.assign({ newPerDay: 20, revPerDay: 100, mix: 4 }, srsStore.cfg || {});
    return srsStore;
  }
  function srsSave() {
    if (!srsStore) return;
    ss("srs", srsStore);
    if (window.KY.store) window.KY.store.syncSRS(srsStore);
    srsGuard();                       // 记录水位 + 每小时快照，防止被覆盖后无从恢复
  }

  /* ---------------- 多本词书（生词本 / 高频词汇 / 考研词库） ----------------
   * 生词本沿用老的 ky2:srs；另外两本各存一份 ky2:srs:hf / ky2:srs:ky。
   * 词表是内置数据，只有真背过的词才落卡片——不然 5528 张空卡白占几百 KB。
   * 三本的 day/cfg 也各存一份，所以同一个词在两本书里的排期互不影响。 */
  var BOOKS = [
    { id: "vocab", name: "生词本", sub: "复盘时标出来的" },
    { id: "hf", name: "高频词汇", sub: "1199 个高频词" },
    { id: "ky", name: "考研词库", sub: "5528 个考研词" }
  ];
  var BOOKIDX = {}, BOOKST = {};

  function bookDef(id) {
    for (var i = 0; i < BOOKS.length; i++) if (BOOKS[i].id === id) return BOOKS[i];
    return BOOKS[0];
  }
  function isBook(id) { return id === "hf" || id === "ky"; }

  /* 高频词表内置顺序就是考频降序（no 1..1199，freq 从 304 递减到 8）。
     「只背最高频的一半」开关打开后，词书范围缩到前 ceil(n/2) 个（1199 → 前 600）。
     范围外的词只是不参与排期 / 不显示，卡片仍然留在 st.cards 里，关掉开关原样回来。 */
  function hfHalfOn() { return !!bookStore("hf").cfg.topHalf; }
  function hfTopN(total) { return Math.ceil((total || 0) / 2); }
  /* 当前词书的可见范围：生词本返回 null；高频词书开关打开时返回 top 子集 */
  function bookView(id) {
    var idx = bookIndex(id);
    if (!idx) return null;
    if (id === "hf" && hfHalfOn()) return idx.top;
    return idx;
  }

  function bookIndex(id) {
    if (!isBook(id)) return null;
    if (BOOKIDX[id]) return BOOKIDX[id];
    var map = {}, list = [], seen = {};
    if (id === "hf") {
      (D.wordbank || []).forEach(function (r) {
        var w = String(r[0] || "").trim();
        if (!w) return;
        var k = w.toLowerCase();
        if (seen[k]) return;
        seen[k] = 1;
        map[k] = {
          w: w, cefr: r[1] || "",
          /* 词表里的释义按词性分段用 | 隔开，卡片上换成中文分号更顺眼（末尾的 … 保留，表示原文就截断了） */
          g: String(r[2] || "").replace(/\s*\|\s*/g, "；"),
          freq: r[3] || 0
        };
        list.push(map[k]);
      });
    } else {
      var L = D.lex || {};
      (L.w || []).forEach(function (w, i) {
        var k = String(w || "").toLowerCase().trim();
        if (!k || seen[k]) return;
        seen[k] = 1;
        map[k] = { w: w, g: (L.b && L.b[i]) || "", cefr: "", freq: (L.f && L.f[k]) || 0 };
        list.push(map[k]);
      });
    }
    var out = { map: map, list: list };
    if (id === "hf") {
      var hlist = list.slice(0, hfTopN(list.length)), hset = {};
      hlist.forEach(function (it) { hset[String(it.w).toLowerCase()] = 1; });
      out.top = { map: map, list: hlist, set: hset };
    }
    BOOKIDX[id] = out;
    return out;
  }

  function bookStore(id) {
    if (!isBook(id)) return srsLoad();
    if (BOOKST[id]) return BOOKST[id];
    var st = ls("srs:" + id, null) || { v: 1, cards: {}, day: {}, cfg: null };
    st.cards = st.cards || {};
    st.day = st.day || {};
    st.cfg = Object.assign({ newPerDay: 20, revPerDay: 100, mix: 4 }, st.cfg || {});
    BOOKST[id] = st;
    return st;
  }
  function bookSave(id) {
    if (!isBook(id)) { srsSave(); return; }
    var st = bookStore(id);
    ss("srs:" + id, st);
    if (window.KY.store && window.KY.store.syncBook) window.KY.store.syncBook(id, st);
  }
  /* 面板当前停在哪本词书 */
  function curBook() { return (srsUI && srsUI.book) || "vocab"; }
  function pStore() { return bookStore(curBook()); }
  function pSave() { bookSave(curBook()); }
  function pCard(key) {
    var st = pStore(), c = st.cards[key];
    if (c) return c;
    var idx = bookIndex(curBook());
    var it = idx && idx.map[key];
    return it ? SRS.newCard(it) : null;
  }
  /* 一本词书今天要做什么。withQueue=false 只算数字（顶栏角标 / 入口卡片用） */
  function bookPlan(id, withQueue) {
    var st = bookStore(id);
    if (!isBook(id)) {
      var p0 = SRS.plan(st, Date.now(), st.cfg);
      p0.cfg = st.cfg;
      return p0;
    }
    var now = Date.now(), cfg = st.cfg, cards = st.cards;
    var idx = bookView(id), due = [], news = [], known = 0, inView = 0;
    Object.keys(cards).forEach(function (k) {
      if (idx.set && !idx.set[k]) return;   /* 开关打开：范围外的卡不参与今天的排期（数据保留） */
      var c = cards[k];
      inView++;
      if (c.st === SRS.KNOWN) { known++; return; }
      if (c.st === SRS.NEW) news.push(c);
      else if (SRS.isDue(c, now)) due.push(c);
    });
    due.sort(function (a, b) { return (a.due - b.due) || (b.d - a.d); });
    news.sort(function (a, b) { return (a.added || 0) - (b.added || 0); });
    /* 一次都没碰过的词 = 词表范围 - 范围内已有卡（O(1)，别每帧去遍历 5528 个词） */
    var fresh = Math.max(0, idx.list.length - inView);
    var out = {
      dueAll: due.length, newAll: fresh + news.length, known: known,
      total: idx.list.length, cfg: cfg
    };
    if (withQueue) {
      var pick = news.slice(), room = Math.max(0, (cfg.newPerDay || 0) - news.length);
      for (var i = 0; i < idx.list.length && room > 0; i++) {
        var it = idx.list[i];
        if (cards[it.w.toLowerCase()]) continue;
        pick.push(SRS.newCard(it));
        room--;
      }
      out.due = due.slice(0, cfg.revPerDay || 0);
      out.news = pick.slice(0, cfg.newPerDay || 0);
    }
    return out;
  }
  function booksDueTotal() {
    var n = 0;
    BOOKS.forEach(function (b) {
      try { n += bookPlan(b.id, false).dueAll; } catch (e) {}
    });
    return n;
  }

  /* 把各卷已标注的生词并入卡片库（同一词只建一次，释义/例句取最新） */
  function srsImport() {
    var st = srsLoad();
    listPapers().forEach(function (p) {
      var pid = (p.paper && p.paper.id) || "";
      (p.vocab || []).forEach(function (v) {
        var ex = String(v.example || "").trim();
        var src = "";
        if (!ex && v.paraId) {
          ex = sentenceInPaper(p.paper, v.paraId, v.start || 0);
          if (ex) src = paraLabel(p.paper, pid, v.paraId);
        }
        SRS.ensure(st, {
          w: v.headword, g: (v.gloss || []).map(function (x) { return x.zh; }).join("；"),
          cefr: v.cefr, freq: v.freq, url: v.url, ex: ex, exSrc: src, src: v.source || ""
        });
      });
    });
    srsBackfillEx(st);
    srsSave();
  }

  /* 整句：从 start 出发扩到句末标点
   * 旧写法用 t.slice(b, b+2) 去匹配 /[.!?](\s|$)/，$ 匹配的是「两字符切片」的结尾，
   * 于是 "years." 这种窗口一命中就停在字母上，句号被吃掉；句号后没空格时又会整段吞。
   * 现在按「标点 + 可选的收尾引号/括号 + 空白或文本结尾」判定，标点本身一定收进来。 */
  var SENT_END = /[.!?]/;
  var SENT_CLOSE = /["'”’)\]]/;
  function expandSentence(t, start) {
    t = String(t || "");
    if (!t) return "";
    var a = Math.max(0, Math.min(start || 0, t.length - 1)), b = a, j;
    /* 往前：上一个句末标点之后就是本句开头 */
    while (a > 0) {
      var k = a - 1;
      if (SENT_END.test(t.charAt(k))) {
        j = k + 1;
        while (j < t.length && SENT_CLOSE.test(t.charAt(j))) j++;
        if (j >= t.length || /\s/.test(t.charAt(j))) { a = j; break; }
      }
      a--;
    }
    /* 往后：本句的句末标点 + 收尾引号一起收进来 */
    while (b < t.length) {
      if (SENT_END.test(t.charAt(b))) {
        j = b + 1;
        while (j < t.length && SENT_CLOSE.test(t.charAt(j))) j++;
        if (j >= t.length || /\s/.test(t.charAt(j))) { b = j; break; }
      }
      b++;
    }
    return t.slice(a, b).trim();
  }

  /* 指定卷的某段 → 整句（不依赖当前会话，回填用） */
  function sentenceInPaper(paper, paraId, start) {
    if (!paper || !paraId) return "";
    var p = null;
    (paper.sections || []).forEach(function (s) {
      if (p) return;
      (s.texts || []).forEach(function (h) {
        if (p) return;
        paragraphsOf(h).forEach(function (x) { if (!p && x.id === paraId) p = x; });
      });
    });
    return p ? expandSentence(p.en, start) : "";
  }

  /* ---------------- 例句译文 ----------------
   * 懒笔记只给到「段译」，没有句译。中文版和英文版通常逐句对译、句数相同，
   * 所以先按句切分、句数相等就取同序号那句；对不齐才退回整段译文（标注「段译」）。*/
  function splitSentEn(t) {
    var s = String(t || ""), out = [], start = 0, i = 0, j;
    while (i < s.length) {
      if (SENT_END.test(s.charAt(i))) {
        j = i + 1;
        while (j < s.length && SENT_CLOSE.test(s.charAt(j))) j++;
        if (j >= s.length || /\s/.test(s.charAt(j))) { out.push(s.slice(start, j).trim()); start = j; i = j; continue; }
      }
      i++;
    }
    if (s.slice(start).trim()) out.push(s.slice(start).trim());
    return out;
  }
  function splitSentZh(t) {
    var s = String(t || ""), out = [], start = 0, i = 0, j;
    while (i < s.length) {
      if (/[。！？]/.test(s.charAt(i))) {
        j = i + 1;
        while (j < s.length && /[”’）】」』]/.test(s.charAt(j))) j++;
        out.push(s.slice(start, j).trim()); start = j; i = j; continue;
      }
      i++;
    }
    if (s.slice(start).trim()) out.push(s.slice(start).trim());
    return out;
  }
  function cmpKey(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  /* 构建时生成的「句 → 句译」索引（懒笔记段译按句切开对齐）。
     有了它，任何一句真题原文都能拿到中文，不用在浏览器里解析 docx。 */
  var SENTZH = null;
  function sentZhMap() {
    if (SENTZH) return SENTZH;
    var raw = (D.sentZh && D.sentZh.length) ? D.sentZh : [], m = new Map();
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it || !it[0]) continue;
      var k = cmpKey(it[0]).slice(0, 80);
      if (k && !m.has(k)) m.set(k, it);
    }
    SENTZH = m;
    return m;
  }
  function lookupSentZh(sent) {
    var m = sentZhMap(), k = cmpKey(sent);
    if (!k || !m.size) return null;
    var hit = m.get(k) || m.get(k.slice(0, 80));
    if (hit) return { en: hit[0], zh: hit[1] };
    /* 老卡片存的例句可能被截断过：拿前 40 个字母做前缀匹配 */
    var pre = k.slice(0, 40);
    if (pre.length < 20) return null;
    var found = null;
    m.forEach(function (v, key) {
      if (found || key.indexOf(pre) !== 0) return;
      found = { en: v[0], zh: v[1] };
    });
    return found;
  }

  /* 返回 { zh, whole }：whole=true 表示只能给整段译文 */
  function alignZh(paraEn, paraZh, sent) {
    var zh = String(paraZh || "").trim();
    if (!zh) return { zh: "", whole: false };
    var es = splitSentEn(paraEn), zs = splitSentZh(zh), k = cmpKey(sent), idx = -1, i, n;
    for (i = 0; i < es.length; i++) {
      n = cmpKey(es[i]);
      if (k && (n === k || (n && n.indexOf(k) === 0) || (k && k.indexOf(n) === 0))) { idx = i; break; }
    }
    if (idx >= 0 && es.length === zs.length) return { zh: zs[idx], whole: false };
    if (es.length === 1 && zs.length === 1) return { zh: zs[0], whole: false };
    return { zh: zs.join(""), whole: true };
  }

  /* 当前卷：段落 id + 句 → { zh, whole } */
  function zhOfSent(paraId, sent) {
    var it = TEXTMAP[paraId];
    if (!it || !it.zh) return { zh: "", whole: false };
    return alignZh(it.text, it.zh, sent);
  }

  /* 任意卷（回填用）：段落 id + 句 → 段译按句对齐 */
  function zhOfSentIn(paper, pid, paraId, sent) {
    if (!paper || !paraId) return { zh: "", whole: false };
    var paras = parseParagraphs(paper), p = paras[paraId];
    if (!p) return { zh: "", whole: false };
    var lz = LAZY[pid] || null;
    var sec = p.block && p.block.questions && p.block.questions.length ? lazySec(p.block.questions[0].no, lz) : null;
    var zh = paraZhOf(sec, p.idx, p.en);
    if (!zh) return { zh: "", whole: false };
    return alignZh(p.en, zh, sent);
  }

  /* 句子 → 它所在的段落 id（例句可能来自别的卷，回填时按句子找段） */
  function findParaBySentence(paper, sent) {
    var k = cmpKey(sent).slice(0, 80);
    if (!k) return "";
    var pm = parseParagraphs(paper), ids = Object.keys(pm), found = "";
    for (var i = 0; i < ids.length; i++) {
      var t = cmpKey(pm[ids[i]].en);
      if (t.indexOf(k) >= 0 || (t.length > 40 && k.indexOf(t.slice(0, 80)) === 0)) { found = ids[i]; break; }
    }
    return found;
  }

  /* 段落标签：英语二 2026 · Text 2 · 第3段（题干/选项也走 TEXTMAP） */
  function paraLabel(paper, pid, paraId) {
    var it = TEXTMAP[paraId];
    if (it && it.label) return it.label;
    var title = (PAPERS[pid] && PAPERS[pid].title) || "";
    var head = "", idx = 0;
    (paper && paper.sections ? paper.sections : []).forEach(function (s) {
      (s.texts || []).forEach(function (h) {
        var ps = paragraphsOf(h);
        for (var i = 0; i < ps.length; i++) {
          if (ps[i].id === paraId) { head = h.title || s.name || ""; idx = i + 1; }
        }
      });
    });
    return [title, head, idx ? "第" + idx + "段" : ""].filter(Boolean).join(" · ");
  }

  /* 在一卷正文里搜该词（含屈折变化）首次出现 */
  function scanTerm(paper, word) {
    var w = String(word || "").toLowerCase().trim();
    if (!w) return null;
    var SENT = window.KY && window.KY.sent;
    var re = SENT && SENT.headRe ? SENT.headRe(w)
      : new RegExp("\\b" + (w.indexOf(" ") >= 0 ? w : lemma(w)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:s|es|ed|d|ing|ly)?\\b", "i");
    var out = null;
    (paper && paper.sections ? paper.sections : []).forEach(function (s) {
      if (out) return;
      (s.texts || []).forEach(function (h) {
        if (out) return;
        paragraphsOf(h).forEach(function (p) {
          if (out || !p.en) return;
          var m = re.exec(p.en);
          if (m) out = { paraId: p.id, start: m.index };
        });
      });
    });
    return out;
  }

  /* 老卡片补例句 / 补译文：
   *   ① 没有例句（或例句里根本没有这个词）→ 有定位的段落优先，其次全卷扫描（2026 优先）
   *   ② 没有译文 → 例句库同句命中优先，其次用懒笔记段译按句对齐
   * 注意：listPapers() 每次都会 JSON.parse 全部卷（含 docx base64），所以只解析一次 */
  function srsBackfillEx(st) {
    st = st || srsLoad();
    var cards = st.cards || {};
    var keys = Object.keys(cards);
    if (!keys.length) return 0;
    var saved = listPapers(), byId = {}, all = [], order = ["2026-english-two"];
    saved.forEach(function (p) {
      var pid = (p.paper && p.paper.id) || "";
      if (pid) {
        byId[pid] = p.paper;
        if (order.indexOf(pid) < 0) order.push(pid);
      }
      (p.vocab || []).forEach(function (v) {
        if (v && v.headword) all.push({ v: v, pid: pid, paper: p.paper });
      });
    });
    var SENT = window.KY && window.KY.sent;

    var n = 0;
    keys.forEach(function (k) {
      var c = cards[k];
      if (!c || !c.w) return;
      var lm = lemma(c.w), hit = null, sent = String(c.ex || ""), changed = false;

      /* ① 例句缺失或对不上词 → 重新取句 */
      if (!sent || !(SENT ? SENT.hasWord(sent, c.w) : true)) {
        for (var i = 0; i < all.length; i++) {
          var it = all[i];
          if (!it.v.paraId || lemma(it.v.headword) !== lm) continue;
          if (!hit || (it.pid === "2026-english-two" && hit.pid !== "2026-english-two")) hit = it;
        }
        var fresh = hit ? sentenceInPaper(hit.paper, hit.v.paraId, hit.v.start || 0) : "";
        if (!fresh) {
          for (var j = 0; j < order.length && !fresh; j++) {
            var paper = byId[order[j]];
            if (!paper) continue;
            var pos = scanTerm(paper, c.w);
            if (pos) { fresh = sentenceInPaper(paper, pos.paraId, pos.start); hit = { pid: order[j], paper: paper, v: pos }; }
          }
        }
        if (fresh) {
          sent = fresh;
          c.ex = sent.slice(0, 320);
          if (hit && hit.v && hit.v.paraId) c.exSrc = paraLabel(hit.paper, hit.pid, hit.v.paraId);
          c.exAt = Date.now();
          changed = true;
        }
      }
      if (!sent) return;

      /* ② 没有译文 → 例句库同句 → 句译索引 → 卡片记的来源段 → 按句子找段 */
      if (!c.exZh) {
        var zh = "", whole = 0, zr = null;
        var sz = lookupSentZh(sent);
        if (sz) {
          /* 老数据里例句常被截断 / 少了句号：顺手换成索引里的完整句 */
          if (sz.en && cmpKey(sz.en).indexOf(cmpKey(sent)) === 0 && sz.en !== c.ex) {
            c.ex = sz.en.slice(0, 320);
            changed = true;
          }
          zh = sz.zh || "";
        }
        if (!zh && SENT) {
          var bk = SENT.lookup(c.w);
          if (bk) {
            var nk = SENT.normKey(sent);
            for (var q = 0; q < bk.list.length; q++) {
              if (SENT.normKey(bk.list[q].en) === nk) { zh = bk.list[q].zh || ""; break; }
            }
          }
        }
        if (!zh && c.exPid && byId[c.exPid] && c.exPara) {
          zr = zhOfSentIn(byId[c.exPid], c.exPid, c.exPara, sent);
          zh = zr.zh; whole = zr.whole ? 1 : 0;
        }
        if (!zh && c.exPid && byId[c.exPid]) {
          var pid0 = findParaBySentence(byId[c.exPid], sent);
          if (pid0) { zr = zhOfSentIn(byId[c.exPid], c.exPid, pid0, sent); zh = zr.zh; whole = zr.whole ? 1 : 0; }
        }
        if (!zh) {
          for (var m = 0; m < order.length && !zh; m++) {
            var pp = byId[order[m]];
            if (!pp) continue;
            var ppId = findParaBySentence(pp, sent);
            if (!ppId) continue;
            zr = zhOfSentIn(pp, order[m], ppId, sent);
            zh = zr.zh; whole = zr.whole ? 1 : 0;
          }
        }
        if (zh) { c.exZh = zh; c.exZhAll = whole; changed = true; }
      }
      if (changed) n++;
    });
    return n;
  }
  function srsKey(c) { return String(c.w || "").toLowerCase().trim(); }

  /* ---------------- 背诵中心：单词 / 词根 / 同义 / 生词本 ----------------
   * 顶栏只留一个「背诵」入口；这四个面板关闭时回到中心，不直接掉回复盘页。 */
  var memoReturn = false;

  function memoIsOpen() { var el = $("#memo"); return !!el && !el.hidden; }

  function openMemo() {
    $("#memo").hidden = false;
    document.body.classList.add("locked");
    renderMemo();
  }
  function closeMemo() {
    $("#memo").hidden = true;
    document.body.classList.remove("locked");
    memoReturn = false;
    renderHeader();
  }
  function memoGo(what) {
    memoReturn = true;
    $("#memo").hidden = true;          /* body 仍锁着，直接进下一个面板 */
    if (what === "word") { openSRS(); return; }
    if (what === "book") {
      openSRS("vocab");                /* 生词本入口：直接停在生词本词书的词表 */
      if (srsUI) { srsUI.view = "list"; renderSRS(); }
      return;
    }
    if (what === "root") {
      if (window.KY && KY.roots) KY.roots.open();
      else { memoReturn = false; openMemo(); toast("词根数据没打包进来，先跑一次 build.py"); }
      return;
    }
    if (what === "syn") { openSyn(); return; }
    if (what === "sens") {
      if (window.KY && KY.senses && KY.senses.data && (KY.senses.data.words || []).length) KY.senses.open();
      else { memoReturn = false; openMemo(); toast("义项数据没打包进来，先跑 tools/build_senses.py 再 build.py"); }
      return;
    }
  }

  function memoAct(a) {
    if (a === "close") { closeMemo(); return; }
    if (a.indexOf("go:") === 0) { memoGo(a.slice(3)); return; }
  }

  function renderMemo() {
    var rs = (window.KY && KY.roots && KY.roots.stats) ? KY.roots.stats() : null;
    var ss2 = (window.KY && KY.senses && KY.senses.stats) ? KY.senses.stats() : null;
    var pairs = (D.syn && D.syn.pairs) ? D.syn.pairs.length : 0;
    var vp = bookPlan("vocab", false), hp = bookPlan("hf", false), kp = bookPlan("ky", false);
    var cards = vp.total;
    var dueAll = vp.dueAll + hp.dueAll + kp.dueAll;
    var newAll = vp.newAll + hp.newAll + kp.newAll;
    var sum = $("#memo-sum");
    if (sum) {
      sum.textContent = "背单词待复习 " + dueAll + " · 词根今天 " + (rs ? rs.today : 0) +
        " 张 · 义项今天 " + (ss2 ? ss2.today : 0) + " 张";
    }
    var dueTxt = dueAll ? ("待复习 " + dueAll + " · 新词 " + newAll)
      : (newAll ? "今天没有到期的（待学 " + newAll + " 个）" : "三本都背完了");
    var h = '<div class="memo-wrap">' +
      '<div class="memo-grid">' +
        tile("word", "背单词", dueTxt,
             "生词本 " + cards + " · 高频 " + hp.total + " · 考研 " + kp.total, "打开", true) +
        tile("root", "词根", rs ? ("已学 " + rs.rootKnown + " / 60") : "数据未加载",
             rs ? ("例词 " + rs.wordKnown + " / " + rs.totalWords + " · 今天 " + rs.today + " 张") : "先构建一次",
             "学 / 背", !!(rs && rs.today)) +
        tile("syn", "同义替换", pairs ? (pairs + " 对") : "没有数据", "同义词学习 + 速记", "去练", false) +
        tile("book", "生词本", cards ? (cards + " 张") : "空的", "搜索 / 按词看卡片", "打开", false) +
        tile("sens", "义项", ss2 ? ("已掌握 " + ss2.known + " / " + ss2.totalSenses + " 义项") : "数据未加载",
             ss2 ? (ss2.totalWords + " 词 · 今天 " + ss2.today + " 张 · 练过 " + ss2.quizN + " 题") : "先构建一次",
             "学 / 练 / 背", !!(ss2 && ss2.today)) +
      "</div>" +
      '<div class="memo-tip">背单词里三本词书（生词本 / 高频 / 考研）进度各算各的；词根、义项另算，同一个词在几边都有也互不影响。</div>' +
      "</div>";
    $("#memo-body").innerHTML = h;
    renderHeader();
  }

  function tile(go, title, line1, line2, btn, hot) {
    return '<div class="memo-card' + (hot ? " hot" : "") + '">' +
      '<div class="mc-t">' + esc(title) + "</div>" +
      '<div class="mc-l1">' + esc(line1) + "</div>" +
      '<div class="mc-l2">' + esc(line2) + "</div>" +
      '<button class="mini' + (hot ? " primary" : "") + '" data-memo="go:' + go + '">' + esc(btn) + "</button>" +
      "</div>";
  }

  function openSRS(book) {
    var b = book || ls("srsBook", "vocab");
    if (!BOOKS.some(function (x) { return x.id === b; })) b = "vocab";
    if (b === "vocab") srsImport();     /* 只有生词本需要从各卷标注里补词 */
    srsUI = { q: [], i: 0, shown: false, undo: [], seen: {}, graded: 0, total: 0, view: "card", autoKey: "",
              book: b, lex: !!ls("lex", false) };
    startGroup();
    $("#srs").hidden = false;
    document.body.classList.add("locked");
    srBind();
    srResetBox();
    renderSRS();
  }
  function closeSRS() {
    if (srsUI && srsUI.book) ss("srsBook", srsUI.book);
    $("#srs").hidden = true;
    document.body.classList.remove("locked");
    srsUI = null;
    renderHeader(); renderSide();
    if (memoReturn) { memoReturn = false; openMemo(); }
  }

  function startGroup() {
    var p = bookPlan(curBook(), true);
    var cards = SRS.buildQueue(p, (p.cfg && p.cfg.mix) || 4);
    srsUI.q = cards.map(srsKey);
    srsUI.i = 0; srsUI.total = srsUI.q.length; srsUI.shown = false; srsUI.graded = 0;
    srsUI.seen = {}; srsUI.plan = p;
  }

  /* 改数量后：保留已走完的部分，重排剩余 */
  function rebuildRest() {
    var p = bookPlan(curBook(), true);
    var rest = SRS.buildQueue(p, (p.cfg && p.cfg.mix) || 4).map(srsKey).filter(function (k) { return !srsUI.seen[k]; });
    srsUI.q = srsUI.q.slice(0, srsUI.i).concat(rest);
    srsUI.total = srsUI.q.length;
  }

  function todayStat(now) {
    var st = pStore(), k = SRS.dayKey(now || Date.now());
    if (!st.day[k]) st.day[k] = { newDone: 0, revDone: 0, g1: 0, g2: 0, g3: 0, gk: 0 };
    return st.day[k];
  }

  function srsPreview(card, g) {
    var r = SRS.grade(card, g, Date.now());
    if (r.retired) return "不再出现";
    if (r.sameDay) return r.requeue ? "今天再来" : "今天最后一次";
    return SRS.ivlText(r.ivl);
  }

  /* 实际排期天数以 due 与上次复习日为准（避免字段与日期不一致时显示错） */
  function shownIvl(c) {
    if (!c.due || !c.last) return c.ivl || 0;
    return Math.max(1, Math.round((c.due - SRS.startOfDay(c.last)) / SRS.DAY));
  }

  function dueText(c) {
    if (!c.due) return "还没排期";
    if (SRS.endOfDay(Date.now()) >= c.due && c.due <= Date.now()) return "已到期，先复习它";
    var dt = new Date(c.due).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
    return "已排到：" + SRS.ivlText(shownIvl(c)) + "（" + dt + "）";
  }

  function stLabel(c, now) {
    if (c.st === SRS.KNOWN) return "已掌握";
    if (c.st === SRS.NEW) return "新词";
    if (c.today && c.today.d === SRS.dayKey(now) && c.today.n > 1) return "今天第 " + c.today.n + " 次";
    return "第 " + (c.reps || 1) + " 次复习";
  }

  /* ---------------- 朗读（真失败会说话，不再静音） ---------------- */
  var TTS_DEF = { auto: true, before: true, after: true, times: 2, rate: 0.9, voice: "" };
  function ttsCfg() { return (S && S.settings && S.settings.tts) || TTS_DEF; }
  function ttsReady() { return !!(window.KY && window.KY.tts && window.KY.tts.supported()); }
  function ttsTimes() {
    var n = +ttsCfg().times;
    return Math.max(1, Math.min(5, isFinite(n) ? Math.round(n) : 2));
  }

  var ttsWarned = 0;
  function srsSay(w, times, quiet) {
    if (!ttsReady()) { if (!quiet) toast("这个浏览器不支持发音（建议 Chrome / Edge）"); return; }
    var t = ttsCfg();
    window.KY.tts.say(w, {
      times: times == null ? 1 : times, gap: 300, rate: t.rate, voice: t.voice,
      onError: function (err) {
        /* 自动朗读失败只提醒一次，别每张卡都弹 */
        if (quiet) { if (ttsWarned) return; ttsWarned = 1; }
        if (err === "not-allowed") toast("浏览器拦了发音：点一下页面任意位置再来");
        else if (err === "timeout") toast("系统没出声：检查音量与输出设备（设置里可换音色）");
        else toast("发音失败（" + err + "）· 设置里点「试听」看诊断");
      }
    });
  }

  /* 自动朗读：展开前（看到单词）/ 展开后（看到释义与例句） */
  function srsAutoSay(c, phase) {
    var t = ttsCfg();
    if (!c || t.auto === false) return;
    if (phase === "before" && t.before === false) return;
    if (phase === "after" && t.after === false) return;
    srsSay(c.w, ttsTimes(), true);
  }

  /* 例句区：固定高度滚轮视口，一屏 3 条，4 键换组 */
  function srsExHTML(list, c) {
    if (!list || !list.length) {
      return '<div class="srs-ex-none">这条还没有真题例句（点右上「词条 ↗」去懒笔记看）</div>';
    }
    var SENT = window.KY.sent;
    var h = '<div class="srs-exs" id="srs-exs">';
    list.forEach(function (x, i) {
      h += '<div class="sx' + (x.mine ? " mine" : "") + '">' +
        '<div class="sx-h">' +
          '<span class="sx-tag' + (x.mine ? " mine" : "") + '">' +
            (x.mine ? "① " : (i + 1) + ". ") + esc(x.tag || "真题例句") +
          "</span>" +
          (x.src ? '<span class="sx-src">' + esc(x.src) + "</span>" : "") +
        "</div>" +
        '<p class="sx-en">' + SENT.mark(x.en, c.w) + "</p>" +
        (x.zh ? '<p class="sx-zh">' + (x.allZh ? '<span class="lb">段译</span>' : "") + esc(x.zh) + "</p>" : "") +
        "</div>";
    });
    h += "</div>";
    var pg = SENT.pages(list.length);
    if (pg > 1) {
      h += '<div class="srs-pager" data-srs="exnext">' +
        '<span class="srs-kbd">4 / 点这里 换下一组</span>' +
        '<b id="srs-pg">第 1 / ' + pg + " 组</b></div>";
    }
    return h;
  }

  function srsNextEx() {
    var box = $("#srs-exs");
    if (!box || !box.children.length) return;
    var SENT = window.KY.sent, pg = SENT.pages(box.children.length);
    if (pg <= 1) return;
    srsUI.exPage = ((srsUI.exPage || 0) + 1) % pg;
    var idx = Math.min(box.children.length - 1, srsUI.exPage * SENT.PAGE);
    var el = box.children[idx];
    var top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    try { box.scrollTo({ top: Math.max(0, top - 2), behavior: "smooth" }); }
    catch (e) { box.scrollTop = Math.max(0, top - 2); }
    var lab = $("#srs-pg");
    if (lab) lab.textContent = "第 " + (srsUI.exPage + 1) + " / " + pg + " 组";
  }

  function srsFlip() {
    if (!srsUI || srsUI.shown) return;
    var st = pStore(), c = st.cards[srsUI.q[srsUI.i]] || pCard(srsUI.q[srsUI.i]);
    srsUI.shown = true;
    srsUI.exPage = 0;
    renderSRS();
    if (c) srsAutoSay(c, "after");
  }

  /* 回车一条龙：没翻面就翻面，翻开了就当「认识」进下一张（和词根那边一致） */
  function srsEnter() {
    if (!srsUI) return;
    if (srsUI.view === "list") { srsUI.view = "card"; renderSRS(); return; }
    if (srsUI.i >= srsUI.q.length) return;
    if (!srsUI.shown) { srsFlip(); return; }
    srsRate(3);
  }

  /* ---------- 词族：同根 / 派生 / 同义 / 形近 ----------
   * 数据来自 build.py 内联的 __KY__.lex（w 词表 / b 释义 / r 关系 / f 考频）。
   * 释义默认隐藏，按 j 一次全开——避免每张卡被 20 条中文撑爆。 */
  var LEXIDX = null;
  function lexIdx() {
    var L = window.__KY__ && window.__KY__.lex;
    if (!L) return null;
    if (!LEXIDX) {
      LEXIDX = {};
      for (var i = 0; i < L.w.length; i++) LEXIDX[L.w[i]] = i;
    }
    return L;
  }
  function briefOf(w) {
    var L = lexIdx();
    if (!L) return "";
    var i = LEXIDX[String(w || "").toLowerCase()];
    return i == null ? "" : (L.b[i] || "");
  }
  function lexLook(w) {
    var L = lexIdx();
    if (!L) return null;
    var k = String(w || "").toLowerCase().trim();
    if (!(k in LEXIDX)) return null;
    var r = L.r[k] || [[], [], [], []];
    return {
      brief: L.b[LEXIDX[k]] || "",
      freq: (L.f && L.f[k]) || 0,
      fam: r[0] || [], der: r[1] || [], syn: r[2] || [], ali: r[3] || []
    };
  }
  function lexHTML(w) {
    var x = lexLook(w);
    if (!x) return "";
    var on = !!(srsUI && srsUI.lex);
    var rows = [["同根", x.fam, "", "同一词根，一次记一串"],
                ["派生", x.der, "g", "同词根的派生词"],
                ["同义", x.syn, "s", "WordNet 同义"],
                ["形近", x.ali, "r", "拼写相近，容易混"]];
    var h = "";
    rows.forEach(function (r) {
      if (!r[1].length) return;
      h += '<div class="lx-row" title="' + esc(r[3]) + '"><span class="lx-k">' + r[0] + "</span>" +
        r[1].map(function (m) {
          var b = briefOf(m);
          return '<span class="lx-t ' + r[2] + '">' + esc(m) +
            (b ? '<i>' + esc(b) + "</i>" : "") + "</span>";
        }).join("") + "</div>";
    });
    if (!h) return "";
    return '<div class="lx' + (on ? " on" : "") + '">' + h +
      '<div class="lx-tip">按 <b>' + esc(kLabel("srs.lex") || "j") + "</b> " +
      (on ? "收起" : "显示") + "词义</div></div>";
  }
  function srsToggleLex() {
    if (!srsUI) return;
    srsUI.lex = !srsUI.lex;
    ss("lex", srsUI.lex);
    renderSRS();
  }

  /* ================= 单词笔记（背单词 / 搜索 / 词卡共用） =================
   * 存 ky2:wnotes = { word: {t, at} }，同步进 study.json 的 notes 字段。
   * 不挂在 SRS 卡片上：有些词只是搜一下、没进生词本，笔记也得留住。 */
  function notesAll() {
    var n = ls("wnotes", {});
    return (n && typeof n === "object") ? n : {};
  }
  function noteKey(w) { return String(w == null ? "" : w).toLowerCase().trim(); }
  function noteGet(w) {
    var n = notesAll(), k = noteKey(w);
    return (n[k] && n[k].t) || "";
  }
  function noteSet(w, t) {
    var k = noteKey(w);
    if (!k) return;
    var n = notesAll();
    var v = String(t || "");
    if (!v.trim()) delete n[k];
    else n[k] = { t: v, at: Date.now() };
    ss("wnotes", n);
    if (window.KY.store) window.KY.store.syncNotes(n);
  }
  function noteHTML(w) {
    var t = noteGet(w);
    return '<div class="note-box">' +
      '<div class="nt"><span>笔记</span><span class="st">已存</span></div>' +
      '<textarea data-note="' + esc(noteKey(w)) + '" placeholder="补充近义词、易混词、自己造的句子…（自动保存）">' +
      esc(t) + "</textarea>" +
      '<div class="hint">存在本机，并随「数据」文件一起备份</div></div>';
  }

  /* ================= 全源搜索（背单词右上角） =================
   * 逻辑在 search.js（KY.find）；这里只管界面与动作。
   * 只挂在 #srs 里，所以做题 / 订正 / 复盘时不会出现。 */
  var SR = null;
  function srState() {
    if (!SR) {
      SR = { q: "", open: false, src: ls("srSrc", { lex: 1, srs: 1, syn: 1, ex: 1, lazy: 0 }) };
      SR.src = Object.assign({ lex: 1, srs: 1, syn: 1, ex: 1, lazy: 0 }, SR.src || {});
    }
    return SR;
  }
  function srCards() {
    var st = srsLoad(), out = [];
    Object.keys(st.cards || {}).forEach(function (k) {
      var c = st.cards[k];
      out.push({ w: c.w, g: c.g, freq: c.freq, note: noteGet(c.w) });
    });
    return out;
  }
  function srFocus() {
    var st = srState(), el = $("#srs-q");
    if (!el) return;
    st.open = true;
    el.focus();
    if (st.q) srRender();
    else { $("#srs-sr").hidden = false; srRender(); }
  }
  function srClose() {
    var st = srState();
    st.open = false;
    var box = $("#srs-sr");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }
  /* 清空搜索框 + 结果面板（从别处跳进来时用） */
  function srResetBox() {
    var el = $("#srs-q");
    if (el) el.value = "";
    var st = srState();
    st.q = ""; st.open = false;
    var box = $("#srs-sr");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }
  function srSetQ(q) {
    var st = srState();
    st.q = q; st.open = true;
    srRender();
  }
  function srToggleSrc(id) {
    var st = srState();
    st.src[id] = st.src[id] ? 0 : 1;
    ss("srSrc", st.src);
    srRender();
    /* 焦点留在搜索框里：切完来源直接接着打字，不用再点一次输入框 */
    var el = $("#srs-q");
    if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
  }

  var SR_DEF = [
    ["lex", "考研词库"], ["srs", "生词本"], ["syn", "同义替换"], ["ex", "真题例句"], ["lazy", "真题原文"]
  ];

  function srRender() {
    var box = $("#srs-sr");
    if (!box) return;
    var st = srState();
    if (!st.open) { box.hidden = true; return; }
    var q = String(st.q || "").trim();
    var chips = '<div class="sr-chips">' + SR_DEF.map(function (d) {
      return '<button class="' + (st.src[d[0]] ? "on" : "") + '" data-srs="sr-src:' + d[0] + '">' + d[1] + "</button>";
    }).join("") + '<span class="sr-n" id="sr-n"></span></div>';

    if (!q) {
      box.innerHTML = chips + '<div class="sr-empty">输入英文单词 / 中文 / 短语，五个来源一起搜</div>';
      box.hidden = false;
      return;
    }
    var F = window.KY.find;
    if (!F) { box.innerHTML = chips + '<div class="sr-empty">检索模块没加载（构建缺 search.js）</div>'; box.hidden = false; return; }
    var r = F.query(q, { src: st.src, srs: srCards() });
    var h = chips, any = false;

    if (r.words.length) {
      any = true;
      h += '<div class="sr-sec">词库 / 生词本 · ' + r.counts.words + " 个</div>";
      r.words.forEach(function (x) {
        var inBook = !!srsLoad().cards[x.w.toLowerCase()];
        h += '<div class="sr-row" data-srs="sr-open:' + esc(x.w) + '">' +
          '<span class="sr-w">' + esc(x.w) + "</span>" +
          '<span class="sr-z">' + esc(x.zh || "—") + "</span>" +
          '<span class="sr-tags">' +
            (x.freq ? '<span class="sr-tag">考频 ' + x.freq + "</span>" : "") +
            (x.why ? '<span class="sr-tag">' + esc(x.why) + "</span>" : "") +
            (inBook ? '<span class="sr-tag book">生词本</span>'
                    : '<button class="mini" title="加入生词本" data-srs="sr-add:' + esc(x.w) + '" style="font-size:11px;padding:1px 7px">＋</button>') +
          "</span></div>";
      });
    }
    if (r.pairs.length) {
      any = true;
      h += '<div class="sr-sec">同义替换 · ' + r.counts.pairs + " 对</div>";
      r.pairs.forEach(function (p) {
        var tag = p.src === "t-bage" ? (p.paper || "八哥") : (p.y ? p.y : "词典");
        h += '<div class="sr-pair" data-srs="sr-open:' + esc(p.a) + '">' +
          "<b>" + esc(p.a) + "</b><span class=\"ar\">↔</span><b>" + esc(p.b) + "</b>" +
          '<span class="sr-tag" style="margin-left:8px">' + esc(tag) + "</span>" +
          "<small>" + esc(p.a_zh || "") + " / " + esc(p.b_zh || "") + "</small></div>";
      });
    }
    if (r.sents.length) {
      any = true;
      h += '<div class="sr-sec">真题例句 · ' + r.counts.sents + " 句</div>";
      r.sents.forEach(function (x) {
        h += '<div class="sr-sent"><span class="lb">' + esc(x.src) + "</span>" +
          hlt(x.en, x.word) + (x.zh ? '<div style="color:#8b8478;font-size:12px">' + esc(x.zh) + "</div>" : "") + "</div>";
      });
    }
    if (r.paras.length) {
      any = true;
      h += '<div class="sr-sec">真题原文 · ' + r.counts.paras + " 段</div>";
      r.paras.forEach(function (x) {
        h += '<div class="sr-sent"><span class="lb">' + esc(x.pid.slice(0, 4)) + " · " + esc(x.title) + "</span>" +
          hlt(x.en, q) + (x.zh ? '<div style="color:#8b8478;font-size:12px">' + esc(x.zh) + "</div>" : "") + "</div>";
      });
    }
    if (!any) h += '<div class="sr-empty">没有命中。试试只留词干（如 contribute），或切换来源</div>';
    box.innerHTML = h;
    box.hidden = false;
    var n = $("#sr-n");
    if (n) n.textContent = "共 " + ((r.counts.words || 0) + (r.counts.pairs || 0) +
      (r.counts.sents || 0) + (r.counts.paras || 0)) + " 条";
  }

  function addWordToSRS(w) {
    var k = String(w || "").toLowerCase().trim();
    if (!k) return;
    var st = srsLoad();
    if (st.cards[k]) { toast("「" + w + "」已在生词本"); return; }
    var F = window.KY.find;
    SRS.ensure(st, {
      w: k, g: (F && F.brief(k)) || noteGet(k) || "", url: wordURL(k), src: "搜索"
    });
    srsSave();
    toast("已加入生词本：" + k);
    srRender();
    /* 词卡里点的「加入生词本」：就地换成「去背它」，别让按钮停在那儿 */
    var sheet = $("#modal .sheet .wd-h b");
    if (sheet && sheet.textContent.toLowerCase() === k) openWord(k, { fromSearch: true });
  }

  /* 单词档案：一个词能查到的全在这里（全源搜索的详情页） */
  function openWord(w, opts) {
    opts = opts || {};
    /* 不是从搜索框点进来的（点词 / 生词库 / 加入生词后再看），就把搜索框清空——
       否则边框里还留着上一次的查询词，看着像这些结果是它搜出来的 */
    if (!opts.fromSearch) srResetBox();
    var k = String(w || "").trim();
    var F = window.KY.find;
    if (!F) return;
    var d = F.word(k);
    var inBook = !!srsLoad().cards[d.key];
    var h = '<div class="wd-h"><b>' + esc(k) + "</b>" +
      (d.freq ? '<span class="wd-f">英语二阅读考频 ' + d.freq + "</span>" : "") +
      (inBook ? '<span class="tag">已在生词本</span>' : "") + "</div>" +
      '<div class="wd-g">' + esc(d.brief || "（考研词库里没有这个词，可能是短语或超纲词）") + "</div>";

    function chipRow(title, arr) {
      if (!arr || !arr.length) return "";
      return '<div class="wd-sec"><div class="t">' + title + "</div><div class=\"wd-tags\">" +
        arr.map(function (x) {
          var b = F.brief(x);
          return '<button class="wd-tag" data-srs="sr-open:' + esc(x) + '">' + esc(x) +
            (b ? "<i>" + esc(b) + "</i>" : "") + "</button>";
        }).join("") + "</div></div>";
    }
    h += chipRow("同根", d.fam) + chipRow("派生", d.der) + chipRow("同义（词典）", d.syn) + chipRow("形近", d.ali);

    if (d.pairs.length) {
      h += '<div class="wd-sec"><div class="t">真题 / 讲义里的同义替换</div>';
      d.pairs.slice(0, 8).forEach(function (p) {
        var other = p.a.toLowerCase() === d.key ? p.b : p.a;
        var tag = p.src === "t-bage" ? (p.paper || "八哥") : (p.y ? p.y + " 真题" : "词典");
        h += '<div class="wd-ex"><b>' + esc(p.a) + "</b> ↔ <b>" + esc(p.b) + "</b>" +
          '<span class="src"> · ' + esc(tag) + "</span>" +
          (p.gap_src ? '<div class="zh">' + esc(synClip(p.gap_src)) + "</div>" : "") +
          (p.psg_zh ? '<div class="zh">' + esc(synClip(p.psg_zh)) + "</div>" : "") + "</div>";
      });
      h += "</div>";
    }
    if (d.sents.length) {
      h += '<div class="wd-sec"><div class="t">真题例句</div>';
      d.sents.forEach(function (x) {
        h += '<div class="wd-ex">' + hlt(x.en, d.key) +
          '<div class="zh">' + esc(x.zh || "") + ' <span class="src">' + esc(x.src) + "</span></div></div>";
      });
      h += "</div>";
    }
    h += noteHTML(d.key);
    h += '<div class="wd-f">' +
      (inBook ? '<button class="mini" data-srs="sr-goto:' + esc(d.key) + '">去背它</button>'
              : '<button class="mini primary" data-srs="sr-add:' + esc(d.key) + '">加入生词本</button>') +
      '<a class="lnk grow" target="_blank" rel="noreferrer" href="' + wordURL(k) + '">有道词条 ↗</a>' +
      '<button class="mini" data-close="1">关闭</button></div>';
    modal(h, { wide: true });
  }

  function srGoto(w) {
    var k = String(w || "").toLowerCase();
    /* 三本词书里找到哪本就去哪本，都没有就先加进生词本 */
    var hit = "";
    ["vocab", "hf", "ky"].forEach(function (b) {
      if (!hit && bookStore(b).cards[k]) hit = b;
    });
    if (!hit) { addWordToSRS(k); hit = "vocab"; }
    closeModal(); srClose();
    if (!srsUI) return;
    srsUI.book = hit;
    ss("srsBook", hit);
    srsUI.view = "card";
    srsUI.q = [k];
    srsUI.i = 0; srsUI.total = 1; srsUI.graded = 0; srsUI.shown = false;
    renderSRS();
  }

  /* 搜索框事件（输入防抖；回车打开第一条） */
  var srTimer = null;
  function srBind() {
    var el = $("#srs-q");
    if (!el || el.__bound) return;
    el.__bound = 1;
    el.addEventListener("input", function () {
      clearTimeout(srTimer);
      var v = el.value;
      srTimer = setTimeout(function () { srSetQ(v); }, 130);
    });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); el.value = ""; srSetQ(""); srClose(); el.blur(); return; }
      if (e.key === "Enter") {
        e.preventDefault();
        var st = srState(), q = String(st.q || "").trim();
        if (!q) return;
        var F = window.KY.find;
        var r = F ? F.query(q, { src: st.src, srs: srCards(), limit: { words: 1 } }) : null;
        if (r && r.words.length) openWord(r.words[0].w, { fromSearch: true });
      }
    });
    el.addEventListener("focus", function () { if (el.value.trim()) srSetQ(el.value); });
  }
  document.addEventListener("keydown", function (e) {
    if (!srsIsOpen()) return;
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
      e.preventDefault(); srBind(); srFocus(); return;
    }
    if (e.key === "Escape" && SR && SR.open) { e.preventDefault(); srClose(); return; }
  });
  document.addEventListener("click", function (e) {
    if (!SR || !SR.open) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#srs-sr") || t.closest(".srs-srch") || t.closest(".sheet")) return;
    /* 点来源按钮 / 加词按钮后，srRender() 已经把按钮从文档里换掉了，
     * 此时 closest 认不出祖先（元素已脱离 #srs-sr），只能靠 dataset 兜底，
     * 否则每点一下数据源搜索框就自己收起。 */
    var ds = (t.dataset && t.dataset.srs) || "";
    if (ds.indexOf("sr-") === 0) return;
    if (t.id === "srs-q") return;
    srClose();
  });

  /* ================= 阅读同义替换（学习 + 速记） =================
   * 数据：__KY__.syn.pairs[] = {a,b,kind,a_zh,b_zh,src,y,no,gap_src,gap_opt,psg_zh,opt_zh,note}
   * 「分色」= 把 a↔b 的替换链用并查集合并成簇，同簇同色相。 */
  var SYNP = null, SYNUI = null, SYN_IDX = null;

  function synPairs() {
    if (SYNP) return SYNP;
    var d = (window.__KY__ && window.__KY__.syn) || { pairs: [] };
    var arr = (d.pairs || []).filter(function (x) { return x.a && x.b; });
    /* 手动加的同义组：并进同一份索引，但 src=t-mine 只归「我的同义组」板块 */
    myPairs().forEach(function (m) {
      if (!m || !m.a || !m.b) return;
      var kind = myIsWord(m.a) && myIsWord(m.b) ? "word" : "phrase";
      arr.push({
        a: m.a, b: m.b, kind: kind,
        a_zh: m.a_zh || "", b_zh: m.b_zh || "", src: "t-mine", y: +m.y || 0, no: +m.no || 0,
        note: m.from || "手动框选", gid: m.gid || "",
        k: kind === "word" ? 1 : 0, mine: 1, at: m.at || 0
      });
    });
    var par = {}, idx = {};
    function find(x) {
      while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; }
      return x;
    }
    arr.forEach(function (p) {
      idx[p.a + "|" + p.b] = p;
      idx[p.b + "|" + p.a] = p;
      if (p.kind !== "word" || p.mine) return;      /* 自建对不参与并查集配色 */
      if (!(p.a in par)) par[p.a] = p.a;
      if (!(p.b in par)) par[p.b] = p.b;
      var ra = find(p.a), rb = find(p.b);
      if (ra !== rb) par[ra] = rb;
    });
    var root = {};
    Object.keys(par).forEach(function (w) { root[w] = find(w); });
    var size = {};
    Object.keys(root).forEach(function (w) { size[root[w]] = (size[root[w]] || 0) + 1; });
    arr.__idx = idx; arr.__root = root; arr.__size = size;
    SYNP = arr;
    return arr;
  }
  function synRoot(w) { synPairs(); return SYNP.__root[w] || ""; }
  function synSize(w) { synPairs(); return SYNP.__size[synRoot(w)] || 1; }
  function synHue(w) {
    var r = synRoot(w) || w, h = 0;
    for (var i = 0; i < r.length; i++) h = (h * 31 + r.charCodeAt(i)) % 360;
    return h;
  }
  function synIsSame(a, b) { synPairs(); return !!SYNP.__idx[a + "|" + b]; }
  function hlt(text, w) {
    var s = esc(text || "");
    if (!w) return s;
    try {
      return s.replace(new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\w*", "gi"),
        function (m) { return "<em>" + m + "</em>"; });
    } catch (e) { return s; }
  }
  function lev(a, b) {
    a = String(a); b = String(b);
    if (Math.abs(a.length - b.length) > 3) return 9;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  /* ---------- 三个板块：近 11 年 / 旧真题 / 非真题 ---------- */
  var SYN_BOARDS = [
    { id: "mine", name: "我的同义组", sub: "复盘时在正文 / 题干 / 选项里框选 → 点浮条「同义」，一组可以有多个词（a = b = c），英文和释义都能改" },
    { id: "bage", name: "八哥替换词", sub: "八哥老师《阅读同义替换》讲义 · 14 个专题 156 条 · 英语二在前、英语一在后" },
    { id: "recent", name: "近5年同义替换", sub: "2022–2026 英语二真题：题干、选项对原文的改写点" },
    { id: "old", name: "旧真题同义替换", sub: "2010–2021 英语二真题：同一套抽取口径" },
    { id: "dic", name: "非真题同义替换", sub: "WordNet 词典同义：真题没覆盖到的通用近义" }
  ];
  var SYN_BOX_MS = [0, 3 * 3600e3, 2 * 864e5, 5 * 864e5, 10 * 864e5, 21 * 864e5];

  function synBoardId(p) {
    if (p.src === "t-mine") return "mine";
    if (p.src === "t-bage") return "bage";
    if (p.src === "d-dic") return "dic";
    if (p.src === "t-old") return "old";
    return (p.y || 0) >= 2022 ? "recent" : "old";     /* 2021 及以前算旧真题 */
  }
  function synBoardMeta(id) {
    for (var i = 0; i < SYN_BOARDS.length; i++) if (SYN_BOARDS[i].id === id) return SYN_BOARDS[i];
    return SYN_BOARDS[0];
  }
  function synOfBoard(id) {
    if (!SYN_IDX) {
      SYN_IDX = { mine: [], bage: [], recent: [], old: [], dic: [] };
      synPairs().forEach(function (p) {
        (SYN_IDX[synBoardId(p)] || SYN_IDX.recent).push(p);
      });
      var byYear = function (x, y) { return (y.y || 0) - (x.y || 0) || (x.a < y.a ? -1 : 1); };
      SYN_IDX.recent.sort(byYear);
      SYN_IDX.old.sort(byYear);
      SYN_IDX.mine.sort(function (x, y) { return (y.at || 0) - (x.at || 0); });
      /* 八哥板块：英语二整体在前，英语一整体后移，板块内再按年份倒序 */
      SYN_IDX.bage.sort(function (x, y) {
        var px = x.paper === "英语二" ? 0 : 1, py = y.paper === "英语二" ? 0 : 1;
        return px - py || byYear(x, y);
      });
      SYN_IDX.dic.sort(function (x, y) { return x.a < y.a ? -1 : 1; });
    }
    return SYN_IDX[id] || [];
  }
  /* 速记池 = 词级 + 脱语境成立 */
  function synPool(id) {
    return synOfBoard(id).filter(function (p) { return p.kind === "word" && p.k; });
  }
  function synKey(p) { return p.a + "|" + p.b; }
  function synClip(t) { t = String(t || ""); return t.length >= 158 ? t.slice(0, 156) + "…" : t; }

  function synProg() {
    if (SYNUI.prog) return SYNUI.prog;
    var g = ls("synprog", null);
    if (!g) {                      /* 从旧的「对/错」计数迁过来，箱位从 1 起步 */
      g = {};
      var old = ls("syndrill", {}) || {};
      Object.keys(old).forEach(function (k) {
        var s = old[k] || {};
        g[k] = { b: 1, r: s.r || 0, w: s.w || 0, due: 0, last: 0 };
      });
    }
    SYNUI.prog = g;
    return g;
  }
  function synSaveProg() { ss("synprog", synProg()); }

  function synCfg() {
    if (SYNUI.cfg) return SYNUI.cfg;
    var c = ls("syncfg", {}) || {};
    SYN_BOARDS.forEach(function (b) {
      var v = c[b.id] || {};
      c[b.id] = { nw: v.nw == null ? 10 : v.nw, rv: v.rv == null ? 20 : v.rv };
    });
    SYNUI.cfg = c;
    return c;
  }
  function synSaveCfg() { ss("syncfg", synCfg()); }

  function synBoardStat(id) {
    var pool = synPool(id), g = synProg(), now = Date.now();
    var s = { total: pool.length, all: synOfBoard(id).length, nw: 0, due: 0, done: 0, mastered: 0 };
    pool.forEach(function (p) {
      var r = g[synKey(p)];
      if (!r) { s.nw++; return; }
      s.done++;
      if ((r.due || 0) <= now) s.due++;
      if ((r.b || 0) >= 4) s.mastered++;
    });
    return s;
  }
  function synMetrics() {
    var g = synProg(), r = 0, t = 0;
    Object.keys(g).forEach(function (k) { r += g[k].r || 0; t += (g[k].r || 0) + (g[k].w || 0); });
    return { right: r, tot: t };
  }

  function openSyn(board) {
    synPairs();
    SYN_IDX = null;
    var b0 = board || "recent";
    SYNUI = { tab: "learn", board: b0, drillBoard: b0, open: {}, limit: 60,
              drill: null, prog: null, cfg: null };
    $("#syn").hidden = false;
    document.body.classList.add("locked");
    $("#syn-body").onclick = function (e) {
      if (!SYNUI || SYNUI.tab !== "drill") return;
      if (e.target.closest("[data-syn]")) return;
      synBlank();
    };
    renderSyn();
  }
  function closeSyn() {
    $("#syn").hidden = true;
    document.body.classList.remove("locked");
    SYNUI = null;
    if (memoReturn) { memoReturn = false; openMemo(); }
  }
  function synAct(act) {
    if (!SYNUI) return;
    if (act === "close") { closeSyn(); return; }
    if (act.indexOf("tab:") === 0) {
      SYNUI.tab = act.slice(4);
      if (SYNUI.tab === "drill") { SYNUI.drill = null; SYNUI.drillBoard = SYNUI.board; }
      renderSyn(); return;
    }
    if (act.indexOf("b:") === 0) { SYNUI.board = act.slice(2); SYNUI.limit = 60; renderSyn(); return; }
    if (act.indexOf("db:") === 0) { SYNUI.drillBoard = act.slice(3); SYNUI.drill = null; renderSyn(); return; }
    if (act.indexOf("cfg:") === 0) {
      /* 格式：nw-5 / nw+5 / rv-10 / rv+10 —— 前 2 位是键，第 3 位是符号，必须从第 2 位开始截，
         否则 "nw-5" 会被截成 "5"，减号和加号都变成加（历史 bug）。 */
      var c = act.slice(4), key = c.slice(0, 2), delta = +c.slice(2);
      if (!isFinite(delta) || !delta) return;
      var cur = synCfg()[SYNUI.drillBoard];
      if (key === "nw") cur.nw = Math.max(0, Math.min(100, cur.nw + delta));
      else cur.rv = Math.max(0, Math.min(300, cur.rv + delta));
      synSaveCfg(); renderSyn(); return;
    }
    if (act.indexOf("open:") === 0) { var i = act.slice(5); SYNUI.open[i] = !SYNUI.open[i]; renderSyn(true); return; }
    if (act === "more") { SYNUI.limit += 60; renderSyn(true); return; }
    if (act === "newgroup") { openSynEditor({}); return; }
    if (act.indexOf("gedit:") === 0) {
      var ge = myGroupById(act.slice(6));
      if (ge) openSynEditor({ id: ge.id, terms: ge.terms, from: ge.from, no: ge.no });
      return;
    }
    if (act.indexOf("gdel:") === 0) {
      myDelGroup(act.slice(5));
      if (S && S.paper) { renderPaper(); renderSide(); }
      toast("已移除这一组");
      renderSyn(true); return;
    }
    if (act.indexOf("save:") === 0) {
      var sv = act.slice(5).split("|");
      var sa = decodeURIComponent(sv[0] || ""), sb = decodeURIComponent(sv[1] || "");
      if (myAddPair(sa, sb, { from: "同义板块 · 手动收藏" })) toast("已收进我的同义组：" + sa + " = " + sb);
      renderSyn(true); return;
    }
    if (act === "drill:start") { synDrillStart(); return; }
    if (act === "drill:quit") { SYNUI.drill = null; renderSyn(); return; }
    if (act === "drill:undo") { synUndo(); return; }
    if (act.indexOf("pick:") === 0) { synPick(+act.slice(5)); return; }
    if (act.indexOf("rate:") === 0) { synCommit(+act.slice(5)); return; }
    if (act === "next") { synNext(); return; }
  }

  function renderSyn(keepScroll) {
    if (!SYNUI) return;
    var _body = $("#syn-body"), _st = _body ? _body.scrollTop : 0;
    var tabs = document.querySelectorAll(".syn-tabs button");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle("on", tabs[i].dataset.syn === "tab:" + SYNUI.tab);
    }
    var S = SYNUI.tab === "drill" ? synBoardStat(SYNUI.drillBoard) : synBoardStat(SYNUI.board);
    var m = synMetrics();
    $("#syn-stat").textContent = SYNUI.tab === "learn"
      ? (synOfBoard(SYNUI.board).length + " 对 · 可速记 " + S.total + " 题")
      : ("已学 " + S.done + " / " + S.total + " · 累计 " + (m.tot ? Math.round(m.right / m.tot * 100) : 0) + "%");
    _body.innerHTML = SYNUI.tab === "learn" ? synLearnHTML() : synDrillHTML();
    _body.scrollTop = keepScroll ? _st : 0;
  }

  /* ---------- 学习视图：按板块列全部对 ---------- */
  function synLearnHTML() {
    var id = SYNUI.board, list = synOfBoard(id), meta = synBoardMeta(id);
    var st = srsLoad(), g = synProg();
    var h = '<div class="syn-boards">' + SYN_BOARDS.map(function (b) {
      return '<button data-syn="b:' + b.id + '"' + (b.id === id ? ' class="on"' : "") + ">" +
        "<b>" + b.name + "</b><i>" + synOfBoard(b.id).length + " 对</i></button>";
    }).join("") + "</div>";
    h += '<div class="syn-desc">' + esc(meta.sub) + "</div>";

    /* 「我的同义组」：只有自己框选 / 手打进来的，一条就是一组（a = b = c） */
    if (id === "mine") {
      h += '<div class="mine-add">' +
        '<button class="mini primary" data-syn="newgroup">＋ 新建一组</button>' +
        '<span class="mine-tip">在复盘正文 / 题干 / 选项里框选 → 点浮条「同义」，' +
        '面板里再框一处点「用这段」就能加成 a = b = c；英文和中文都能改。</span></div>';
      var gs = myGroups();
      if (!gs.length) {
        return h + '<div class="empty" style="padding:48px;text-align:center;color:#a8a196">' +
          "还没有同义组。切到「复盘」，框选原文里的一个词，点浮条上的「同义」就能开始加。</div>";
      }
      h += '<div class="syn-grid">' + gs.map(function (gr) {
        var first = gr.terms[0], second = gr.terms[1] || { w: "" };
        var rec = g[synKey({ a: first.w, b: second.w })];
        var chain = gr.terms.map(function (t) {
          return '<b title="' + esc(t.zh || briefOf(t.w) || "") + '">' + esc(t.w) + "</b>";
        }).join('<span class="eq">=</span>');
        var zhs = gr.terms.map(function (t, i) {
          return '<span title="' + esc(t.w) + '">' + esc(t.zh || briefOf(t.w) || "—") + "</span>";
        }).join('<span class="eq">·</span>');
        return '<div class="syn-card" style="border-left-color:hsl(' + synHue(first.w) + ' 42% 62%)">' +
          '<div class="syn-pair syn-chain-card">' + chain +
          '<span class="syn-badge t" style="margin-left:auto">' + gr.terms.length + " 词</span></div>" +
          '<div class="syn-zh">' + zhs + "</div>" +
          '<div class="syn-meta">' +
          (gr.no ? "<span>第 " + gr.no + " 题</span>" : "") +
          (gr.from ? '<span class="syn-badge">' + esc(gr.from) + "</span>" : "") +
          (rec ? '<span class="syn-badge">' + (rec.b >= 4 ? "已掌握" : "学过 " + rec.b + "/4") + "</span>" : "") +
          '<button class="syn-msave" data-syn="gedit:' + esc(gr.id) + '" title="改词 / 改释义 / 加减词">编辑</button>' +
          '<button class="syn-mdel" data-syn="gdel:' + esc(gr.id) + '" title="移除这一组">✕ 移除</button>' +
          "</div></div>";
      }).join("") + "</div>";
      return h;
    }

    if (!list.length) {
      return h + '<div class="empty" style="padding:48px;text-align:center;color:#a8a196">这个板块还没有条目</div>';
    }

    var shown = list.slice(0, SYNUI.limit);
    h += '<div class="syn-grid">';
    shown.forEach(function (p) {
      var hue = synHue(p.a);
      var aZh = p.a_zh || briefOf(p.a), bZh = p.b_zh || briefOf(p.b);
      var open = SYNUI.open[p.a + "|" + p.b];
      var la = p.a.toLowerCase(), lb = p.b.toLowerCase();
      var inBook = (st.cards[p.a] ? p.a : st.cards[la] ? la : st.cards[p.b] ? p.b : st.cards[lb] ? lb : "");
      var rec = g[synKey(p)];
      h += '<div class="syn-card" data-syn="open:' + esc(p.a + "|" + p.b) + '"' +
        ' style="border-left-color:hsl(' + hue + ' 42% 62%)">' +
        '<div class="syn-pair"><b title="原文用词">' + esc(p.a) + "</b>" +
        '<span class="arrow">↔</span><b title="选项用词">' + esc(p.b) + "</b>" +
        '<span class="syn-badge ' + (p.kind === "word" ? "t" : "s") + '" style="margin-left:auto">' +
        (p.kind === "word" ? "词" : "短语") + "</span></div>" +
        '<div class="syn-zh">' + esc(aZh) + (aZh && bZh ? " · " : "") + esc(bZh) + "</div>" +
        '<div class="syn-meta">' +
        (p.src === "t-bage" ? '<span class="syn-badge ' + (p.paper === "英语二" ? "t" : "s") + '">' + esc(p.paper) + "</span>" : "") +
        (p.y ? "<span class=\"syn-badge\">" + p.y + "</span>" : (p.src === "d-dic" ? '<span class="syn-badge">词典</span>' : "")) +
        (p.no ? "<span>第 " + p.no + " 题</span>" : "") +
        (p.k ? '<span class="syn-badge t" title="脱离语境也成立，可进速记">可速记</span>' : "") +
        (rec ? '<span class="syn-badge">' + (rec.b >= 4 ? "已掌握" : "学过 " + rec.b + "/4") + "</span>" : "") +
        (inBook ? '<span class="syn-badge t">生词本 ' + esc(inBook) + "</span>" : "") +
        (myHas(p.a, p.b)
          ? '<span class="syn-badge mine" title="已在「我的同义组」">已收藏</span>'
          : '<button class="syn-msave" data-syn="save:' + encodeURIComponent(p.a) + "|" + encodeURIComponent(p.b) +
            '" title="收进「我的同义组」">＋ 我的组</button>') +
        "</div>" +
        (open ? '<div class="syn-detail">' +
          (p.topic ? '<div><span class="lb">专题</span>' + esc(p.topic) + "</div>" : "") +
          (p.dir ? '<div><span class="lb">方向</span>' + esc(p.dir) + "</div>" : "") +
          (p.gap_src ? '<div><span class="lb">原文</span><span class="q a">' + hlt(synClip(p.gap_src), p.a) + "</span></div>" : "") +
          (p.psg_zh ? '<div><span class="lb">译文</span>' + esc(synClip(p.psg_zh)) + "</div>" : "") +
          (p.gap_opt ? '<div><span class="lb">选项</span><span class="q">' + hlt(synClip(p.gap_opt), p.b) + "</span>" +
            (p.opt_zh ? '<span class="opt-zh">' + esc(synClip(p.opt_zh)) + "</span>" : "") + "</div>" : "") +
          (p.note ? '<div><span class="lb">出处</span>' + esc(p.note) + "</div>" : "") +
          "</div>" : "") +
        "</div>";
    });
    h += "</div>";
    if (list.length > shown.length) {
      h += '<div style="text-align:center;margin:20px 0"><button class="mini" data-syn="more">加载更多（还有 ' +
        (list.length - shown.length) + " 条）</button></div>";
    }
    return h;
  }

  /* ---------- 速记：4 选 1，题干与选项先只给英文 ---------- */
  function synShuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function synDistract(a, b) {
    var x = lexLook(a) || { fam: [], der: [], ali: [] };
    var cand = [], seen = {};
    [[x.ali, 0], [x.der, 1], [x.fam, 2]].forEach(function (pair) {
      (pair[0] || []).forEach(function (m) {
        if (m === a || m === b || seen[m] || synIsSame(a, m)) return;
        seen[m] = 1; cand.push(m);
      });
    });
    cand.sort(function (p, q) { return lev(a, p) - lev(a, q); });
    if (cand.length < 3) {
      var L = lexIdx(), need = 3 - cand.length, tries = 0;
      while (need > 0 && tries++ < 600) {
        var w = L.w[Math.floor(Math.random() * L.w.length)];
        if (!w || w.length !== a.length || seen[w] || w === a || w === b || synIsSame(a, w)) continue;
        if (lexLook(w) === null) continue;
        seen[w] = 1; cand.push(w); need--;
      }
    }
    return cand.slice(0, 3);
  }

  function synDrillStart() {
    var id = SYNUI.drillBoard, cfg = synCfg()[id], pool = synPool(id), g = synProg(), now = Date.now();
    if (!pool.length) return;
    var fresh = [], due = [], later = [];
    pool.forEach(function (p) {
      var s = g[synKey(p)];
      if (!s) fresh.push(p);
      else if ((s.due || 0) <= now) due.push(p);
      else later.push(p);
    });
    synShuffle(fresh); synShuffle(due); synShuffle(later);
    var A = fresh.slice(0, cfg.nw);
    var B = due.concat(later).slice(0, cfg.rv);
    var pick = [];
    while (A.length || B.length) {           /* 新学与复习交替，别一串全是新的 */
      if (A.length) pick.push(A.shift());
      if (B.length) pick.push(B.shift());
    }
    if (!pick.length) pick = synShuffle(pool.slice()).slice(0, cfg.rv || 20);
    var qs = pick.map(function (p) {
      var opts = synShuffle([p.b].concat(synDistract(p.a, p.b)));
      return { p: p, a: p.a, ans: p.b, opts: opts };
    });
    SYNUI.drill = { q: qs, i: 0, picked: null, reveal: false, right: 0, wrong: 0, miss: [], board: id, undo: [] };
    renderSyn();
  }

  /* 评级：1 不认识 / 2 模糊 / 3 认识（和背单词同一套手感）
   * 关键：选项点错不再当场记账 —— 先给答案，评级键（或空格）才真正写进度，
   * 期间可以改选项、可以 Ctrl+Z 撤回上一题，因此点歪了不会变成一个错。 */
  function synGrade(level, snap) {
    var d = SYNUI.drill;
    if (!d) return;
    var q = d.q[d.i], g = synProg(), key = synKey(q.p);
    /* 快照必须在统计 +1 之前留好，否则 Ctrl+Z 只退题号、不退对错数 */
    d.undo = d.undo || [];
    d.undo.push(snap || { prog: JSON.stringify(g), i: d.i, right: d.right, wrong: d.wrong, miss: d.miss.length });
    if (d.undo.length > 40) d.undo.shift();

    var s = g[key] || { b: 0, r: 0, w: 0, last: 0, due: 0 };
    var now = Date.now();
    if (level >= 3) {                       /* 认识 */
      s.r = (s.r || 0) + 1;
      s.b = Math.min(5, (s.b || 0) + 1);
      s.due = now + SYN_BOX_MS[s.b];
    } else if (level === 2) {               /* 模糊：不进箱，半天后再来 */
      s.r = (s.r || 0) + 1;
      s.b = Math.max(1, Math.min(s.b || 1, 2));
      s.due = now + 12 * 3600e3;
    } else {                                /* 不认识：重置到第 1 箱 */
      s.w = (s.w || 0) + 1;
      s.b = 1;
      s.due = now + SYN_BOX_MS[1];
    }
    s.last = now;
    g[key] = s;
    synSaveProg();
    d.rated = level;
  }

  /* 把这一题的账记上，然后翻到下一题 */
  function synCommit(level) {
    var d = SYNUI.drill;
    if (!d || d.i >= d.q.length) return;
    var q = d.q[d.i];
    var snap = { prog: JSON.stringify(synProg()), i: d.i, right: d.right, wrong: d.wrong, miss: d.miss.length };
    var ok = d.picked != null && q.opts[d.picked] === q.ans;
    if (ok) d.right++; else { d.wrong++; d.miss.push(q); }
    if (!level) level = ok ? 3 : 1;         /* 空格/回车：按当前选项给个默认评级 */
    synGrade(level, snap);
    d.i++; d.picked = null; d.reveal = false; d.rated = 0;
    renderSyn();
  }

  function synPick(k) {
    var d = SYNUI.drill;
    if (!d || d.i >= d.q.length) return;
    var q = d.q[d.i];
    if (d.reveal && d.picked === k) return;
    /* 已经看答案还没评级时还能改选项：错点不会立刻变成错题 */
    d.picked = k; d.reveal = true;
    renderSyn();
  }
  /* 点空白处：没看答案就先看答案（不再直接记错）；已看答案则按默认评级下一题 */
  function synBlank() {
    var d = SYNUI.drill;
    if (!d || d.i >= d.q.length) return;
    if (!d.reveal) { d.reveal = true; d.picked = null; renderSyn(); return; }
    synCommit(0);
  }
  function synNext() { synBlank(); }
  function synUndo() {
    var d = SYNUI.drill;
    if (!d || !d.undo || !d.undo.length) { toast("没有可撤销的题目"); return; }
    var u = d.undo.pop();
    SYNUI.prog = JSON.parse(u.prog);
    synSaveProg();
    d.i = u.i; d.right = u.right; d.wrong = u.wrong;
    d.miss.length = u.miss;
    d.picked = null; d.reveal = true; d.rated = 0;
    renderSyn();
    toast("已撤销上一题");
  }

  function synDrillHTML() {
    var d = SYNUI.drill;
    if (!d) return synDrillSetupHTML();

    if (d.i >= d.q.length) {
      var rate = d.right + d.wrong ? Math.round(d.right / (d.right + d.wrong) * 100) : 0;
      var S = synBoardStat(d.board);
      var h = '<div class="drill"><div class="drill-done">' +
        '<div class="big">' + d.right + " / " + (d.right + d.wrong) + "</div>" +
        '<div class="line">正确率 ' + rate + "% · 本板块已学 " + S.done + " / " + S.total + " · 掌握 " + S.mastered + "</div>";
      if (d.miss.length) {
        h += '<div class="miss">错题：' + d.miss.map(function (q) {
          return "<b>" + esc(q.a) + "</b> → " + esc(q.ans);
        }).join("　·　") + "</div>";
      }
      h += '<div style="margin-top:22px">' +
        '<button class="mini primary" data-syn="drill:start">再练一轮</button> ' +
        '<button class="mini" data-syn="drill:quit">换个板块</button></div></div></div>';
      return h;
    }

    var q = d.q[d.i];
    var pct = Math.round(d.i / d.q.length * 100);
    var kOpt = ["A", "B", "C", "D"];
    var h2 = '<div class="drill">' +
      '<div class="drill-top"><span>' + (d.i + 1) + " / " + d.q.length + "</span>" +
      '<span class="drill-bar"><i style="width:' + pct + '%"></i></span>' +
      "<span>对 " + d.right + " · 错 " + d.wrong + "</span>" +
      '<button class="mini" data-syn="drill:undo" style="font-size:11px;padding:1px 8px" title="' + esc(kLabel("syn.undo") || "Ctrl+Z") + '">↶ 撤销</button>' +
      '<button class="mini" data-syn="drill:quit" style="font-size:11px;padding:1px 8px">结束</button></div>' +
      '<div class="drill-q"><div class="drill-w">' + esc(q.a) + "</div>" +
      (d.reveal ? '<div class="drill-wz">' + esc(q.p.a_zh || briefOf(q.a)) + "</div>" : "") +
      '<div class="drill-hint">' + (d.reveal ? "出处 · " + esc(q.p.note || (q.p.y + " 年"))
        : "选出它的同义替换 · 点空白处看答案") + "</div></div>" +
      '<div class="drill-opts">';
    q.opts.forEach(function (o, k) {
      var cls = "drill-opt";
      if (d.reveal) {
        cls += " reveal";
        if (o === q.ans) cls += " right";
        else if (d.picked === k) cls += " wrong";
      }
      h2 += '<button class="' + cls + '" data-syn="pick:' + k + '">' +
        '<span class="k">' + kOpt[k] + "</span><span>" + esc(o) + "</span>" +
        '<span class="z">' + (d.reveal ? esc(briefOf(o)) : "") + "</span></button>";
    });
    h2 += "</div>";
    if (d.reveal) {
      var aZh = q.p.a_zh || briefOf(q.a), bZh = q.p.b_zh || briefOf(q.ans);
      var okPick = d.picked != null && q.opts[d.picked] === q.ans;
      h2 += '<div class="drill-ctx">' +
        '<div><span class="lb">答案</span><b>' + esc(q.ans) + "</b> <span class=\"z\">" + esc(bZh) + "</span>" +
        '<span class="lb" style="margin-left:14px">题干</span><b>' + esc(q.a) + "</b> <span class=\"z\">" + esc(aZh) + "</span></div>" +
        (q.p.gap_src ? '<div><span class="lb">原文</span>' + hlt(synClip(q.p.gap_src), q.a) + "</div>" : "") +
        (q.p.psg_zh ? '<div><span class="lb">译文</span>' + esc(synClip(q.p.psg_zh)) + "</div>" : "") +
        (q.p.gap_opt ? '<div><span class="lb">选项</span>' + hlt(synClip(q.p.gap_opt), q.ans) +
          (q.p.opt_zh ? '<span class="opt-zh">' + esc(synClip(q.p.opt_zh)) + "</span>" : "") + "</div>" : "") +
        (q.p.topic ? '<div><span class="lb">专题</span>' + esc(q.p.topic) + "</div>" : "") +
        '<div class="drill-next">' +
        (d.picked == null ? "先自己评一下记没记住（选项可以再改）"
          : okPick ? "✓ 选对了 · 评一下记没记住" : "✗ 选错了 · 评一下记没记住") +
        "</div></div>" +
        /* 评级条：和背单词一样的三档，评完才进下一题 */
        '<div class="drill-rate">' +
        '<button class="dr r1" data-syn="rate:1"><b>1</b> 不认识</button>' +
        '<button class="dr r2" data-syn="rate:2"><b>2</b> 模糊</button>' +
        '<button class="dr r3' + (okPick ? " rec" : "") + '" data-syn="rate:3"><b>3</b> 认识</button>' +
        '<span class="dr-kbd">' + esc(kLabel("syn.pick1") || "A") + "~" + esc(kLabel("syn.pick4") || "D") + " 选 · " +
        "1/2/3 评级 · " + esc(kLabel("syn.next") || "空格") + " 默认下一题 · " +
        esc(kLabel("syn.undo") || "Ctrl+Z") + " 撤销</span></div>";
    } else {
      h2 += '<div class="drill-kbdline">键盘：' +
        esc(kLabel("syn.pick1") || "A") + " " + esc(kLabel("syn.pick2") || "B") + " " +
        esc(kLabel("syn.pick3") || "C") + " " + esc(kLabel("syn.pick4") || "D") +
        " 选答案 · " + esc(kLabel("syn.next") || "空格") + " 看答案 · Esc 退出</div>";
    }
    h2 += "</div>";
    return h2;
  }

  function synDrillSetupHTML() {
    var cur = SYNUI.drillBoard, S = synBoardStat(cur), cfg = synCfg()[cur], m = synMetrics();
    var h = '<div class="drill"><div class="drill-setup">' +
      '<div class="drill-h">选一个板块背 · 三个板块各记各的进度</div>';
    h += SYN_BOARDS.map(function (b) {
      var s = synBoardStat(b.id), pct = s.total ? Math.round(s.done / s.total * 100) : 0;
      return '<button class="drill-board' + (b.id === cur ? " on" : "") + '" data-syn="db:' + b.id + '">' +
        '<div class="db-top"><b>' + b.name + "</b><span>" + s.done + " / " + s.total + " · " + pct + "%</span></div>" +
        '<span class="db-bar"><i style="width:' + pct + '%"></i></span>' +
        '<div class="db-sub">未学 ' + s.nw + " · 待复习 " + s.due + " · 掌握 " + s.mastered + " / " + s.total + "</div></button>";
    }).join("");
    var plan = Math.min(cfg.nw, S.nw) + Math.min(cfg.rv, S.due + (S.done - S.due));
    h += '<div class="drill-lim">' +
      '<span>新学 <button data-syn="cfg:nw-5">−</button><b>' + cfg.nw + "</b><button data-syn=\"cfg:nw+5\">+</button></span>" +
      '<span>复习 <button data-syn="cfg:rv-10">−</button><b>' + cfg.rv + "</b><button data-syn=\"cfg:rv+10\">+</button></span>" +
      '<span class="drill-plan">本轮 ' + plan + " 题</span></div>" +
      '<div class="drill-note">' + (S.total
        ? "未学 " + S.nw + " 题 · 待复习 " + S.due + " 题" +
          (S.done - S.due > 0 ? "（另有 " + (S.done - S.due) + " 题未到期，可提前复习）" : "") +
          " · 累计答对 " + m.right + " / " + m.tot + " 题"
        : "这个板块暂时没有可速记的词级对") + "</div>" +
      '<div class="drill-go">' + (S.total
        ? '<button class="mini primary" data-syn="drill:start">' + (plan ? "开始 " + plan + " 题" : "全部重刷一轮") + "</button>"
        : "") + "</div>" +
      "</div></div>";
    return h;
  }

  /* 顶部词书切换：三本各自的待复习 / 未学 / 总数，一眼看出该背哪本 */
  function renderBookTabs() {
    var el = $("#srs-books");
    if (!el) return;
    var cur = curBook();
    var hfIdx = bookIndex("hf"), hfOn = hfHalfOn();
    el.innerHTML = BOOKS.map(function (b) {
      var p = bookPlan(b.id, false);
      var on = b.id === cur;
      var st = p.dueAll ? "待复习 " + p.dueAll : (p.newAll ? "没有到期" : "全部背完");
      var tag = (b.id === "hf" && hfOn) ? '<em class="hf-badge">前' + hfIdx.top.list.length + "</em>" : "";
      return '<button class="sb' + (on ? " on" : "") + '" data-srs="book:' + b.id + '" title="' + esc(b.sub) + '">' +
        "<b>" + esc(b.name) + tag + "</b>" +
        "<span>" + esc(st) + " · 未学 " + p.newAll + " / " + p.total + "</span>" +
        "</button>";
    }).join("");
    var title = $("#srs-title");
    if (title) title.textContent = "背单词 · " + bookDef(cur).name +
      (cur === "hf" && hfOn ? "（前 " + hfIdx.top.list.length + "）" : "");
    var lb = $("#srs-listbtn");
    if (lb) lb.textContent = isBook(cur) ? "词表" : "生词库";
    renderHfScope(hfIdx, cur === "hf");
  }

  /* 高频词书专用开关：只背最高频的一半（范围外的进度保留，不删任何卡） */
  function renderHfScope(hfIdx, show) {
    var box = $("#hf-scope");
    if (!box) return;
    if (!show || !hfIdx || !hfIdx.top) { box.hidden = true; box.innerHTML = ""; return; }
    var n = hfIdx.top.list.length, tot = hfIdx.list.length, on = hfHalfOn();
    box.hidden = false;
    box.innerHTML = '<button class="hf-tg' + (on ? " on" : "") + '" data-srs="hf-top" aria-pressed="' + (on ? "true" : "false") + '"' +
      ' title="按英二真题考频从高到低，只排前 ' + n + " 个（共 " + tot + " 个）\">" +
      '<span class="hf-sw"><i></i></span>' +
      "<b>只背最高频的一半</b>" +
      '<span class="hf-n">前 ' + n + " / " + tot + "</span>" +
      '<span class="hf-h">' + (on
        ? "已开启：只排前 " + n + " 个；其余 " + (tot - n) + " 个的进度还在，关掉就回来"
        : "按考频取前一半，先把最重点的 " + n + " 个背完") + "</span>" +
      '<span class="hf-st">' + (on ? "已开启" : "未开启") + "</span>" +
      "</button>";
  }

  function renderSRS() {
    if (!srsUI) return;
    var st = pStore(), now = Date.now();
    renderBookTabs();
    $("#srs-new-limit").textContent = st.cfg.newPerDay;
    $("#srs-rev-limit").textContent = st.cfg.revPerDay;
    $("#srs-next").textContent = SRS.tomorrowDue(st, now);

    if (srsUI.view === "list") { renderSRSList(); return; }

    var total = Math.max(1, srsUI.total);
    $("#srs-prog").style.width = Math.min(100, Math.round(srsUI.graded / total * 100)) + "%";

    var body = $("#srs-body");
    if (srsUI.total === 0) {
      var vw = bookView(curBook());
      var all = vw ? vw.list.length : Object.keys(st.cards).length;
      var pl = bookPlan(curBook(), false);
      body.innerHTML = '<div class="srs-done"><div class="sd-emoji">' + (all ? "✓" : "＋") + "</div>" +
        "<h3>" + (all ? "今天的量已经完成了" : "这本词书还没有词") + "</h3>" +
        '<div class="sd-line">' + (all
          ? "共 " + pl.total + " 个词：待复习 " + pl.dueAll + " · 未学 " + pl.newAll + " · 已掌握 " + pl.known +
            "。可以把上面的数字调大，或换一本词书。"
          : "去「复盘」模式选中不认识的词 → 标生词，保存后就会出现在生词本里。") + "</div>" +
        '<div class="srs-f">' +
          (all ? '<button class="mini primary" data-srs="new+">新词 +5</button>' : "") +
          '<button class="mini" data-srs="list">' + (isBook(curBook()) ? "看词表" : "看生词库") + "</button>" +
          '<button class="mini" data-srs="close">返回做题</button></div></div>';
      $("#srs-prog").style.width = "0%";
      return;
    }
    if (srsUI.i >= srsUI.q.length) { body.innerHTML = srsDoneHTML(); return; }

    var key = srsUI.q[srsUI.i], c = st.cards[key] || pCard(key);
    if (!c) { srsUI.i++; renderSRS(); return; }

    /* 卡片露面就读一遍（展开前）；同一张卡重渲染不重复读 */
    if (!srsUI.shown && srsUI.autoKey !== key) { srsUI.autoKey = key; srsAutoSay(c, "before"); }
    var ds = todayStat(now);
    var ret = null;
    if (c.last && c.st === SRS.REVIEW) {
      var dd = Math.max(0, (now - c.last) / SRS.DAY);
      ret = { d: dd, r: SRS.retrievability(dd, c.s) };
    }
    var h = '<div class="srs-card">' +
      '<div class="srs-meta">' +
        '<span class="srs-st">' + esc(stLabel(c, now)) + "</span>" +
        (c.cefr ? '<span class="srs-tag">' + esc(c.cefr) + (c.freq ? " · 句频 " + c.freq : "") + "</span>" : "") +
        (ret ? '<span class="srs-tag">隔 ' + (ret.d < 1 ? "不到 1" : Math.round(ret.d)) + " 天 · 记忆度 " + Math.round(ret.r * 100) + "%</span>" : "") +
        '<span class="srs-count">剩 ' + Math.max(0, srsUI.q.length - srsUI.i) + " 张</span>" +
      "</div>" +
      '<div class="srs-word">' + esc(c.w) +
        '<button class="srs-say" data-srs="say" title="朗读（' + esc(kLabel("srs.say")) + '）">🔊</button></div>';

    if (!srsUI.shown) {
      h += '<div class="srs-blank" data-srs="flip">' +
        '<div class="srs-hint">先自己回忆，点这里看释义</div>' +
        '<div class="srs-kbd">' + esc(kLabel("srs.flip")) + ' / ' + esc(kLabel("srs.enter")) +
          ' / 点击空白处</div></div>';
    } else {
      var SENT = window.KY && window.KY.sent;
      var exs = SENT ? SENT.pick(c, 7) : [];
      if (srsUI.lastKey !== key) { srsUI.lastKey = key; srsUI.exPage = 0; }
      if (srsUI.exPage >= (SENT ? SENT.pages(exs.length) : 1)) srsUI.exPage = 0;
      h += '<div class="srs-ans">' +
        '<div class="srs-g">' + esc(c.g || "（这条生词还没填释义）") + "</div>" +
        /* 例句紧跟释义：先看词在真题里怎么用，再看同根/派生这些关系 */
        srsExHTML(exs, c) +
        lexHTML(c.w) +
        '<div class="srs-links">' +
          (c.url ? '<a class="lnk" target="_blank" rel="noreferrer" href="' + esc(c.url) + '">词条 ↗</a>' : "") +
          '<span class="srs-plan">' + dueText(c) + "</span>" +
        "</div>" +
        noteHTML(c.w) +
        "</div>";
      h += '<div class="srs-grades">' +
        '<button class="sg g1" data-srs="g1"><b>不认识</b><small>' + srsPreview(c, 1) + "</small></button>" +
        '<button class="sg g2" data-srs="g2"><b>模糊</b><small>' + srsPreview(c, 2) + "</small></button>" +
        '<button class="sg g3" data-srs="g3"><b>认识</b><small>' + srsPreview(c, 3) + "</small></button>" +
        "</div>" +
        '<div class="srs-foot">' +
          '<button class="mini" data-srs="undo">撤销 ' + esc(kLabel("srs.undo")) + '</button>' +
          '<button class="mini" data-srs="known">太熟了（' + esc(kLabel("srs.g4")) + '）</button>' +
          '<span class="srs-kbd">' + esc(kLabel("srs.g1")) + ' 不认识 · ' + esc(kLabel("srs.g2")) + ' 模糊 · ' +
            esc(kLabel("srs.g3")) + ' 认识 · ' + esc(kLabel("srs.enter")) + ' 认识下一张 · ' +
            esc(kLabel("srs.ex")) + ' 换组例句</span>' +
        "</div>";
    }
    h += "</div>";
    body.innerHTML = h;
  }

  function srsDoneHTML() {
    var st = pStore(), ds = todayStat();
    var done = ds.g1 + ds.g2 + ds.g3;
    var rate = done ? Math.round(ds.g3 / done * 100) : 0;
    var left = bookPlan(curBook(), false);
    return '<div class="srs-done">' +
      '<div class="sd-emoji">✓</div>' +
      "<h3>这一组完成了</h3>" +
      '<div class="sd-nums">' +
        '<div><b>' + ds.newDone + "</b><span>今日新学</span></div>" +
        '<div><b>' + ds.revDone + "</b><span>今日复习</span></div>" +
        '<div><b>' + rate + "%</b><span>本组认识率</span></div>" +
      "</div>" +
      '<div class="sd-line">认识 ' + ds.g3 + " · 模糊 " + ds.g2 + " · 不认识 " + ds.g1 +
        "　｜　明日预计复习 <b>" + SRS.tomorrowDue(st) + "</b> 个</div>" +
      '<div class="sd-line dim">' + esc(bookDef(curBook()).name) + " 共 " + left.total + " 个词：复习中 " +
        Math.max(0, left.total - left.newAll - left.known) +
        " · 未学 " + left.newAll + " · 已掌握 " + left.known + "</div>" +
      '<div class="srs-f"><button class="mini primary" data-srs="more">再来 10 个新词</button>' +
        '<button class="mini" data-srs="list">' + (isBook(curBook()) ? "看词表" : "看生词库") + "</button>" +
        '<button class="mini" data-srs="close">返回做题</button></div>' +
      "</div>";
  }

  function renderSRSList() {
    var st = pStore(), now = Date.now();
    var vw = bookView(curBook());
    var rows = Object.keys(st.cards).map(function (k) { return st.cards[k]; });
    /* 高频开关打开时，词表只列范围内背过的词（范围外的卡仍在库里，关掉开关就出现） */
    if (vw && vw.set) rows = rows.filter(function (c) { return vw.set[srsKey(c)]; });
    rows.sort(function (a, b) {
      var ra = a.st === SRS.KNOWN ? 3 : a.st === SRS.NEW ? 1 : 2;
      var rb = b.st === SRS.KNOWN ? 3 : b.st === SRS.NEW ? 1 : 2;
      if (ra !== rb) return ra - rb;
      return (a.due || 0) - (b.due || 0) || String(a.w).localeCompare(String(b.w));
    });
    var h = '<div class="srs-list-head">' +
      '<button class="mini" data-srs="back">← 回到卡片</button>' +
      "<b>" + esc(bookDef(curBook()).name) + " · 背过的 " + rows.length + " 个</b>" +
      '<span class="dim">新 ' + rows.filter(function (x) { return x.st === SRS.NEW; }).length +
      " · 复习中 " + rows.filter(function (x) { return x.st === SRS.REVIEW; }).length +
      " · 已掌握 " + rows.filter(function (x) { return x.st === SRS.KNOWN; }).length +
      (vw ? " · 词表共 " + vw.list.length + (vw.set ? "（只背前 " + vw.list.length + "）" : "") : "") + "</span></div>" +
      '<div class="srs-list">';
    rows.forEach(function (c) {
      var k = srsKey(c);
      var dueTxt = c.st === SRS.KNOWN ? "—" : c.st === SRS.NEW ? "未学" :
        (c.due <= now ? '<em class="due">今天</em>' : new Date(c.due).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }));
      h += '<div class="srs-row">' +
        '<div class="sr-w"><b>' + esc(c.w) + "</b><small>" + esc(c.g || "") + "</small></div>" +
        '<div class="sr-m">' + (c.st === SRS.NEW ? "新词" : c.st === SRS.KNOWN ? "已掌握" : "复习 " + (c.reps || 1) + " 次") + "</div>" +
        '<div class="sr-d">' + dueTxt + "</div>" +
        '<div class="sr-a">' +
          (c.st !== SRS.KNOWN ? '<button class="mini" data-srs="retire" data-w="' + esc(k) + '">熟知</button>' : "") +
          '<button class="mini" data-srs="reset" data-w="' + esc(k) + '">重置</button>' +
          '<button class="mini" data-srs="del" data-w="' + esc(k) + '">删</button>' +
        "</div></div>";
    });
    h += "</div>";
    $("#srs-body").innerHTML = h;
    $("#srs-prog").style.width = "100%";
  }

  function srsRate(g) {
    if (!srsUI || !srsUI.shown) return;
    var st = pStore(), now = Date.now();
    var key = srsUI.q[srsUI.i], card = st.cards[key] || pCard(key);
    if (!card) return;
    srsUI.undo.push({
      cards: JSON.stringify(st.cards), day: JSON.stringify(st.day),
      i: srsUI.i, q: srsUI.q.slice(), graded: srsUI.graded
    });
    if (srsUI.undo.length > 20) srsUI.undo.shift();

    var res = SRS.grade(card, g, now);
    st.cards[key] = res.card;
    var ds = todayStat(now);
    if (g !== 4 && res.firstToday) { if (res.wasNew) ds.newDone++; else ds.revDone++; }
    if (g === 1) ds.g1++; else if (g === 2) ds.g2++; else if (g === 3) ds.g3++; else ds.gk++;
    srsUI.seen[key] = 1;

    if (res.requeue) {
      var at = Math.min(srsUI.q.length, srsUI.i + 1 + 4);
      srsUI.q.splice(at, 0, key);
    }
    srsUI.graded++; srsUI.i++; srsUI.shown = false;
    pSave(); renderSRS();
  }

  function srsUndo() {
    if (!srsUI || !srsUI.undo.length) { toast("没有可撤销的操作"); return; }
    var u = srsUI.undo.pop(), st = pStore();
    st.cards = JSON.parse(u.cards); st.day = JSON.parse(u.day);
    srsUI.i = u.i; srsUI.q = u.q; srsUI.graded = u.graded; srsUI.shown = true;
    delete srsUI.seen[srsUI.q[u.i]];
    pSave(); renderSRS(); toast("已撤销");
  }

  function srsAct(act, el) {
    /* 搜索相关动作：可能在 SRS 之外触发（词卡连环点击），先处理掉 */
    if (act.indexOf("sr-") === 0) {
      if (act.indexOf("sr-open:") === 0) { openWord(act.slice(8), { fromSearch: true }); return; }
      if (act.indexOf("sr-add:") === 0) { addWordToSRS(act.slice(7)); return; }
      if (act.indexOf("sr-src:") === 0) { srToggleSrc(act.slice(7)); return; }
      if (act.indexOf("sr-goto:") === 0) { srGoto(act.slice(8)); return; }
      if (act === "sr-close") { srClose(); return; }
      return;
    }
    var st = pStore();
    if (act === "close") { closeSRS(); return; }
    if (act.indexOf("book:") === 0) {
      var bk = act.slice(5);
      if (!BOOKS.some(function (x) { return x.id === bk; })) return;
      srsUI.book = bk;
      ss("srsBook", bk);
      srResetBox();
      srsUI.undo = []; srsUI.lastKey = ""; srsUI.shown = false; srsUI.view = "card";
      startGroup(); renderSRS();
      return;
    }
    if (act === "hf-top") {
      /* 只切「排期范围」：st.cards 一个字段都不删，关掉开关原样回来 */
      var hs = bookStore("hf");
      hs.cfg.topHalf = !hs.cfg.topHalf;
      bookSave("hf");
      if (srsUI) {
        srsUI.undo = []; srsUI.lastKey = ""; srsUI.seen = {}; srsUI.shown = false; srsUI.view = "card";
        startGroup();
      }
      if (srsUI) renderSRS(); else renderBookTabs();
      var hfi = bookIndex("hf");
      toast(hs.cfg.topHalf
        ? "已开启：只背最高频的前 " + hfi.top.list.length + " 个（其余 " + (hfi.list.length - hfi.top.list.length) + " 个进度保留）"
        : "已关闭：回到全部 " + hfi.list.length + " 个");
      return;
    }
    if (act === "flip") { srsFlip(); return; }
    if (act === "exnext") { srsNextEx(); return; }
    if (act === "g1") { srsRate(1); return; }
    if (act === "g2") { srsRate(2); return; }
    if (act === "g3") { srsRate(3); return; }
    if (act === "known") {
      if (!srsUI || !srsUI.shown) return;
      srsRate(4); toast("已标记熟知，不再出现"); return;
    }
    if (act === "say") {
      var c = st.cards[srsUI.q[srsUI.i]] || pCard(srsUI.q[srsUI.i]); if (c) srsSay(c.w); return;
    }
    if (act === "undo") { srsUndo(); return; }
    if (act === "new-" || act === "new+") {
      st.cfg.newPerDay = Math.max(0, Math.min(200, st.cfg.newPerDay + (act === "new+" ? 5 : -5)));
      pSave(); rebuildRest(); renderSRS(); return;
    }
    if (act === "rev-" || act === "rev+") {
      st.cfg.revPerDay = Math.max(0, Math.min(500, st.cfg.revPerDay + (act === "rev+" ? 20 : -20)));
      pSave(); rebuildRest(); renderSRS(); return;
    }
    if (act === "more") { st.cfg.newPerDay += 10; pSave(); startGroup(); renderSRS(); return; }
    if (act === "list") { srsUI.view = "list"; renderSRS(); return; }
    if (act === "back") { srsUI.view = "card"; renderSRS(); pSave(); return; }
    if (act === "retire" || act === "reset" || act === "del") {
      var k = el.dataset.w;
      if (!k || !st.cards[k]) return;
      if (act === "del") delete st.cards[k];
      if (act === "retire") { st.cards[k].st = SRS.KNOWN; st.cards[k].due = null; }
      if (act === "reset") {
        var keep = st.cards[k];
        st.cards[k] = Object.assign(SRS.newCard({ w: keep.w, g: keep.g }), {
          cefr: keep.cefr, freq: keep.freq, url: keep.url, ex: keep.ex, added: keep.added
        });
      }
      pSave(); renderSRSList(); return;
    }
  }

  function openLongCard(i) {
    var l = S.longs[i];
    if (!l) return;
    modal('<div class="lw"><div class="lw-h">长难句卡' +
      (l.paraId ? ' <span class="lw-pos">已定位到原文 · 点句子可回看</span>' : "") + "</div>" +
      (l.en ? "" : '<div class="lw-src">' + esc((l.text || "").slice(0, 240)) + "</div>") + longCardHTML(l) +
      '<div class="lw-f"><button class="mini" data-close="1">关闭</button></div></div>', { wide: true });
    bindCopy();
  }

  /* ---------------- 换卷 ---------------- */
  function paperMeta(pid) {
    var p = PAPERS[pid] || {};
    var key = ANSWERKEYS[pid];
    return {
      id: pid, title: p.title || pid,
      questions: key && key.questions ? key.questions.length : 0,
      hasKey: !!key, hasSeed: !!p.seed
    };
  }

  function openChangePaper() {
    var ids = Object.keys(PAPERS);
    var rows = ids.map(function (pid) {
      var m = paperMeta(pid);
      var cur = pid === curPid;
      return '<div class="pp' + (cur ? " cur" : "") + '" data-pp="' + esc(pid) + '">' +
        '<div class="pp-t">' + esc(m.title) + (cur ? " <i>当前</i>" : "") + "</div>" +
        '<div class="pp-m">' + m.questions + " 题 · 内置答案库" + (m.hasSeed ? " · 含标注" : " · 无标注") + "</div>" +
        "</div>";
    }).join("");
    modal('<div class="st"><h3>换卷</h3>' +
      '<div class="hint">每套卷都已内置真题 + 答案库（可判分、有解析）。选择后立即切换，之前各卷的进度互不影响。</div>' +
      '<div class="pp-list">' + rows + "</div>" +
      '<div class="hint">如果手里有别的年份：先在别处把解析 PDF 转成答案库，或暂时用【上传 docx 做题】（无判分）。</div>' +
      '<div class="vw-f"><button class="mini primary" id="pp-import">导入新卷（docx + 解析 PDF）</button>' +
      '<button class="mini" id="pp-upload">仅上传 docx 做题</button>' +
      '<button class="mini" data-close="1">取消</button></div></div>');
    $$("#modal .pp").forEach(function (el) {
      el.onclick = function () { switchPaper(el.dataset.pp); };
    });
    if ($("#pp-import")) $("#pp-import").onclick = function () { openImportPaper(); };
    if ($("#pp-upload")) $("#pp-upload").onclick = function () { closeModal(); $("#file").click(); };
  }

  /* ---------- 导入新卷：docx（真题）+ PDF（解析）→ 答案库 ---------- */
  var impPaper = { docx: null, pdf: null, paper: null, key: null, text: "" };

  function openImportPaper() {
    impPaper = { docx: null, pdf: null, paper: null, key: null, text: "" };
    modal('<div class="st"><h3>导入新卷</h3>' +
      '<div class="hint">选一份真题 docx + 对应的解析 PDF；PDF 会在本机解析成答案库（不上传，纯本地）。</div>' +
      '<label class="lf">真题 word（.docx）</label>' +
      '<label class="fbtn"><input type="file" id="ip-docx" accept=".docx" hidden><span id="ip-docx-n">选择 .docx</span></label>' +
      '<label class="lf">解析 PDF</label>' +
      '<label class="fbtn"><input type="file" id="ip-pdf" accept=".pdf" hidden><span id="ip-pdf-n">选择 .pdf</span></label>' +
      '<div id="ip-out" class="hint"></div>' +
      '<div class="vw-f"><button class="mini primary" id="ip-go" disabled>解析并导入</button>' +
      '<button class="mini" data-close="1">取消</button></div></div>');

    $("#ip-docx").onchange = async function (e) {
      var f = e.target.files[0]; if (!f) return;
      $("#ip-docx-n").textContent = f.name;
      try {
        var buf = new Uint8Array(await f.arrayBuffer());
        var r = await KY.docx.parseBytes(buf);
        var paper = KY.buildPaper(r.paragraphs, { id: "tmp", title: f.name.replace(/\.docx$/i, ""), images: r.images });
        var qn = 0; paper.sections.forEach(function (s2) { s2.texts.forEach(function (h) { qn += (h.questions || []).length; }); });
        if (!qn) { $("#ip-out").textContent = "这份 docx 没识别出题目，检查排版（Text n / 21. / [ A ]）"; return; }
        impPaper.docx = f; impPaper.paper = paper; impPaper.docxB64 = btoa(String.fromCharCode.apply(null, buf));
        $("#ip-out").textContent = "已识别 " + qn + " 题，等待解析 PDF…";
        $("#ip-go").disabled = !(impPaper.pdf && impPaper.key);
      } catch (err) { $("#ip-out").textContent = "docx 解析失败：" + err.message; }
    };

    $("#ip-pdf").onchange = async function (e) {
      var f = e.target.files[0]; if (!f) return;
      $("#ip-pdf-n").textContent = f.name;
      $("#ip-out").textContent = "正在解析 PDF（首次加载解析库稍慢）…";
      try {
        var bytes = new Uint8Array(await f.arrayBuffer());
        var out = await KY.pdftext.extract(bytes, function (p, n) {
          $("#ip-out").textContent = "解析 PDF " + p + "/" + n + " 页…";
        });
        var key = KY.answerbank.build(out.text, "tmp");
        if (!key.questions.length) { $("#ip-out").textContent = "PDF 里没找到【答案】块，可能不是解析版"; return; }
        impPaper.pdf = f; impPaper.key = key; impPaper.text = out.text;
        var ans = key.questions.filter(function (q) { return q.answer; }).length;
        $("#ip-out").innerHTML = "解析到 <b>" + key.questions.length + "</b> 题（有答案 " + ans + "），页数 " + out.numPages +
          (key.report.length ? "；告警 " + key.report.length + " 条：" + esc(key.report.slice(0, 2).join("；")) : "；无告警");
        $("#ip-go").disabled = !(impPaper.docx && key.questions.length);
      } catch (err) { $("#ip-out").textContent = "PDF 解析失败：" + (err.message || err); }
    };

    $("#ip-go").onclick = function () { doImportPaper(); };
  }

  function doImportPaper() {
    if (!impPaper.docx || !impPaper.key) { toast("还要选 docx 和解析 PDF"); return; }
    var pid = "imp-" + hid(impPaper.docx.name + impPaper.key.questions.length + (impPaper.docx.size || 0));
    var title = impPaper.docx.name.replace(/\.docx$/i, "").replace(/[（(]整卷[）)]/, "");
    IMPORTS[pid] = {
      title: title || pid, docxB64: impPaper.docxB64,
      key: impPaper.key, at: new Date().toISOString(), src: impPaper.pdf.name
    };
    ss("imp", IMPORTS);
    if (ST) { try { ST.syncImports(IMPORTS); } catch (e) {} }
    mergeImports(IMPORTS);
    closeModal();
    switchPaper(pid);
  }

  async function switchPaper(pid) {
    if (pid === curPid && S) { closeModal(); return; }
    if (!PAPERS[pid] || !PAPERS[pid].docxB64) { toast("这个卷没有内置数据"); return; }
    toast("切换中…");
    WDONLY = false;
    try {
      var r = await KY.docx.parseBytes(b64ToBytes(PAPERS[pid].docxB64));
      var paper = KY.buildPaper(r.paragraphs, { id: pid, title: PAPERS[pid].title || pid, images: r.images });
      // 读回该卷已有进度（如果有），否则全新会话
      var prev = ls("p:" + pid, null);
      S = newSession(paper);
      if (prev) {
        ["marks", "annots", "answers", "ansAt", "etags", "vocab", "longs", "rounds", "elapsed", "wordHi", "reviewRound", "scope", "navOpen", "seedApplied", "seedV", "ink"].forEach(function (k) {
          if (prev[k] != null) S[k] = prev[k];
        });
        S.paper = paper;
        if (!S.scope) S.scope = "all";
        if (!S.navOpen) S.navOpen = {};
        S.mode = prev.mode || (prev.rounds && prev.rounds.length ? "check" : "do");
      }
      loadKey(pid);
      S.settings = settings();
      S.drafts = ls("draft:" + pid, {});
      applySeedOnce();
      if (fixLongLocations()) save();
      srsImport();
      if (DASH) DASH.clearHistory();   /* 换卷后旧的撤销栈会指向前一卷的数据 */
      save(); render(); closeModal();
      toast("已切换到 " + (PAPERS[pid].title || pid));
    } catch (e) {
      toast("切换失败：" + ((e && e.message) || e));
    }
  }

  /* ---------------- 数据持久化（本地目录 + study.json） ---------------- */
  var ST = window.KY.store;

  function storeStatusText() {
    var s = ST.getStatus();
    if (!s.supported) return "这个浏览器不支持写入本地文件（用 Chrome / Edge）";
    if (s.mode === "dir") return "已连接目录「" + s.name + "」";
    if (s.mode === "need-permission") return "需要点一下「恢复写入权限」";
    return "已存浏览器（重启不丢）· 可另存文件";
  }
  function renderStoreBadge() {
    if (!ST) return;
    var d = $("#store-dot"); if (!d) return;
    var s = ST.getStatus();
    d.className = "dot " + (s.mode === "dir" ? "ok" : s.mode === "need-permission" ? "warn" : "off");
    d.title = storeStatusText();
  }

  /* 顶部常驻警告条：只要"连过目录但现在写不进去"，就一直显示 */
  function renderStoreBar() {
    if (!ST) return;
    var bar = $("#storebar"); if (!bar) return;
    var s = ST.getStatus();
    var hasDir = !!s.name && s.mode !== "none";
    if (s.mode === "dir" || !hasDir) { bar.hidden = true; bar.innerHTML = ""; return; }
    var why = s.mode === "need-permission"
      ? "浏览器重启后写文件的权限失效了"
      : "文件写入已停止";
    bar.innerHTML = '<b>⚠ 数据没有写进「' + esc(s.name) + "」</b>" +
      "<span>" + why + "，你的改动目前只存在浏览器里（清缓存/换浏览器就会丢）。</span>" +
      '<button class="mini primary" id="sb-perm">恢复写入</button>' +
      '<button class="mini" id="sb-why">详情</button>';
    bar.hidden = false;
    $("#sb-perm").onclick = async function () {
      var r = await ST.requestPermission();
      if (r === true) { toast("已恢复写入，正在保存"); await ST.writeNow(); renderStoreBar(); renderStoreBadge(); }
      else if (r && r.conflict) { showConflict(r.conflict); }
      else toast("没有拿到权限，数据仍在浏览器里");
    };
    $("#sb-why").onclick = openData;
  }

  function warnNoPermission() {
    if (ls("warnPerm:" + new Date().toISOString().slice(0, 10), 0)) return;
    ss("warnPerm:" + new Date().toISOString().slice(0, 10), 1);
    var s = ST.getStatus();
    modal('<div class="st"><h3>⚠ 文件写入已暂停</h3>' +
      '<div class="hint">你之前选过数据目录 <code>' + esc(s.name || "data") + "</code>，但浏览器重启后<b>写权限失效了</b>。<br>" +
      "现在所有改动（生词、长难句、做题记录、背诵进度）<b>只存在浏览器里</b>，<code>study.json</code> 不会更新。<br>" +
      "点下面的按钮恢复一次即可（只需点一次，本次会话有效）。</div>" +
      '<div class="vw-f"><button class="mini primary" id="wp-perm">恢复写入权限</button>' +
      '<button class="mini" id="wp-later">稍后再说</button></div></div>');
    $("#wp-perm").onclick = async function () {
      var r = await ST.requestPermission();
      if (r === true) { closeModal(); await ST.writeNow(); renderStoreBar(); toast("已恢复写入并保存"); }
      else if (r && r.conflict) { closeModal(); showConflict(r.conflict); }
      else toast("没有拿到权限");
    };
    $("#wp-later").onclick = function () { closeModal(); renderStoreBar(); };
  }

  /* ---- 背诵进度守卫：每次保存记一次水位，并每小时留一份快照 ---- */
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function srsProgressed(st) {
    var n = 0, cards = (st && st.cards) || {};
    Object.keys(cards).forEach(function (k) {
      var c = cards[k];
      if (c && ((c.reps || 0) > 0 || (c.last || 0) > 0 || c.st === 2 || c.st === 3)) n++;
    });
    return n;
  }
  function srsGuard() {
    if (!srsStore) return;
    try {
      var st = srsStore, progressed = srsProgressed(st);
      var old = ls("srs:guard", null) || {};
      /* 水位只升不降：即使当前被重置，也要留住"曾经有过多少"以便下次告警 */
      ss("srs:guard", {
        at: Date.now(), now: progressed,
        progressed: Math.max(old.progressed || 0, progressed),
        total: Object.keys(st.cards || {}).length
      });
      /* 这一小时已经存过、且进度/卡数没变，就不重复写一份（旧版每小时无脑写，30 份≈11MB，直接把配额撑爆） */
      var sig = progressed + ":" + Object.keys(st.cards || {}).length;
      if (ls("srsBakSig", "") === sig && ls("srsBakSigAt", 0) === hourOf(Date.now())) return;
      var d = new Date();
      var key = "srsBak:" + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + p2(d.getHours());
      var dir = false;
      try { dir = !!(window.KY.store && window.KY.store.getStatus().mode === "dir"); } catch (e) {}
      /* 先腾地方再写：磁盘连上了就别在浏览器里堆快照（history/ 已经每小时一份） */
      purgeBaks(dir ? 1 : 3);
      ss(key, { at: Date.now(), srs: st });
      if (ls(key, null)) { ss("srsBakSig", sig); ss("srsBakSigAt", hourOf(Date.now())); }
      purgeBaks(dir ? 1 : 3);
    } catch (e) {}
  }
  function hourOf(t) { return Math.floor(t / 3600000); }
  function srsScanBackups() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf("ky2:srsBak:") !== 0) continue;
        var b = ls(k.slice(4), null);      // 去掉 "ky2:" 前缀（4 个字符）
        if (!b || !b.srs) continue;
        out.push({ key: k, at: b.at, srs: b.srs, progressed: srsProgressed(b.srs) });
      }
    } catch (e) {}
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out;
  }
  function srsGuardCheck() {
    var g = ls("srs:guard", null);
    if (!g || !g.progressed) return null;
    var now = srsProgressed(srsLoad());
    if (now >= g.progressed) return null;              // 没变少
    var baks = srsScanBackups().filter(function (b) { return b.progressed > now; });
    return { now: now, guard: g, best: baks[0] || null };
  }
  function showGuardRecover(r) {
    if (!r) return;
    var best = r.best;
    var when = best && best.at ? new Date(best.at).toLocaleString("zh-CN") : "";
    modal('<div class="st"><h3>背诵进度比上次少了</h3>' +
      '<div class="hint">上次保存时 <b>' + r.guard.progressed + "</b> 张卡有进度，现在只剩 <b>" + r.now + "</b> 张。<br>" +
      (best ? "发现一份备份（" + esc(when) + "，<b>" + best.progressed + "</b> 张有进度）。" :
        "暂未找到有进度的备份，可能之前就没写成功。") +
      "<br>如果你的进度丢了，点【从备份恢复】。</div>" +
      '<div class="vw-f">' +
      (best ? '<button class="mini primary" id="gr-ok">从备份恢复</button>' : "") +
      '<button class="mini" id="gr-no">不用，按现在的</button>' +
      '<button class="mini" id="gr-data">看备份列表</button></div></div>');
    if (best && $("#gr-ok")) $("#gr-ok").onclick = function () {
      var cur = srsLoad();
      /* 合并而不是直接替换：保留现有更多词条，只把进度补回来 */
      var merged = window.KY.store && window.KY.store.mergeSRS ? window.KY.store.mergeSRS(cur, best.srs) : best.srs;
      srsStore = merged;
      srsSave(); srsImport(); save(); closeModal(); render();
      toast("已恢复，共 " + srsProgressed(srsStore) + " 张卡带回进度");
    };
    $("#gr-no").onclick = function () {
      /* 用户确认"按现在的"才把水位降下来，否则会一直提示 */
      var st = srsLoad();
      ss("srs:guard", { at: Date.now(), progressed: srsProgressed(st), now: srsProgressed(st), total: Object.keys(st.cards || {}).length });
      closeModal();
    };
    $("#gr-data").onclick = function () { closeModal(); openData(); };
  }
  function fmtTime(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  function fmtFull(ts) {
    if (!ts) return "从未成功写入";
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function openData() {
    var s = ST.getStatus();
    var size = 0;
    try { size = JSON.stringify(ST.snapshot()).length; } catch (e) {}
    var never = !s.lastSave;
    var body = '<div class="st"><h3>数据文件</h3>' +
      '<div class="dt"><span>浏览器存储</span><b>已开启（重启不丢）</b></div>' +
      '<div class="dt' + (never && s.name ? " bad" : "") + '"><span>文件副本</span><b>' +
        (s.mode === "dir" ? "已连接「" + esc(s.name) + "」" :
          s.name ? "「" + esc(s.name) + "」· 当前写不进去" : "未设置") + "</b></div>" +
      '<div class="dt' + (never ? " bad" : "") + '"><span>上次成功写入</span><b>' + esc(fmtFull(s.lastSave)) + "</b></div>" +
      '<div class="dt"><span>数据量</span><b>' + Math.round(size / 1024) + " KB</b></div>" +
      '<div class="dt' + (lsUsage().chars > 4000000 ? " bad" : "") + '"><span>浏览器缓存</span><b>' +
        Math.round(lsUsage().chars / 10000) + " 万字符 / 上限约 500 万</b></div>" +
      (lsUsage().chars > 4000000 ? '<div class="hint" style="color:#b4331f"><b>注意</b>：浏览器缓存快满了。' +
        "满了以后只有缓存写不进去（磁盘 study.json 照常写），点下面的【清理缓存】即可腾出空间。</div>" : "") +
      (s.error ? '<div class="dt bad"><span>当前状态</span><b>' +
        (s.error === "no-permission" ? "没有写权限，改动只在浏览器里" : esc(s.error)) + "</b></div>" : "") +
      (never && s.name ? '<div class="hint" style="color:#b4331f"><b>注意</b>：这个目录里从来没有成功写入过。' +
        "点下面的【恢复写入权限】并保持页面打开，看到「上次成功写入」有时间才算真的存上了。</div>" : "") +
      '<div class="hint">写入的是 <code>study.json</code>（+ 上一版 <code>.bak</code>，以及 <code>history/</code> 下每小时一份快照）。' +
      "API Key 不写进文件。</div>" +
      '<div class="vw-f wrap">' +
      (s.mode === "need-permission" ? '<button class="mini primary" id="dt-perm">恢复写入权限</button>' : "") +
      '<button class="mini' + (s.mode === "dir" ? "" : " primary") + '" id="dt-connect">选择数据目录</button>' +
      '<button class="mini" id="dt-save">立即保存</button>' +
      '<button class="mini" id="dt-history">历史版本 / 恢复</button>' +
      '<button class="mini" id="dt-purge">清理缓存</button>' +
      '<button class="mini" id="dt-export">导出 JSON</button>' +
      '<button class="mini" id="dt-import">导入 JSON</button>' +
      '<button class="mini" data-close="1">关闭</button></div></div>';
    modal(body);
    if ($("#dt-perm")) $("#dt-perm").onclick = async function () {
      var r = await ST.requestPermission();
      if (r === true) {
        await ST.writeNow();
        renderStoreBadge(); renderStoreBar();
        toast("已恢复写入权限，并写入成功");
        openData();
      }
      else if (r && r.conflict) { closeModal(); showConflict(r.conflict); }
      else toast("没有拿到权限");
    };
    $("#dt-connect").onclick = async function () {
      try {
        var r = await ST.connect();
        renderStoreBadge(); closeModal();
        if (r && r.conflict) showConflict(r.conflict);
        else toast("已连接，数据已写入 study.json");
      } catch (e) {
        if (e && e.name === "AbortError") return;
        toast("连接失败：" + ((e && e.message) || e));
      }
    };
    $("#dt-save").onclick = async function () {
      var ok = await ST.writeNow();
      toast(ok ? "已写入文件" : "没有连接目录，无法写文件");
      renderStoreBadge();
    };
    $("#dt-export").onclick = function () { ST.exportAll(); toast("已导出 study.json"); };
    $("#dt-purge").onclick = function () {
      var f = compactLocal(true);
      toast(f > 0 ? "已清理缓存 " + Math.round(f / 10000) + " 万字符（快照会按小时重新生成）" : "缓存已经很干净了");
      openData();
    };
    $("#dt-import").onclick = function () { $("#jfile").click(); };
    if ($("#dt-history")) $("#dt-history").onclick = function () { openDataHistory(); };
  }

  /* 历史版本：文件快照（history/*.json）+ 浏览器每小时备份，恢复一律走合并 */
  async function openDataHistory() {
    var files = [];
    try { files = await ST.listHistory(); } catch (e) {}
    var baks = srsScanBackups().slice(0, 12);
    var fh = files.map(function (n) {
      var m = n.match(/study-(\d{4})(\d{2})(\d{2})-(\d{2})/);
      var label = m ? (m[2] + "-" + m[3] + " " + m[4] + ":00") : n;
      return '<div class="his" data-file="' + esc(n) + '"><b>' + esc(label) + "</b>" +
        '<span>数据目录快照</span><i>恢复</i></div>';
    }).join("");
    var bh = baks.map(function (b, i) {
      return '<div class="his" data-bak="' + i + '"><b>' + esc(new Date(b.at).toLocaleString("zh-CN")) + "</b>" +
        '<span>' + b.progressed + " 张卡有进度</span><i>恢复</i></div>";
    }).join("");
    modal('<div class="st"><h3>历史版本 / 恢复</h3>' +
      '<div class="hint">恢复是<b>合并</b>：只把缺的进度/词条补回来，不会删掉你现在更多的东西。</div>' +
      '<div class="his-h">数据目录 · study.json 快照（每小时，留 40 份）</div>' +
      (fh || '<div class="hint">还没有（需要写权限生效并且跨过一个整点）</div>') +
      '<div class="his-h">浏览器 · 背诵进度备份（每小时，留 3 份；连了数据目录只留 1 份）</div>' +
      (bh || '<div class="hint">还没有</div>') +
      '<div class="vw-f"><button class="mini" data-close="1">关闭</button></div></div>');
    $$("#modal .his").forEach(function (el) {
      el.onclick = async function () {
        try {
          if (el.dataset.file) {
            var data = await ST.readHistory(el.dataset.file);
            ST.adoptMerged(data);
            await ST.writeNow();
            toast("已合并恢复，正在刷新");
            setTimeout(function () { location.reload(); }, 500);
          } else {
            var b = srsScanBackups()[+el.dataset.bak];
            srsStore = window.KY.store.mergeSRS(srsLoad(), b.srs);
            srsSave(); srsImport(); save();
            closeModal(); render();
            toast("已从浏览器备份恢复，共 " + srsProgressed(srsStore) + " 张卡带回进度");
          }
        } catch (e) { toast("恢复失败：" + ((e && e.message) || e)); }
      };
    });
  }

  function firstRunStorage() {
    ss("askedDir", 1);          // 只问一次；关掉也不再打扰
    /* 手机上根本没有目录选择 API（showDirectoryPicker），云端版以服务器为主副本，
       两种情况弹这个只会挡路（弹窗里那个按钮点了必然报错）→ 直接跳过，用浏览器存储 */
    if (!window.showDirectoryPicker || (window.KY && window.KY.cloud)) {
      try { renderStoreBadge(); renderStoreBar(); } catch (e) {}
      return;
    }
    modal('<div class="st"><h3>把数据存成文件？</h3>' +
      '<div class="hint">生词、长难句、做题记录已经存在浏览器里（关掉也在）。<br>' +
      "再选一个目录，就能同时写进 <code>study.json</code>，还能自动留一版 <code>study.json.bak</code>。" +
      "<br><b>只需点这一次</b>，之后每次改动都会自动保存，不用再点。</div>" +
      '<div class="vw-f"><button class="mini primary" id="fr-dir">选择数据目录</button>' +
      '<button class="mini" id="fr-no">先用浏览器存储</button></div></div>');
    $("#fr-dir").onclick = async function () {
      ss("askedDir", 1);
      try {
        var r = await ST.connect();
        closeModal(); renderStoreBadge();
        if (r && r.conflict) showConflict(r.conflict);
        else toast("已连接，之后每次改动静默自动保存");
      } catch (e) {
        if (!e || e.name !== "AbortError") toast("连接失败：" + ((e && e.message) || e));
      }
    };
    $("#fr-no").onclick = function () { ss("askedDir", 1); closeModal(); };
  }

  function showConflict(c) {
    var ft = c.fileAt ? new Date(c.fileAt).toLocaleString("zh-CN") : "未知";
    var fa = 0, la = 0;
    try { fa = srsProgressed(c.file && c.file.srs); } catch (e) {}
    try { la = srsProgressed(srsLoad()); } catch (e) {}
    modal('<div class="st"><h3>文件比本地新</h3>' +
      '<div class="hint">磁盘上的 <code>study.json</code> 更新时间：<b>' + esc(ft) + "</b><br>" +
      "背诵进度：文件 <b>" + fa + "</b> 张有进度 · 浏览器 <b>" + la + "</b> 张有进度。<br>" +
      "选<b>合并两边</b>最安全：谁更全就留谁，不会把进度洗掉。</div>" +
      '<div class="vw-f wrap"><button class="mini primary" id="cf-merge">合并两边（推荐）</button>' +
      '<button class="mini" id="cf-file">只用文件</button>' +
      '<button class="mini" id="cf-local">只用浏览器</button></div></div>');
    $("#cf-merge").onclick = async function () {
      try { ST.adoptMerged(c.file); } catch (e) { toast("合并失败：" + ((e && e.message) || e)); return; }
      await ST.writeNow();
      toast("已合并，正在刷新");
      setTimeout(function () { location.reload(); }, 400);
    };
    $("#cf-file").onclick = function () {
      try { ST.adopt(c.file); } catch (e) { toast("文件读不了：" + e.message); return; }
      toast("已载入，正在刷新");
      setTimeout(function () { location.reload(); }, 400);
    };
    $("#cf-local").onclick = function () { closeModal(); ST.writeNow(); toast("已用本地数据覆盖文件"); };
  }

  /* ---------------- 导入 Word 标注 ---------------- */
  var impData = null;

  function findVocab(term) {
    var k = lemma(term);
    return S.vocab.filter(function (v) { return lemma(v.headword) === k; })[0] || null;
  }
  function longKey(t) {
    return String(t || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 120);
  }
  function findLong(b) {
    var k = longKey(b.en || b.chunks.map(function (c) { return c.zh; }).join(""));
    if (!k) return null;
    return S.longs.filter(function (l) { return longKey(l.text) === k || longKey(l.text).slice(0, 80) === k.slice(0, 80); })[0] || null;
  }
  function locateTerm(term) {
    var q = term.toLowerCase();
    var found = null;
    S.paper.sections.forEach(function (s) {
      s.texts.forEach(function (h) {
        (h.paragraphs || []).forEach(function (p) {
          if (found) return;
          var i = String(p.en).toLowerCase().indexOf(q);
          if (i >= 0) found = { paraId: p.id, start: i, end: i + q.length };
        });
      });
    });
    return found;
  }

  async function onAnnotFile(file) {
    try {
      var bytes = new Uint8Array(await file.arrayBuffer());
      var dir = KY.docx._zip.readDirectory(bytes);
      var ent = dir["word/document.xml"];
      if (!ent) throw new Error("不是 docx（缺 word/document.xml）");
      var xml = new TextDecoder().decode(await KY.docx._zip.entryData(bytes, ent));
      var res = KY.annot.extract(xml);
      if (!res.words.length && !res.blocks.length) { toast("没找到黄色高亮或长难句"); return; }

      res.words.forEach(function (w) {
        var rec = wbGet(w.term);
        if (!w.zh && rec && rec.gloss) w.zh = String(rec.gloss).replace(/…$/, "");
        w.cefr = rec ? rec.cefr : "";
        w.freq = rec ? rec.freq : 0;
        w.dup = !!findVocab(w.term);
        w.on = !w.dup && !!w.zh;
      });
      res.blocks.forEach(function (b) {
        b.dup = !!findLong(b);
        b.on = !b.dup;
      });
      impData = res;
      $("#imp-file").textContent = file.name + " · 段 " + res.stats.paragraphs;
      $("#imp").hidden = false;
      document.body.classList.add("locked");
      renderImp();
    } catch (e) {
      toast("解析失败：" + ((e && e.message) || e));
    }
  }

  function renderImp() {
    if (!impData) return;
    var ws = impData.words, bs = impData.blocks;
    var html = "";
    html += '<div class="imp-col"><div class="imp-h">单词 <b>' + ws.filter(function (x) { return x.on; }).length +
      "</b>/" + ws.length + "</div>";
    ws.forEach(function (w, i) {
      var conf = w.zh ? "hi" : (w.term.split(" ").length === 1 ? "mid" : "lo");
      html += '<label class="iw' + (w.dup ? " dup" : "") + '">' +
        '<input type="checkbox" data-iw="' + i + '"' + (w.on ? " checked" : "") + ">" +
        '<b title="' + esc(w.term) + '">' + esc(w.term) + "</b>" +
        '<input class="wg" data-g="' + i + '" value="' + esc(w.zh || "") + '" placeholder="补释义">' +
        '<i class="cf ' + conf + '">' + (w.dup ? "已有" : conf === "hi" ? "高" : conf === "mid" ? "中" : "低") + "</i>" +
        "</label>";
    });
    html += "</div>";
    html += '<div class="imp-col"><div class="imp-h">长难句 <b>' + bs.filter(function (x) { return x.on; }).length +
      "</b>/" + bs.length + "</div>";
    if (!bs.length) html += '<div class="imp-empty">没识别到切块卡</div>';
    bs.forEach(function (b, i) {
      html += '<label class="ib' + (b.dup ? " dup" : "") + '">' +
        '<input type="checkbox" data-ib="' + i + '"' + (b.on ? " checked" : "") + ">" +
        '<div class="ibx"><div class="ibe">' + esc((b.en || "").replace(/\n/g, " ").slice(0, 120)) +
          ((b.en || "").length > 120 ? "…" : "") + "</div>" +
        '<div class="ibm">' + b.chunks.length + " 块" + (b.translation ? " · 有译文" : " · 缺译文") +
        (b.dup ? " · 已存在" : "") + "</div></div></label>";
    });
    html += "</div>";
    $("#imp-body").innerHTML = html;
    var nw = ws.filter(function (x) { return x.on; }).length, nb = bs.filter(function (x) { return x.on; }).length;
    $("#imp-go").textContent = "导入 " + nw + " 词 + " + nb + " 卡";
    $("#imp-go").disabled = !(nw + nb);
  }

  function closeImp() {
    $("#imp").hidden = true;
    document.body.classList.remove("locked");
    impData = null;
  }

  function doImport() {
    if (!impData) return;
    var nw = 0, nb = 0, dup = 0;
    impData.words.forEach(function (w) {
      if (!w.on) return;
      if (findVocab(w.term)) { dup++; return; }
      var pos = locateTerm(w.term);
      S.vocab.push({
        id: "v" + Date.now() + "_" + nw, headword: w.term,
        paraId: pos ? pos.paraId : "", start: pos ? pos.start : 0, end: pos ? pos.end : 0,
        gloss: [{ zh: w.zh || "（待补释义）" }], cefr: w.cefr || "", freq: w.freq || 0,
        url: wordURL(w.term), source: "docx", verified: true,
        at: new Date().toISOString(), example: pos ? sentenceAt(pos.paraId, pos.start) : "", located: !!pos
      });
      SRS.ensure(srsLoad(), {
        w: w.term, g: w.zh || "", cefr: w.cefr, freq: w.freq, url: wordURL(w.term), src: "docx",
        ex: pos ? sentenceAt(pos.paraId, pos.start) : "",
        exSrc: pos ? paraLabel(S.paper, S.paper.id, pos.paraId) : ""
      });
      nw++;
    });
    impData.blocks.forEach(function (b) {
      if (!b.on) return;
      if (findLong(b)) { dup++; return; }
      S.longs.push({
        id: "l" + Date.now() + "_" + nb,
        paraId: "", text: b.en || b.chunks.map(function (c) { return c.zh; }).join(" "),
        chunks: b.chunks, translation: b.translation || "", verified: true,
        at: new Date().toISOString(), source: "docx"
      });
      nb++;
    });
    srsSave(); save(); closeImp(); render(); srsImport();
    toast("导入完成：词条 " + nw + " 个、长难句 " + nb + " 张" + (dup ? "；跳过重复 " + dup : ""));
  }

  /* 把长难句卡里的意群行按句号拼回若干整句 */
  function sentencesOf(src) {
    var lines = String(src).split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
    var out = [], cur = [];
    lines.forEach(function (ln) {
      cur.push(ln);
      if (/[.!?]["')\]]?$/.test(ln)) { out.push(cur.join(" ")); cur = []; }
    });
    if (cur.length) out.push(cur.join(" "));
    return out;
  }

  /* 在原文里定位：每句用前 45 字做锚，末段词做收尾；容忍原文拼写不完整 */
  function locateLong(l) {
    var src = String(l.en || l.text || "");
    var sents = sentencesOf(src);
    var spans = [];
    sents.forEach(function (sent) {
      var probe = sent.replace(/\s+/g, " ").slice(0, 45);
      var tail = sent.replace(/\s+/g, " ").slice(-40);
      var hit = null;
      S.paper.sections.forEach(function (sec) {
        sec.texts.forEach(function (h) {
          (h.paragraphs || []).forEach(function (p) {
            if (hit) return;
            var low = String(p.en).toLowerCase();
            var i = low.indexOf(probe.toLowerCase());
            if (i < 0) return;
            var end = i + probe.length;
            var j = tail.length > 10 ? low.indexOf(tail.toLowerCase(), i) : -1;
            if (j >= 0) end = j + tail.length;
            hit = { paraId: p.id, start: i, end: end };
          });
        });
      });
      if (hit && !spans.some(function (x) { return x.paraId === hit.paraId && x.start === hit.start; })) spans.push(hit);
    });
    return spans;
  }

  function fixLongLocations() {
    var changed = 0;
    S.longs.forEach(function (l) {
      if (l.spans && l.spans.length) return;
      var spans = locateLong(l);
      if (spans.length) {
        l.spans = spans;
        l.paraId = spans[0].paraId; l.start = spans[0].start; l.end = spans[0].end;
        changed++;
      }
    });
    return changed;
  }

  /* ---------------- 内置种子（一次性导入的结果） ---------------- */
  function applySeedOnce() {
    var SEED = (PAPERS[curPid] && PAPERS[curPid].seed) || null;
    if (!SEED) return 0;
    var v = SEED.v || 1;
    if ((S.seedV || 0) >= v) return 0;      // 同一版种子只应用一次；升级种子会自动补差集
    var n = 0, nz = 0;
    (SEED.vocab || []).forEach(function (w) {
      var zh = w.z, rec = wbGet(w.t);
      if (!zh && rec && rec.gloss) zh = String(rec.gloss).replace(/…$/, "");
      if (!zh) return;
      if (findVocab(w.t)) return;
      var pos = locateTerm(w.t);
      S.vocab.push({
        id: "v_seed_" + n, headword: w.t,
        paraId: pos ? pos.paraId : "", start: pos ? pos.start : 0, end: pos ? pos.end : 0,
        gloss: [{ zh: zh }], cefr: rec ? rec.cefr : "", freq: rec ? rec.freq : 0,
        url: wordURL(w.t), source: "docx", verified: true,
        at: new Date().toISOString(), example: pos ? sentenceAt(pos.paraId, pos.start) : "", located: !!pos
      });
      SRS.ensure(srsLoad(), {
        w: w.t, g: zh, cefr: rec ? rec.cefr : "", freq: rec ? rec.freq : 0, url: wordURL(w.t), src: "docx",
        ex: pos ? sentenceAt(pos.paraId, pos.start) : "",
        exSrc: pos ? paraLabel(S.paper, S.paper.id, pos.paraId) : ""
      });
      n++;
    });
    (SEED.longs || []).forEach(function (b, i) {
      var text = b.en || b.chunks.map(function (c) { return c.zh; }).join(" ");
      var old = findLong({ en: text, chunks: b.chunks });
      if (old) {                       // 同一句：用新种子覆盖解析内容（版本升级时）
        old.text = text; old.en = b.en; old.chunks = b.chunks;
        old.translation = b.translation || old.translation || "";
        var ops = locateLong(old);
        if (ops.length) { old.spans = ops; old.paraId = ops[0].paraId; old.start = ops[0].start; old.end = ops[0].end; }
        return;
      }
      var pos = locateLong({ en: text, chunks: b.chunks });
      S.longs.push({
        id: "l_seed_" + i, spans: pos, paraId: pos.length ? pos[0].paraId : "", start: pos.length ? pos[0].start : 0, end: pos.length ? pos[0].end : 0,
        text: text, en: b.en, chunks: b.chunks, translation: b.translation || "", verified: true,
        at: new Date().toISOString(), source: "docx"
      });
      nz++;
    });
    S.seedApplied = 1;
    S.seedV = v;
    srsSave(); save();
    return n + nz;
  }

  /* ---------------- AI ---------------- */
  function apiURL() {
    var b = (S.settings.baseUrl || "https://api.deepseek.com").replace(/\/+$/, "");
    return b + "/chat/completions";
  }
  async function aiCall(model, system, user, json) {
    if (!S.settings.apiKey) throw new Error("没配置 API Key（右上角 ⚙）");
    var payload = JSON.stringify({
      model: model, temperature: 0.2,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: json ? { type: "json_object" } : undefined
    });
    var host = (S.settings.baseUrl || "https://api.deepseek.com").replace(/\/+$/, "");
    var lastErr = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timer = 0;
      if (ctrl) timer = setTimeout(function () { ctrl.abort(); }, 120000);
      try {
        var res = await fetch(apiURL(), {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.settings.apiKey },
          body: payload,
          signal: ctrl ? ctrl.signal : undefined
        });
        if (timer) clearTimeout(timer);
        if (!res.ok) {
          var detail = (await res.text()).slice(0, 120);
          // 5xx 是服务端临时故障，允许重试一次
          if (res.status >= 500 && attempt === 0) { lastErr = new Error("API " + res.status + " " + detail); continue; }
          throw new Error("API " + res.status + " " + detail);
        }
        var data = await res.json();
        return (data.choices && data.choices[0] && data.choices[0].message.content) || "";
      } catch (e) {
        if (timer) clearTimeout(timer);
        var msg = String((e && e.message) || e);
        var isTimeout = e && (e.name === "AbortError" || /aborted|timeout/i.test(msg));
        var isNet = e && (e.name === "TypeError") || /Failed to fetch|NetworkError|Load failed/i.test(msg);
        if (isTimeout) {
          lastErr = new Error("请求超时（120 秒无响应）。" + model + " 较慢，可重试或改用 deepseek-chat");
        } else if (isNet) {
          lastErr = new Error("连不上 " + host + "（网络被拦，不是 Key 的问题）。去设置点「测试连接」看详情");
        } else {
          if (/^API 4\d\d/.test(msg)) throw e;   // 4xx 重试无意义
          lastErr = e;
        }
        if (attempt === 0) continue;
        throw lastErr;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw lastErr || new Error("未知错误");
  }

  /* 设置面板里的「测试连接」：直接用输入框当前值发一次最小请求 */
  async function testAI() {
    var key = ($("#st-key") && $("#st-key").value.trim()) || "";
    var url = (($("#st-url") && $("#st-url").value.trim()) || "https://api.deepseek.com").replace(/\/+$/, "") + "/chat/completions";
    var mw = ($("#st-mw") && $("#st-mw").value.trim()) || "deepseek-chat";
    var box = $("#st-test-out"), btn = $("#st-test");
    if (!key) { if (box) box.textContent = "✗ 还没填 API Key"; return; }
    if (btn) { btn.disabled = true; btn.textContent = "测试中…"; }
    if (box) box.textContent = "正在请求 " + url + " …";
    var t0 = Date.now();
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : 0;
    try {
      var res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({ model: mw, messages: [{ role: "user", content: "回复：正常" }], max_tokens: 10 }),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (timer) clearTimeout(timer);
      var txt = await res.text();
      if (box) box.textContent = res.ok
        ? "✓ 成功 " + res.status + " · " + (Date.now() - t0) + "ms · 模型 " + mw
        : "✗ HTTP " + res.status + "：" + txt.slice(0, 160);
    } catch (e) {
      if (timer) clearTimeout(timer);
      var em = String((e && e.message) || e);
      if (box) box.textContent = /aborted|timeout/i.test(em)
        ? "✗ 30 秒超时：能连但没返回，检查网络质量"
        : "✗ 连不上（" + em + "）—— 请求没到服务器：代理/梯子掉线，或浏览器禁止此页面联网";
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "测试连接"; }
    }
  }
  function parseJSON(txt) {
    var t = String(txt).replace(/```json|```/g, "").trim();
    var i = t.indexOf("{"), j = t.lastIndexOf("}");
    if (i >= 0 && j > i) t = t.slice(i, j + 1);
    return JSON.parse(t);
  }

  async function aiWord(word, ctx) {
    try {
      var g = await aiDefine(word, ctx);
      var el = $("#vw-gloss") || $("#pop-gloss"); if (el) el.value = g;
      aiWordStore(word, g);
      toast("AI 已生成，确认后保存");
    } catch (e) { toast("AI 失败：" + e.message); }
  }

  async function aiLong(sent, mode) {
    var sys = "你是考研英语二长难句解析器。只输出 JSON，不要解释，不要 markdown。";
    var usr = "把这句话按意群切块，逐块给成分与中文，并给整句翻译。\n句子：" + sent +
      '\n输出格式：{"chunks":[{"en":"原文块","zh":"该块中译","role":"成分，如 主语从句/谓语/宾语/现在分词伴随状语"}],"translation":"整句翻译"}' +
      '\n要求：块要按原文顺序切分，合起来正好是原句；role 用中文语法术语，简明。';
    if (mode === "manual") {
      $("#lw-out").innerHTML = '<div class="lf">① 复制下面提示词到任意模型 → ② 把返回的 JSON 粘回来</div>' +
        '<textarea class="paste" id="lw-prompt">' + esc(sys + "\n\n" + usr) + "</textarea>" +
        '<textarea class="paste" id="lw-reply" placeholder="粘贴模型返回的 JSON"></textarea>' +
        '<button class="mini primary" id="lw-parse">解析并入库</button>';
      $("#lw-parse").onclick = function () {
        try {
          var o = parseJSON($("#lw-reply").value);
          window.__longPending.card = { chunks: o.chunks, translation: o.translation, verified: false };
          $("#lw-out").innerHTML = longCardHTML(window.__longPending.card);
          bindCopy();
        } catch (e) { toast("JSON 解析失败：" + e.message); }
      };
      return;
    }
    $("#lw-out").innerHTML = '<div class="lw-tag">生成中…</div>';
    try {
      var txt = await aiCall(S.settings.modelLong, sys, usr, true);
      var o = parseJSON(txt);
      window.__longPending.card = { chunks: o.chunks, translation: o.translation, verified: false };
      $("#lw-out").innerHTML = longCardHTML(window.__longPending.card);
      bindCopy();
    } catch (e) {
      $("#lw-out").innerHTML = '<div class="lw-tag bad">AI 失败：' + esc(e.message) +
        '</div><div class="hint">file:// 直连可能被浏览器拦截（CORS）。可点「手动粘贴」走离线通道。</div>';
    }
  }
  function bindCopy() {
    var b = $("#lw-copy");
    if (b) b.onclick = function () {
      copyText($(".longtxt").textContent).then(function (ok) { toast(ok ? "已复制，可直接粘到 Word" : "复制失败，请手动选中"); });
    };
  }

  /* ---------------- 设置 ---------------- */
  function openSettings() {
    var st = (S && S.settings) || settings(), tt = st.tts || TTS_DEF;
    var ttsApi = window.KY && window.KY.tts;
    var K = window.KY && window.KY.keys;
    var kkHtml = "";
    if (K) {
      var cur = keysMap(), byScope = {};
      K.list.forEach(function (a) { (byScope[a.scope] = byScope[a.scope] || []).push(a); });
      K.scopes.forEach(function (sc) {
        kkHtml += '<div class="kk-sub">' + esc(sc.name) + "</div>";
        (byScope[sc.id] || []).forEach(function (a) {
          var v = cur[a.id] || "";
          kkHtml += '<div class="kk-row"><span class="kk-lb">' + esc(a.label) +
            (a.note ? '<i>' + esc(a.note) + "</i>" : "") + "</span>" +
            '<input class="kk-in" data-act="' + esc(a.id) + '" data-k="' + esc(v) +
            '" readonly value="' + esc(K.label(v)) + '"></div>';
        });
      });
    }
    var vs = ttsApi ? ttsApi.voices() : [];
    var dg = ttsApi ? ttsApi.diag() : { count: 0, en: 0, voice: "无", supported: false };
    var voiceOpts = '<option value="">自动（优先本地英语音色）</option>' + vs.map(function (v) {
      return '<option value="' + esc(v.uri) + '"' + (tt.voice === v.uri ? " selected" : "") + ">" +
        esc(v.name + " · " + v.lang + (v.local ? "" : " · 在线")) + "</option>";
    }).join("");

    modal('<div class="st"><h3>设置</h3>' +
      '<label class="lf">DeepSeek API Key</label><input id="st-key" type="password" value="' + esc(st.apiKey) + '" placeholder="sk-...">' +
      '<label class="lf">Base URL</label><input id="st-url" value="' + esc(st.baseUrl) + '">' +
      '<label class="lf">长难句模型</label><input id="st-ml" value="' + esc(st.modelLong) + '">' +
      '<label class="lf">单词模型</label><input id="st-mw" value="' + esc(st.modelWord) + '">' +
      '<div class="hint">Key 只存在本机 localStorage，导出备份不会包含它。若直连被浏览器拦（CORS），用「手动粘贴」通道。</div>' +
      '<div style="display:flex;gap:8px;align-items:center;margin:8px 0 2px">' +
        '<button class="mini" id="st-test" style="flex:0 0 auto">测试连接</button>' +
        '<span id="st-test-out" style="font-size:12px;line-height:1.4;opacity:.85;word-break:break-all"></span>' +
      '</div>' +

      '<div class="st-sep"></div>' +
      '<div class="st-h">朗读</div>' +
      '<label class="ck"><input type="checkbox" id="tt-auto"' + (tt.auto !== false ? " checked" : "") + '> 背单词时自动朗读</label>' +
      '<div class="tts-grid">' +
        '<label class="ck"><input type="checkbox" id="tt-before"' + (tt.before !== false ? " checked" : "") + '> 展开前（看到单词）</label>' +
        '<label class="ck"><input type="checkbox" id="tt-after"' + (tt.after !== false ? " checked" : "") + '> 展开后（看到释义）</label>' +
      '</div>' +
      '<div class="tts-row"><span>每次重复</span>' +
        '<button class="mini" id="tt-minus">−</button><b id="tt-times">' + ttsTimes() + "</b>" +
        '<button class="mini" id="tt-plus">+</button><span class="dim">遍（1–5）</span></div>' +
      '<div class="tts-row"><span>语速</span>' +
        '<input id="tt-rate" type="range" min="0.6" max="1.2" step="0.05" value="' + (+tt.rate || 0.9) + '">' +
        '<b id="tt-rate-v">' + (+tt.rate || 0.9).toFixed(2) + "</b></div>" +
      '<label class="lf">音色</label><select id="tt-voice">' + voiceOpts + "</select>" +
      '<div class="tts-diag">' +
        (dg.supported ? "检测到 <b>" + dg.count + "</b> 个音色（英语 " + dg.en + " 个）· 默认用 <b>" + esc(dg.voice) + "</b>"
                      : "这个浏览器不支持发音，需要 Chrome 或 Edge") +
        (dg.mode === "audio" ? ' · <b>系统语音不可用，已自动改用在线发音</b>' : "") +
        (dg.lastError ? ' · 上次错误：<b class="bad">' + esc(dg.lastError) + "</b>" : "") +
        '　<button class="mini" id="tt-test">试听 review</button>' +
      "</div>" +

      '<div class="st-sep"></div>' +
      '<div class="st-h">快捷键' +
        '<button class="mini" id="kk-check" style="margin-left:10px">检查冲突</button>' +
        '<button class="mini" id="kk-reset" style="margin-left:6px">恢复默认</button></div>' +
      '<div class="kk-msg" id="kk-msg">点输入框后按下新组合键（Esc 取消录制）；单键建议只用在背单词里</div>' +
      kkHtml +

      '<div class="vw-f"><button class="mini primary" id="st-save">保存</button><button class="mini" data-close="1">取消</button></div>' +
      '<div class="hint">数据文件、备份、导入导出都在顶栏【数据】里。' +
      '<button class="mini" id="st-annot" style="margin-left:6px">再导入一次 Word 标注</button>' +
      '<br>（2026 卷的标注已经内置好了，这个按钮只在换了带标注的新 docx 时才用）</div></div>');

    /* 次数 / 语速 / 试听 */
    function timesBox() { return Math.max(1, Math.min(5, parseInt($("#tt-times").textContent, 10) || 2)); }
    function setTimes(n) { $("#tt-times").textContent = Math.max(1, Math.min(5, n)); }
    $("#tt-minus").onclick = function () { setTimes(timesBox() - 1); };
    $("#tt-plus").onclick = function () { setTimes(timesBox() + 1); };
    $("#tt-rate").oninput = function () { $("#tt-rate-v").textContent = (+this.value).toFixed(2); };
    $("#tt-test").onclick = function () {
      if (!ttsApi) { toast("这个浏览器不支持发音"); return; }
      ttsApi.say("review", {
        times: timesBox(), gap: 300, rate: +$("#tt-rate").value, voice: $("#tt-voice").value,
        onError: function (err) {
          toast(err === "timeout" ? "没听到声音：检查系统音量/输出设备，或换个音色"
                : err === "not-allowed" ? "浏览器拦了发音：点一下页面再来"
                : "发音失败（" + err + "）");
        }
      });
    };
    /* ---- 快捷键录制 / 校验 ---- */
    var capturing = null;
    function kkCollect() {
      var m = {};
      $$(".kk-in").forEach(function (inp) { m[inp.dataset.act] = inp.dataset.k || ""; });
      return m;
    }
    function kkValidate() {
      if (!K) return true;
      var map = kkCollect(), errs = [];
      $$(".kk-in").forEach(function (inp) {
        var id = inp.dataset.act, others = {};
        for (var k2 in map) if (k2 !== id) others[k2] = map[k2];
        var err = K.check(id, map[id], others);
        inp.classList.toggle("bad", !!err);
        inp.title = err || "";
        if (err) errs.push(err);
      });
      var msg = $("#kk-msg");
      if (msg) {
        msg.className = "kk-msg" + (errs.length ? " bad" : "");
        msg.textContent = errs.length
          ? ("⚠ " + errs[0] + (errs.length > 1 ? "（共 " + errs.length + " 处）" : ""))
          : "没问题，保存后立即生效";
      }
      return errs.length === 0;
    }
    $$(".kk-in").forEach(function (inp) {
      inp.addEventListener("focus", function () {
        capturing = inp;
        inp.classList.add("rec");
        inp.value = "按下新组合键…";
      });
      inp.addEventListener("blur", function () {
        if (capturing === inp) capturing = null;
        inp.classList.remove("rec");
        inp.value = K ? K.label(inp.dataset.k) : (inp.dataset.k || "");
      });
      inp.addEventListener("keydown", function (e) {
        if (capturing !== inp) return;
        e.preventDefault(); e.stopPropagation();
        if (e.key === "Escape") { capturing = null; inp.blur(); return; }
        if (K.isModOnly(e)) return;
        var k = K.fromEvent(e);
        if (!k) return;
        inp.dataset.k = k;
        capturing = null;
        inp.value = K.label(k);
        inp.classList.remove("rec");
        inp.blur();
        kkValidate();
      });
    });
    if ($("#kk-reset")) $("#kk-reset").onclick = function () {
      if (!K) return;
      var d = K.defaults();
      $$(".kk-in").forEach(function (inp) {
        inp.dataset.k = d[inp.dataset.act] || "";
        inp.value = K.label(inp.dataset.k);
      });
      kkValidate();
    };
    if ($("#kk-check")) $("#kk-check").onclick = function () { kkValidate(); };

    if ($("#st-annot")) $("#st-annot").onclick = function () { $("#afile").click(); };
    if ($("#st-test")) $("#st-test").onclick = function () { testAI(); };

    $("#st-save").onclick = function () {
      if (!kkValidate()) { toast("快捷键有冲突，先改一下再保存"); return; }
      var km = kkCollect(), defs = K ? K.defaults() : {}, kdiff = {};
      for (var kid in km) {
        if (!K) break;
        if (K.norm(km[kid]) !== K.norm(defs[kid] || "")) kdiff[kid] = K.norm(km[kid]);
      }
      var old = (S && S.settings) || {};
      var next = Object.assign({}, old, {
        apiKey: $("#st-key").value.trim(),
        baseUrl: $("#st-url").value.trim() || "https://api.deepseek.com",
        modelLong: $("#st-ml").value.trim() || "deepseek-reasoner",
        modelWord: $("#st-mw").value.trim() || "deepseek-chat",
        tts: {
          auto: $("#tt-auto").checked, before: $("#tt-before").checked, after: $("#tt-after").checked,
          times: timesBox(), rate: +$("#tt-rate").value || 0.9, voice: $("#tt-voice").value
        },
        keys: kdiff
      });
      if (S) S.settings = next;
      ss("settings", next);
      keysReload();
      if (window.KY.store) window.KY.store.syncSettings(next);
      closeModal(); toast("已保存");
    };
  }

  /* ---------------- 导出 ---------------- */
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportJSON() {
    var books = {};
    ["hf", "ky"].forEach(function (b) {
      var st = bookStore(b);
      if (Object.keys(st.cards).length) books[b] = st;
    });
    var pack = { paper: S.paper, marks: S.marks, answers: S.answers, vocab: S.vocab, longs: S.longs, rounds: S.rounds, elapsed: S.elapsed, srs: srsLoad(), books: books };
    download("英语二复盘备份-" + S.paper.id + ".json", JSON.stringify(pack));
    toast("已导出备份");
  }
  function copyList() {
    if (!S.vocab.length) { toast("还没有标生词"); return; }
    var seen = {}, out = [];
    S.vocab.forEach(function (v) {
      var k = lemma(v.headword); if (seen[k]) return; seen[k] = 1;
      out.push(v.headword + " = " + (v.gloss || []).map(function (g) { return g.zh + (g.tag ? "（" + g.tag + "）" : ""); }).join("；") + "；");
    });
    var st = stats();
    var head = "单词去重后共 " + st.words + " 个，长难句 " + st.longs + " 道，总知识点 " + (st.words + st.longs) + " 个\n";
    var txt = head + "打卡清单：" + out.join(" ");
    copyText(txt).then(function (ok) {
      if (ok) toast("打卡清单已复制");
      else modal('<div class="st"><h3>打卡清单（手动复制）</h3><textarea class="paste" style="height:240px">' + esc(txt) + "</textarea></div>");
    });
  }
  function exportDoc() {
    /* 踩坑：document 级标签（html / head / body 的起止）直接写进 <script> 里，
       会让浏览器把脚本提前截断，整段 app.js 报 “Invalid or unexpected token”，
       页面看起来正常但所有交互全失效。必须拆成 "<" + "html>" 的形式拼。 */
    var T = "<";
    var html = T + 'html>' + T + 'head><meta charset="utf-8">' +
      T + 'style>body{font-family:system-ui,"Microsoft YaHei";line-height:1.9;font-size:15px}' +
      "b{background:#fff3a8}.u{border-bottom:1px solid #333}.ls{border-bottom:1px dashed #c60;background:#fffaf0}" +
      T + '/style>' + T + 'body>';
    S.paper.sections.forEach(function (s) {
      html += "<h2>" + esc(s.name) + "</h2>";
      s.texts.forEach(function (h) {
        if (h.title) html += "<h3>" + esc(h.title) + "</h3>";
        paragraphsOf(h).forEach(function (p) {
          var ov = overlays(p.id).sort(function (a, b) { return a.s - b.s; });
          var out = "", cur = 0;
          ov.forEach(function (o) {
            if (o.s < cur) return;
            out += esc(p.en.slice(cur, o.s)) + '<span class="' + (o.cls === "mk-bold" ? "b" : o.cls === "mk-underline" ? "u" : "ls") + '">' + esc(p.en.slice(o.s, o.e)) + "</span>";
            cur = o.e;
          });
          out += esc(p.en.slice(cur));
          html += "<p>" + out + "</p>";
        });
        (h.questions || []).forEach(function (q) {
          var k = AKEY[q.no] || {}, a = S.answers[q.no] || "";
          html += "<p><b style='background:none'>" + q.no + ".</b> " + esc(q.stem) +
            (k.answer ? "　→ 答案 " + k.answer + (a ? "（我选 " + a + "）" : "") : "") + "</p>";
          (q.options || []).forEach(function (o) { html += "<p style='margin-left:2em'>[" + o.key + "] " + esc(o.text) + "</p>"; });
        });
      });
    });
    html += "<h2>生词</h2><p>" + S.vocab.map(function (v) {
      return esc(v.headword) + " = " + (v.gloss || []).map(function (g) { return esc(g.zh); }).join("；");
    }).join("；") + "</p>" + T + "/body>" + T + "/html>";
    download("英语二复习记录.doc", html, "application/msword");
  }

  /* ---------------- 侧栏 ---------------- */
  function sideTab(tab) {
    var body = $(".side-body");
    if (tab === "vo") {
      if (!S.vocab.length) { body.innerHTML = '<div class="empty">还没有生词。复盘模式下选中单词 → 标生词。</div>'; return; }
      body.innerHTML = S.vocab.map(function (v, i) {
        return '<div class="vo-i" data-vocab="' + i + '"><b>' + esc(v.headword) + "</b><span>" +
          (v.gloss || []).map(function (g) { return esc(g.zh); }).join("；") + "</span></div>";
      }).join("");
    } else if (tab === "lo") {
      if (!S.longs.length) { body.innerHTML = '<div class="empty">还没有长难句。复盘模式下选中句子 → 解析这句。</div>'; return; }
      body.innerHTML = S.longs.map(function (l, i) {
        return '<div class="lw-i" data-long="' + i + '"><div class="lw-t">' + esc(l.text.slice(0, 70)) + "…</div><pre class=\"longtxt small\">" +
          esc(longPlainText(l)) + "</pre><div class=\"lw-more\">点开看大图 / 复制</div></div>";
      }).join("");
    }
  }

  /* ---------------- 文件 ---------------- */
  $("#file").addEventListener("change", async function (e) {
    var f = e.target.files[0]; if (!f) return;
    toast("解析中…");
    try {
      var r = await KY.docx.parse(f);
      var paper = KY.buildPaper(r.paragraphs, { id: hid(f.name + r.paragraphs.length + r.paragraphs[0].text.slice(0, 40)), title: f.name.replace(/\.docx$/i, ""), images: r.images });
      var qn = 0; paper.sections.forEach(function (s) { s.texts.forEach(function (h) { qn += (h.questions || []).length; }); });
      if (!qn) { toast("没识别出题目，请检查排版（Text n / 21. / [ A ]）"); return; }
      loadKey(hid(f.name + r.paragraphs.length));   // 该卷无内置答案库，AKEY 为空
      S = newSession(paper); S.settings = settings();
      if (DASH) DASH.clearHistory();
      save(); render();
      toast("已载入：" + qn + " 题 / " + paper.sections.length + " 个大题（无答案库，可做题不能判分）");
    } catch (err) { console.error(err); toast("解析失败：" + err.message); }
    e.target.value = "";
  });

  var afile = $("#afile");
  if (afile) afile.addEventListener("change", async function (e) {
    var f = e.target.files[0]; if (!f) return;
    await onAnnotFile(f);
    e.target.value = "";
  });
  var jfile = $("#jfile");
  if (jfile) jfile.addEventListener("change", async function (e) {
    var f = e.target.files[0]; if (!f) return;
    try {
      await ST.adoptFromFile(f);
      toast("已导入，正在刷新");
      setTimeout(function () { location.reload(); }, 400);
    } catch (err) { toast("导入失败：" + err.message); }
    e.target.value = "";
  });

  function hid(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return "p" + (h >>> 0).toString(36);
  }

  /* ---------------- 启动 ---------------- */
  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function loadKey(pid) {
    AKEY = indexAnswerKey(ANSWERKEYS[pid] || {});
    LZ = LAZY[pid] || null;
    curPid = pid;
  }

  function initDash() {
    if (!window.KY || !KY.dash || DASH) return;
    DASH = KY.dash.init({
      getPaper: function () { return $("#paper"); },
      getInk: function () { if (!S.ink) S.ink = []; return S.ink; },
      setInk: function (v) { S.ink = v; },
      save: save,
      toast: toast,
      wordAtPoint: wordAtPoint,
      onTool: function (t) {
        document.body.classList.toggle("ink-tool", t === "pen" || t === "eraser");
      }
    });
    /* 选中一段文字后点仪表盘的 B / U：直接给选区加粗 / 划线（点单词则走另一条路径） */
    var el = document.getElementById("dash");
    if (!el) return;
    el.addEventListener("mousedown", function (e) {
      if (e.target.closest && (e.target.closest('[data-dash="drag"]') || e.target.closest('input[type="range"]'))) return;
      e.preventDefault();     /* 保住选区，否则点按钮的瞬间选区就被清了 */
    });
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-dash]");
      if (!b) return;
      var act = b.dataset.dash;
      if (act !== "tool:bold" && act !== "tool:ul") return;
      var info = selInfo();
      if (!info) return;
      addMark(info, act === "tool:bold" ? "bold" : "underline");
      lastSel = null;
    });
  }

  async function boot() {
    /* 启动先体检浏览器缓存：旧版留下的几十份整份快照会把配额占满，
       导致此后的每次保存都写不进去（就是"一直显示内存满"的那个） */
    var freed0 = 0;
    try { freed0 = compactLocal(false); } catch (e) {}
    mergeImports(ls("imp", {}));
    loadKey(D.defaultPaper || Object.keys(PAPERS)[0] || "2026-english-two");
    WB = indexWordbank(D.wordbank);
    PAPER_WORDS = new Set((D.paperWords || []).map(function (w) { return String(w).toLowerCase(); }));
    T46 = D.t46 || [];

    renderStoreBadge();
    var sres = null;
    if (ST) {
      try { sres = await ST.init(); } catch (e) {}
    }

    var saved = listPapers();
    if (saved.length) {
      var p = saved[0];
      S = newSession(p.paper);
      ["marks", "annots", "answers", "ansAt", "etags", "vocab", "longs", "rounds", "elapsed", "wordHi", "reviewRound", "scope", "navOpen", "seedApplied", "seedV", "ink"].forEach(function (k) {
        if (p[k] != null) S[k] = p[k];
      });
      if (!S.scope) S.scope = "all";
      if (!S.navOpen) S.navOpen = {};
      S.mode = p.mode || (p.rounds && p.rounds.length ? "check" : "do");
      /* 懒笔记解析必须对齐当前打开的那套卷，否则段译/题译会错位或缺失 */
      if (S.paper && S.paper.id) loadKey(S.paper.id);
    } else if (PAPERS[curPid] && PAPERS[curPid].docxB64) {
      var r = await KY.docx.parseBytes(b64ToBytes(PAPERS[curPid].docxB64));
      var paper = KY.buildPaper(r.paragraphs, { id: curPid, title: PAPERS[curPid].title || curPid, images: r.images });
      S = newSession(paper);
      save();
    } else {
      document.body.innerHTML = '<div class="empty">没有数据：请上传一份 docx</div>';
      return;
    }
    S.settings = settings();
    S.drafts = ls("draft:" + S.paper.id, {});
    /* 必须在任何 srsSave 之前取水位快照，否则会被 srsImport 的保存盖掉 */
    var bootGuard = null;
    try { bootGuard = srsGuardCheck(); } catch (e) {}
    applySeedOnce();       // 首次打开就把"我替你导入"的词与长难句放进生词本
    if (fixLongLocations()) save();   // 老数据补上原文定位
    srsImport();           // 已标注生词并入卡片库，侧栏/角标才有数
    initDash();
    render();
    window.__booted = true;
    if (freed0 > 300000) toast("已清理浏览器缓存 " + Math.round(freed0 / 10000) + " 万字符（学习数据未动）");
    /* 存储体检：供排查/验收用，只读 */
    window.__KY_STORAGE__ = function () {
      var u = lsUsage();
      return { chars: u.chars, limit: 5000000, top: u.items.slice(0, 12) };
    };
    /* 调试/验收钩子：不参与业务，只读访问内部状态 */
    window.__KY_DEBUG__ = {
      session: function () { return S; },
      dash: function () { return DASH; },
      locinfo: function () { return LOCINFO; },
      locs: function () { return LOCS; },
      syns: function () { return SYNS; },
      locate: function (no) { locGo(no); },
      cmp: function () { return { no: CMP.no, key: CMP.key, open: cmpIsOpen(), spans: CMP.spans.slice() }; }
    };
    bindDraft();
    document.addEventListener("change", function (e) {
      if (e.target && e.target.id === "scope") setScope(e.target.value);
      var t = e.target;
      if (!t || !t.dataset) return;
      if (t.dataset.iw != null && impData) { impData.words[+t.dataset.iw].on = t.checked; renderImp(); }
      if (t.dataset.ib != null && impData) { impData.blocks[+t.dataset.ib].on = t.checked; renderImp(); }
    });
    document.addEventListener("input", function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.g != null && impData) impData.words[+t.dataset.g].zh = t.value;
      if (t && t.dataset && t.dataset.an && t.dataset.an.indexOf("edit:") === 0) annotInput(t);
      if (t && t.dataset && t.dataset.note) {
        noteSet(t.dataset.note, t.value);
        var box = t.closest(".note-box"); var st = box && box.querySelector(".nt .st");
        if (st) { st.classList.add("on"); clearTimeout(st.__t); st.__t = setTimeout(function () { st.classList.remove("on"); }, 1000); }
      }
    });
    if (sres && sres.conflict) setTimeout(function () { showConflict(sres.conflict); }, 400);
    if (ST) {
      ST.on(function (s) { renderStoreBadge(); renderStoreBar(); });
      renderStoreBar();
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) ST.writeNow();     // 切走/锁屏时立刻落盘，不等防抖
      });
      if (typeof window.addEventListener === "function") {
        window.addEventListener("pagehide", function () { ST.writeNow(); });
      }
      /* 曾经连过目录、但这次拿不到写权限：必须显式告警，不能只靠一个小圆点 */
      var s0 = ST.getStatus();
      if (s0.supported && s0.mode === "need-permission") {
        setTimeout(function () { warnNoPermission(); }, 600);
      } else if (!ls("askedDir", 0) && s0.supported && s0.mode !== "dir") {
        setTimeout(firstRunStorage, 900);
      }
      /* 进度骤降守卫：比上次记录的少，就找备份问要不要恢复 */
      setTimeout(function () {
        var r = bootGuard || (function () { try { return srsGuardCheck(); } catch (e) { return null; } })();
        if (r) showGuardRecover(r);
      }, 1200);
    }
  }

  function bindDraft() {
    document.addEventListener("input", function (e) {
      var t = e.target.closest(".draft");
      if (!t) return;
      S.drafts[t.dataset.task] = t.value;
      ss("draft:" + S.paper.id, S.drafts);
    });
  }

  /* 作文模块要复用的能力：全词库查词 + 词卡浮层（Key 没配时它会自己降级） */
  window.KY = window.KY || {};
  window.KY.dict = {
    lookup: lookupWord,
    pop: openWordPop,
    close: closePop,
    card: openWord
  };

  /* 词根模块 / 背诵中心要复用的能力（roots.js 不复制第二套查词、加词逻辑） */
  window.KY.app = {
    addToSRS: function (w) { addWordToSRS(w); },
    inBook: function (w) {
      var k = String(w || "").toLowerCase();
      return !!(srsLoad().cards[k] || srsLoad().cards[lemma(k)]);
    },
    pop: function (w, el) {
      var r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      openWordPop({ text: w, ctx: "", paraId: "", start: 0, end: 0, rect: r },
        r ? r.left : 100, r ? r.bottom : 100, r, { top: true });
    },
    say: function (w) { srsSay(w, null, true); },
    panelClosed: function (name) { renderHeader(); if (memoReturn) { memoReturn = false; openMemo(); } },
    openSRS: openSRS, openSyn: openSyn
  };

  var booted = false;
  function bootOnce() {
    if (booted) return;
    booted = true;
    /* 云端部署时 cloud-sync.js 会挂一个 Gate：先把远端进度合并进本地，再启动 */
    var g = window.__KY_GATE__;
    if (g && typeof g.then === "function") g.then(boot, boot);
    else boot();
  }
  document.addEventListener("DOMContentLoaded", bootOnce);
  if (document.readyState !== "loading") bootOnce();
})();
