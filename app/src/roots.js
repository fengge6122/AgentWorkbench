/* roots.js —— 词根学习 / 背诵（60 个词根 + 325 个例词）
 *
 * 数据来自 __KY__.roots（tools/import_roots.py 生成的 app/data/roots.json），
 * 进度单独存 localStorage ky2:roots，不跟单词的 ky2:srs 混：
 *   - 词根卡 key = "r:r01"，例词卡 key = "w:expose"
 *   - 卡片结构直接复用 KY.srs（FSRS-4.5），只是队列自己排
 *   - 例词卡可关（cfg.exOn），关掉后只背 60 个词根
 */
(function (root) {
  "use strict";

  var KY = root.KY = root.KY || {};
  var D = root.__KY__ || {};
  var DATA = D.roots || { roots: [] };
  var R = DATA.roots || [];
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  };
  var SRS = KY.srs;
  var KEY = "ky2:roots";

  /* ---------- 索引 ---------- */
  var byId = {}, byWord = {};
  R.forEach(function (r) {
    byId[r.id] = r;
    (r.words || []).forEach(function (w) {
      byWord[String(w.w).toLowerCase()] = { word: w, root: r };
    });
  });
  var TOTAL_WORDS = R.reduce(function (n, r) { return n + (r.words || []).length; }, 0);

  /* ---------- 进度存储 ---------- */
  var S = null;
  function ls(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function ss(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function defCfg() { return { newPerDay: 5, revPerDay: 20, exNewPerDay: 10, exOn: true, mix: 1 }; }

  function load() {
    if (S) return S;
    S = ls(KEY, null) || {};
    S.v = S.v || 1;
    S.cards = S.cards || {};
    S.day = S.day || {};
    S.cfg = Object.assign(defCfg(), S.cfg || {});
    return S;
  }
  function save() {
    if (!S) return;
    ss(KEY, S);
    if (KY.store && KY.store.syncRoots) { try { KY.store.syncRoots(S); } catch (e) {} }
  }

  /* ---------- 卡片 ---------- */
  function ckey(kind, id) { return (kind === "ex" ? "w:" : "r:") + id; }

  function rootGloss(r) {
    return (r.meaning || "") + (r.variants && r.variants.length > 1 ? "（" + r.variants.join(" / ") + "）" : "");
  }
  function wordGloss(w) {
    return (w.zh || []).join(" / ");
  }
  function newRootCard(r) {
    var c = SRS.newCard({ w: r.root, g: rootGloss(r), src: "root" });
    c.kind = "root"; c.rid = r.id; c.no = r.no;
    return c;
  }
  function newExCard(w, r) {
    var c = SRS.newCard({ w: w.w, g: wordGloss(w), src: "root-ex" });
    c.kind = "ex"; c.rid = r.id;
    return c;
  }
  function cardOf(kind, id, mk) {
    var st = load(), k = ckey(kind, id), c = st.cards[k];
    if (c) return c;
    if (mk) { c = kind === "ex" ? newExCard(byWord[id].word, byWord[id].root) : newRootCard(byId[id]); st.cards[k] = c; }
    return c;
  }

  /* 已学 / 背诵中 / 未学 */
  function rootState(r) {
    var st = load();
    var nr = st.cards[ckey("root", r.id)];
    var learned = 0, studying = 0;
    (r.words || []).forEach(function (w) {
      var c = st.cards[ckey("ex", String(w.w).toLowerCase())];
      if (!c) return;
      if (c.st === SRS.KNOWN) learned++; else if (c.st === SRS.REVIEW) studying++;
    });
    if (nr && nr.st === SRS.KNOWN) return "known";
    if ((nr && nr.st === SRS.REVIEW) || studying) return "learning";
    if (learned) return "learning";
    return "new";
  }

  /* ---------- 今日计划 ---------- */
  function plan(now) {
    now = now || Date.now();
    var st = load(), cfg = st.cfg, cards = st.cards;
    var due = [], newR = [], newE = [];
    var seenR = {}, seenE = {};

    Object.keys(cards).forEach(function (k) {
      var c = cards[k];
      if (!c || c.st === SRS.KNOWN) return;
      if (c.kind === "ex") seenE[String(c.w).toLowerCase()] = 1; else seenR[c.rid] = 1;
      if (c.st === SRS.REVIEW && c.due != null && c.due <= SRS.endOfDay(now)) due.push(c);
    });
    R.forEach(function (r) { if (!seenR[r.id]) newR.push(r); });
    if (cfg.exOn) {
      R.forEach(function (r) {
        (r.words || []).forEach(function (w) {
          if (!seenE[String(w.w).toLowerCase()]) newE.push({ w: w, r: r });
        });
      });
    }
    due.sort(function (a, b) { return (a.due || 0) - (b.due || 0); });

    var q = [];
    due.slice(0, cfg.revPerDay).forEach(function (c) { q.push({ kind: c.kind || "root", id: c.kind === "ex" ? String(c.w).toLowerCase() : c.rid }); });
    var nr = newR.slice(0, cfg.newPerDay);
    var ne = newE.slice(0, cfg.exNewPerDay);
    nr.forEach(function (r) { q.push({ kind: "root", id: r.id }); });
    ne.forEach(function (x) { q.push({ kind: "ex", id: String(x.w.w).toLowerCase() }); });

    return {
      q: q, due: due.length, newR: newR.length, newE: newE.length,
      dueShown: Math.min(due.length, cfg.revPerDay),
      newRShown: nr.length, newEShown: ne.length,
      known: Object.keys(cards).filter(function (k) { return cards[k].st === SRS.KNOWN; }).length
    };
  }

  /* 头部角标：今天要做的数量 */
  function pending() {
    if (!R.length) return 0;
    var p = plan();
    return Math.min(99, p.dueShown + p.newRShown + p.newEShown);
  }

  /* ---------- 面板状态 ---------- */
  var RU = null;

  function open(opts) {
    opts = opts || {};
    load();
    RU = {
      tab: opts.tab || "learn",
      view: "list",
      rid: null,
      q: "",
      filter: "all",
      hide: false,
      openW: {},
      qlist: [], i: 0, shown: false, graded: 0, total: 0, undo: [], started: false
    };
    $("#root").hidden = false;
    document.body.classList.add("locked");
    render();
  }
  function close() {
    var el = $("#root");
    if (el) el.hidden = true;
    document.body.classList.remove("locked");
    RU = null;
    if (KY.app && KY.app.panelClosed) KY.app.panelClosed("root");
  }
  function isOpen() { var el = $("#root"); return !!el && !el.hidden; }

  /* 从复盘页直接背某个词根 */
  function recite(id) {
    if (!RU) open();
    RU.tab = "card";
    RU.rid = id;
    start(id);
    render();
  }

  function start(onlyRid) {
    var p = plan();
    var q = p.q;
    if (onlyRid) {
      q = q.filter(function (x) { return x.id === onlyRid || (x.kind === "ex" && byWord[x.id] && byWord[x.id].root.id === onlyRid); });
      /* 只背这个：至少把它的例词也带上（还没学过的） */
      var r = byId[onlyRid];
      var have = {};
      q.forEach(function (x) { have[x.kind + ":" + x.id] = 1; });
      (r.words || []).forEach(function (w) {
        var k = "ex:" + String(w.w).toLowerCase();
        if (!have[k] && !cardOf("ex", String(w.w).toLowerCase())) q.push({ kind: "ex", id: String(w.w).toLowerCase() });
      });
    }
    RU.qlist = q;
    RU.i = 0; RU.total = q.length; RU.shown = false; RU.graded = 0; RU.undo = [];
    RU.started = true;
  }

  /* ---------- 渲染 ---------- */
  function render() {
    if (!RU) return;
    $$("#root .rt-tabs button").forEach(function (b) {
      b.classList.toggle("on", b.dataset.root === "tab:" + RU.tab);
    });
    var st = load();
    var p = plan();
    var prog = $("#rt-prog");
    if (prog) {
      var knownR = R.filter(function (r) { return rootState(r) === "known"; }).length;
      prog.textContent = "词根 " + knownR + " / 60 · 例词 " +
        Object.keys(st.cards).filter(function (k) { return st.cards[k].kind === "ex" && st.cards[k].st !== SRS.NEW; }).length +
        " / " + TOTAL_WORDS + " · 今天 " + (p.dueShown + p.newRShown + p.newEShown) + " 张";
    }
    var head = $("#root .rt-tools");
    if (head) head.hidden = !(RU.tab === "learn" && RU.view === "list");
    var body = $("#rt-body");
    if (RU.tab === "card") { renderCard(body); return; }
    if (RU.view === "detail") { renderDetail(body); return; }
    renderList(body);
  }

  function statusChip(s) {
    return s === "known" ? '<i class="rt-dot ok"></i>已学'
      : s === "learning" ? '<i class="rt-dot mid"></i>背诵中'
      : '<i class="rt-dot"></i>未学';
  }

  function renderList(body) {
    var q = (RU.q || "").trim().toLowerCase();
    var rows = R.filter(function (r) {
      if (RU.filter !== "all" && rootState(r) !== RU.filter) return false;
      if (!q) return true;
      if (String(r.root).toLowerCase().indexOf(q) >= 0) return true;
      if ((r.variants || []).some(function (v) { return String(v).toLowerCase().indexOf(q) >= 0; })) return true;
      if (String(r.meaning).indexOf(q) >= 0) return true;
      return (r.words || []).some(function (w) { return String(w.w).toLowerCase().indexOf(q) >= 0; });
    });

    var h = '<div class="rt-grid">';
    rows.forEach(function (r) {
      var s = rootState(r);
      var n = (r.words || []).length;
      h += '<button class="rt-card" data-root="open:' + r.id + '">' +
        '<span class="rt-no">' + r.no + "</span>" +
        '<span class="rt-r">' + esc(r.root) + "</span>" +
        '<span class="rt-m">' + esc(r.meaning) + "</span>" +
        '<span class="rt-f">' + n + " 个例词 · " + statusChip(s) + "</span>" +
        "</button>";
    });
    if (!rows.length) h += '<div class="rt-empty">没有匹配的词根，换个说法试试（词根 / 中文 / 例词都能搜）</div>';
    h += "</div>";
    body.innerHTML = h;
  }

  function renderDetail(body) {
    var r = byId[RU.rid];
    if (!r) { RU.view = "list"; renderList(body); return; }
    var st = load();
    var mask = RU.hide;
    var h = '<div class="rt-detail">' +
      '<div class="rt-dhead">' +
        '<button class="mini" data-root="back">← 列表</button>' +
        '<b class="rt-big">' + esc(r.root) + "</b>" +
        '<span class="rt-eq">= ' + esc(r.meaning) + "</span>" +
        '<span class="rt-dim">第 ' + r.no + " 个 · " + (r.words || []).length + " 个例词</span>" +
        '<span class="rt-dact">' +
          '<button class="mini" data-root="hide">' + (mask ? "显示中文" : "遮住中文") + "</button>" +
          '<button class="mini primary" data-root="recite:' + r.id + '">背这个</button>' +
        "</span>" +
      "</div>";

    if (r.variants && r.variants.length > 1) {
      h += '<div class="rt-vars">变体：' + r.variants.map(function (v) { return "<b>" + esc(v) + "</b>"; }).join(" · ") + "</div>";
    }

    h += '<div class="rt-words">';
    (r.words || []).forEach(function (w) {
      var k = String(w.w).toLowerCase();
      var c = st.cards[ckey("ex", k)];
      var shown = !mask || RU.openW[k];
      var inBook = !!(KY.app && KY.app.inBook && KY.app.inBook(k));
      h += '<div class="rt-w' + (mask && !shown ? " masked" : "") + '" data-root="w:' + esc(k) + '">' +
        '<div class="rt-wl">' +
          '<b class="rt-word">' + esc(w.w) + "</b>" +
          '<button class="rt-say" data-root="say:' + esc(k) + '" title="朗读">🔊</button>' +
          '<span class="rt-form">' + esc(w.formula || "") + "</span>" +
          (w.arrow ? '<span class="rt-arrow">→ ' + esc(w.arrow) + "</span>" : "") +
          (c && c.st === SRS.KNOWN ? '<i class="rt-ok">已掌握</i>' : "") +
        "</div>" +
        (shown
          ? '<div class="rt-wr"><span class="rt-pos">' + esc((w.pos || []).join("/") + ".") + "</span>" +
            '<span class="rt-zh">' + esc((w.zh || []).join(" / ")) + "</span>" +
            '<button class="mini rt-add" data-root="add:' + esc(k) + '">' + (inBook ? "已在生词本" : "＋生词本") + "</button></div>"
          : '<div class="rt-wr"><span class="rt-zh muted">点这一行看中文</span></div>') +
        "</div>";
    });
    h += "</div></div>";
    body.innerHTML = h;
  }

  function cardOfQ(x) {
    if (x.kind === "ex") {
      var it = byWord[x.id];
      return it ? { kind: "ex", word: it.word, root: it.root, card: cardOf("ex", x.id, true) } : null;
    }
    var r = byId[x.id];
    return r ? { kind: "root", root: r, card: cardOf("root", x.id, true) } : null;
  }

  function renderCard(body) {
    var st = load();
    if (!RU.started) {
      var p = plan();
      var total = p.dueShown + p.newRShown + p.newEShown;
      var h0 = '<div class="srs-card rt-over">' +
        '<div class="rt-ov-h">词根背诵</div>' +
        '<div class="rt-ov-n">' + total + "</div>" +
        '<div class="rt-ov-l">今天要背（复习 ' + p.dueShown + " · 新词根 " + p.newRShown +
          " · 新例词 " + (st.cfg.exOn ? p.newEShown : 0) + "）</div>" +
        '<div class="rt-ov-cfg">' +
          "<span>新词根</span><button data-root=\"cfg:nr-5\">−</button><b>" + st.cfg.newPerDay + "</b><button data-root=\"cfg:nr+5\">+</button>" +
          "<span>新例词</span><button data-root=\"cfg:ne-5\">−</button><b>" + st.cfg.exNewPerDay + "</b><button data-root=\"cfg:ne+5\">+</button>" +
          "<span>复习</span><button data-root=\"cfg:rv-10\">−</button><b>" + st.cfg.revPerDay + "</b><button data-root=\"cfg:rv+10\">+</button>" +
        "</div>" +
        '<label class="rt-ov-sw"><input type="checkbox" data-root="exon"' + (st.cfg.exOn ? " checked" : "") + "><span>连例词一起背（" + TOTAL_WORDS + " 个）</span></label>" +
        '<div class="srs-f">' +
          (total ? '<button class="mini primary" data-root="start">开始</button>' : '<span class="rt-dim">今天的量做完了，明天再来</span>') +
          '<button class="mini" data-root="tab:learn">去学词根</button>' +
        "</div></div>";
      body.innerHTML = h0;
      return;
    }
    if (RU.i >= RU.qlist.length) { body.innerHTML = doneHTML(); return; }

    var x = RU.qlist[RU.i];
    var it = cardOfQ(x);
    if (!it) { RU.i++; render(); return; }
    var c = it.card;
    var prog = $("#rt-prog");
    if (prog) prog.textContent = "第 " + (RU.i + 1) + " / " + RU.qlist.length + " 张";

    if (it.kind === "root") {
      var r = it.root;
      var h = '<div class="srs-card">' +
        '<div class="srs-meta"><span class="srs-st">' + (c.st === SRS.NEW ? "新词根" : "第 " + (c.reps || 1) + " 次复习") + "</span>" +
          '<span class="srs-tag">第 ' + r.no + " 个</span>" +
          '<span class="srs-count">剩 ' + Math.max(0, RU.qlist.length - RU.i) + " 张</span></div>" +
        '<div class="rt-front">' + esc(r.root) + "</div>";
      if (!RU.shown) {
        h += '<div class="srs-blank" data-root="flip"><div class="srs-hint">这个前缀/词根是什么意思？</div>' +
          '<div class="srs-kbd">Space / 回车 翻面 · R 朗读</div></div>';
      } else {
        h += '<div class="srs-ans"><div class="rt-mean">' + esc(r.meaning) + "</div>" +
          '<div class="rt-wlist">' + (r.words || []).map(function (w) {
            return '<div class="rt-wrow"><b>' + esc(w.w) + "</b><span>" + esc(w.formula || "") +
              (w.arrow ? " → " + esc(w.arrow) : "") + "</span>" +
              '<i>' + esc((w.zh || []).join("/")) + "</i></div>";
          }).join("") + "</div></div>";
        h += gradesHTML(c);
      }
      h += "</div>";
      body.innerHTML = h;
      return;
    }

    /* 例词卡 */
    var w = it.word, rr = it.root;
    var h2 = '<div class="srs-card">' +
      '<div class="srs-meta"><span class="srs-st">' + (c.st === SRS.NEW ? "新例词" : "第 " + (c.reps || 1) + " 次复习") + "</span>" +
        '<span class="srs-tag">词根 ' + esc(rr.root) + " · " + esc(rr.meaning) + "</span>" +
        '<span class="srs-count">剩 ' + Math.max(0, RU.qlist.length - RU.i) + " 张</span></div>" +
      '<div class="srs-word">' + esc(w.w) + '<button class="srs-say" data-root="say:' + esc(String(w.w).toLowerCase()) + '">🔊</button></div>' +
      '<div class="rt-form2">拆解：' + esc(w.formula || "") + "</div>";
    if (!RU.shown) {
      h2 += '<div class="srs-blank" data-root="flip"><div class="srs-hint">它是什么意思？</div>' +
        '<div class="srs-kbd">Space / 回车 翻面 · R 朗读</div></div>';
    } else {
      h2 += '<div class="srs-ans">' +
        '<div class="srs-g">' + esc((w.zh || []).join(" / ") || "（这个词条没有中文）") + "</div>" +
        (w.arrow ? '<div class="rt-arrow2">' + esc(w.formula || "") + " → " + esc(w.arrow) + "</div>"
                 : '<div class="rt-arrow2">' + esc(w.formula || "") + "</div>") +
        '<div class="rt-wr2"><span class="rt-pos">' + esc((w.pos || []).join("/") + ".") + "</span>" +
          '<button class="mini" data-root="pop:' + esc(String(w.w).toLowerCase()) + '">查词典 / 例句</button>' +
          '<button class="mini rt-add" data-root="add:' + esc(String(w.w).toLowerCase()) + '">' +
            (KY.app && KY.app.inBook && KY.app.inBook(String(w.w).toLowerCase()) ? "已在生词本" : "＋生词本") + "</button></div>" +
        "</div>";
      h2 += gradesHTML(c);
    }
    h2 += "</div>";
    body.innerHTML = h2;
  }

  function gradesHTML(c) {
    return '<div class="srs-grades">' +
      '<button class="sg g1" data-root="g1"><b>不认识</b><small>' + pv(c, 1) + "</small></button>" +
      '<button class="sg g2" data-root="g2"><b>模糊</b><small>' + pv(c, 2) + "</small></button>" +
      '<button class="sg g3" data-root="g3"><b>认识</b><small>' + pv(c, 3) + "</small></button>" +
      "</div>" +
      '<div class="srs-foot"><button class="mini" data-root="undo">撤销 Ctrl+Z</button>' +
      '<button class="mini" data-root="g4">太熟了（0）</button>' +
      '<span class="srs-kbd">1 不认识 · 2 模糊 · 3 认识 · 回车 认识 · R 朗读 · Esc 退出</span></div>';
  }
  function pv(c, g) {
    var r = SRS.grade(c, g, Date.now());
    if (r.retired) return "不再出现";
    if (r.sameDay) return r.requeue ? "今天再来" : "今天最后一次";
    return SRS.ivlText(r.ivl);
  }

  function doneHTML() {
    var st = load();
    var knownR = R.filter(function (r) { return rootState(r) === "known"; }).length;
    var all = knownR >= 60;
    return '<div class="srs-done"><div class="sd-emoji">' + (all ? "★" : "✓") + "</div>" +
      "<h3>" + (all ? "60 个词根已通关" : "这一轮背完了") + "</h3>" +
      '<div class="sd-line">词根已掌握 ' + knownR + " / 60 · 卡片库 " + Object.keys(st.cards).length + " 张。" +
      (all ? "可以去背例词，或者明天再来复习。" : "再点一次「开始」可以继续加量。") + "</div>" +
      '<div class="srs-f"><button class="mini primary" data-root="start">再来一轮</button>' +
      '<button class="mini" data-root="tab:learn">去学词根</button>' +
      '<button class="mini" data-root="close">返回</button></div></div>';
  }

  /* ---------- 评级 ---------- */
  function grade(g) {
    if (!RU || !RU.started) return;
    var x = RU.qlist[RU.i];
    if (!x) return;
    var it = cardOfQ(x);
    if (!it) { RU.i++; render(); return; }
    var st = load(), k = ckey(it.kind, it.kind === "ex" ? String(it.word.w).toLowerCase() : it.root.id);
    var before = JSON.parse(JSON.stringify(st.cards[k] || null));
    var out = SRS.grade(it.card, g);
    st.cards[k] = out.card;
    var dk = SRS.dayKey(Date.now());
    var day = st.day[dk] || (st.day[dk] = { n: 0 });
    day.n++;
    RU.undo.push({ k: k, before: before });
    if (RU.undo.length > 30) RU.undo.shift();
    save();
    RU.i++;
    RU.shown = false;
    RU.graded++;
    render();
    return out;
  }
  function undo() {
    if (!RU || !RU.undo.length) return;
    var it = RU.undo.pop(), st = load();
    if (it.before) st.cards[it.k] = it.before; else delete st.cards[it.k];
    save();
    RU.i = Math.max(0, RU.i - 1);
    RU.shown = true;
    render();
  }
  function flip() {
    if (!RU || !RU.started) return;
    if (RU.i >= RU.qlist.length) return;
    RU.shown = true;
    render();
  }

  /* ---------- 点击 ---------- */
  function act(a, el) {
    if (!RU) return;
    if (a === "close") { close(); return; }
    if (a.indexOf("tab:") === 0) {
      var tab = a.slice(4);
      if (tab === "card") {
        /* 先给「今天要背多少」的总览，点「开始」才进卡片 */
        RU.tab = "card";
      } else { RU.tab = "learn"; RU.view = "list"; }
      render(); return;
    }
    if (a === "back") { RU.view = "list"; RU.rid = null; render(); return; }
    if (a.indexOf("open:") === 0) {
      RU.rid = a.slice(5); RU.view = "detail"; RU.openW = {}; render();
      var b = $("#root .rt-body"); if (b) b.scrollTop = 0;
      return;
    }
    if (a === "hide") { RU.hide = !RU.hide; RU.openW = {}; render(); return; }
    if (a.indexOf("filter:") === 0) { RU.filter = a.slice(7); render(); return; }
    if (a.indexOf("recite:") === 0) {
      RU.tab = "card"; RU.rid = a.slice(7); start(RU.rid); render(); return;
    }
    if (a.indexOf("w:") === 0) {
      var k = a.slice(2);
      if (RU.hide) { RU.openW[k] = !RU.openW[k]; render(); }
      else { pop(k, el); }
      return;
    }
    if (a === "flip") { flip(); return; }
    if (a === "start") { start(); render(); return; }
    if (a === "g1") { grade(1); return; }
    if (a === "g2") { grade(2); return; }
    if (a === "g3") { grade(3); return; }
    if (a === "g4") { grade(4); return; }
    if (a === "undo") { undo(); return; }
    if (a.indexOf("cfg:") === 0) {
      var c = a.slice(4), key = c.slice(0, 2), delta = +c.slice(2);
      var st = load();
      if (key === "nr") st.cfg.newPerDay = Math.max(0, Math.min(60, st.cfg.newPerDay + delta));
      if (key === "ne") st.cfg.exNewPerDay = Math.max(0, Math.min(200, st.cfg.exNewPerDay + delta));
      if (key === "rv") st.cfg.revPerDay = Math.max(0, Math.min(300, st.cfg.revPerDay + delta));
      save(); render(); return;
    }
    if (a.indexOf("say:") === 0) { say(a.slice(4)); return; }
    if (a.indexOf("pop:") === 0) { pop(a.slice(4), el); return; }
    if (a.indexOf("add:") === 0) {
      var wd = a.slice(4);
      if (KY.app && KY.app.addToSRS) KY.app.addToSRS(wd);
      setTimeout(render, 60);
      return;
    }
  }

  function pop(w, el) {
    if (!KY.app || !KY.app.pop) return;
    KY.app.pop(w, el);
  }

  function say(w) {
    if (!KY.app || !KY.app.say) return;
    KY.app.say(w);
  }

  /* ---------- 键盘（root 作用域） ---------- */
  function keyAct(a) {
    if (!RU) return false;
    if (a === "root.exit") { close(); return true; }

    /* 没进卡片：「学」页的 R / 回车都是「去背」——和背单词那边一个手感 */
    if (RU.tab !== "card" || !RU.started) {
      if (a === "root.start" || a === "root.say") {
        RU.tab = "card";
        if (!RU.started || RU.i >= RU.qlist.length) start();
        render();
        return true;
      }
      return false;
    }
    /* 背完一轮：回车再来一组 */
    if (RU.i >= RU.qlist.length) {
      if (a === "root.start") { start(); render(); return true; }
      return false;
    }
    if (a === "root.say") { sayCurrent(); return true; }
    if (a === "root.flip") { flip(); return true; }
    if (a === "root.start") {
      if (!RU.shown) { flip(); return true; }
      grade(3);                                   /* 翻开了，回车 = 认识 */
      return true;
    }
    if (a === "root.g1") { if (RU.shown) grade(1); else flip(); return true; }
    if (a === "root.g2") { if (RU.shown) grade(2); else flip(); return true; }
    if (a === "root.g3") { if (RU.shown) grade(3); else flip(); return true; }
    if (a === "root.g4") { if (RU.shown) grade(4); return true; }
    if (a === "root.undo") { undo(); return true; }
    return false;
  }

  /* R：例词卡读例词，词根卡读词根本身 */
  function sayCurrent() {
    if (!RU || RU.i >= RU.qlist.length) return;
    var x = RU.qlist[RU.i], it = cardOfQ(x);
    if (!it) return;
    if (it.kind === "ex") say(String(it.word.w).toLowerCase());
    else say(String(it.root.root || "").replace(/[^A-Za-z]/g, ""));
  }

  /* 搜索框 / 筛选 / 开关：事件绑定（内容重渲染后重绑，用委托更稳） */
  document.addEventListener("input", function (e) {
    if (!RU) return;
    var t = e.target;
    if (t && t.id === "rt-q") {
      RU.q = t.value;
      var list = $("#rt-body");
      if (list) renderList(list);
    }
  });
  document.addEventListener("change", function (e) {
    if (!RU) return;
    if (e.target && e.target.dataset && e.target.dataset.root === "exon") {
      var st = load();
      st.cfg.exOn = !!e.target.checked; save();
      if (RU.started) start();
      render();
    }
  });
  document.addEventListener("click", function (e) {
    if (!RU) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;   /* 勾选框交给 change */
    var t = e.target.closest ? e.target.closest("[data-root]") : null;
    if (!t || !t.dataset.root) return;
    /* 行内「＋生词本」「🔊」「查词典」是独立按钮，别同时触发整行的展开 */
    e.stopPropagation();
    act(t.dataset.root, t);
  }, true);

  /* 给背诵中心用的汇总 */
  function stats() {
    var st = load(), p = plan();
    var rootKnown = R.filter(function (r) { return rootState(r) === "known"; }).length;
    var wordKnown = Object.keys(st.cards).filter(function (k) {
      var c = st.cards[k]; return c && c.kind === "ex" && c.st !== SRS.NEW;
    }).length;
    return {
      rootKnown: rootKnown, wordKnown: wordKnown, totalRoots: R.length, totalWords: TOTAL_WORDS,
      today: p.dueShown + p.newRShown + p.newEShown, known: p.known
    };
  }

  KY.roots = {
    open: open, close: close, isOpen: isOpen, render: render, stats: stats,
    act: act, keyAct: keyAct, pending: pending, recite: recite,
    data: DATA, plan: plan,
    _state: function () { return RU; },
    _store: function () { return load(); }
  };
})(typeof window !== "undefined" ? window : globalThis);
