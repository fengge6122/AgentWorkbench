/* senses.js —— 义项模块（熟词僻义 / 隐喻搭配 / 翻译落词）
 *
 * 数据：__KY__.senses（tools/build_senses.py 从 senses_seed.py + exam_sentences 生成）
 * 三个视图：
 *   学  词 → 义项地图（root 本义 → 每个义项：落词 / 路径 / 搭配触发 / 例证）
 *   练  四选一：给一句英文，问目标词在此最接近哪个落词（干扰项优先取同词其他义项）
 *   背  义项卡，复用 KY.srs（FSRS-4.5），卡 key = s:<word>:<senseId>
 * 进度存 localStorage ky2:senses，不跟 ky2:srs / ky2:roots 混。
 */
(function (root) {
  "use strict";

  var KY = root.KY = root.KY || {};
  var D = root.__KY__ || {};
  var DATA = D.senses || { words: [] };
  var WORDS = DATA.words || [];
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  };
  var SRS = KY.srs;
  var KEY = "ky2:senses";

  var KIND_LABEL = { verb: "动词", noun: "名词", adj: "形容词／副词", adv: "形容词／副词", logic: "逻辑词" };

  /* ---------- 索引 ---------- */
  var byWord = {}, ALL_SENSES = [];
  WORDS.forEach(function (x) {
    byWord[x.w] = x;
    (x.senses || []).forEach(function (s) { ALL_SENSES.push({ w: x.w, item: x, sense: s }); });
  });
  var TOTAL_SENSE = ALL_SENSES.length;

  /* ---------- 进度 ---------- */
  var S = null;
  function ls(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function ss(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function defCfg() { return { newPerDay: 8, revPerDay: 40, quizPerDay: 12 }; }
  function load() {
    if (S) return S;
    S = ls(KEY, null) || {};
    S.v = S.v || 1;
    S.cards = S.cards || {};
    S.day = S.day || {};
    S.cfg = Object.assign(defCfg(), S.cfg || {});
    // 练习统计： 累计答题 / 正确
    S.quiz = S.quiz || { n: 0, right: 0 };
    return S;
  }
  function save() {
    if (!S) return;
    ss(KEY, S);
    if (KY.store && KY.store.syncSenses) { try { KY.store.syncSenses(S); } catch (e) {} }
  }

  function ckey(w, sid) { return "s:" + w + ":" + sid; }

  function newCard(w, s) {
    var x = byWord[w];
    var c = SRS.newCard({ w: w, g: s.land, src: "sense" });
    c.kind = "sense"; c.sid = s.id; c.land = s.land; c.wpos = x ? x.pos : "";
    return c;
  }
  function cardOf(w, s, mk) {
    var st = load(), k = ckey(w, s.id), c = st.cards[k];
    if (c) return c;
    if (mk) { c = newCard(w, s); st.cards[k] = c; }
    return c;
  }

  /* 一个词的掌握情况：已掌握义项 / 总义项 */
  function wordState(x) {
    var st = load(), known = 0, learning = 0;
    (x.senses || []).forEach(function (s) {
      var c = st.cards[ckey(x.w, s.id)];
      if (!c) return;
      if (c.st === SRS.KNOWN) known++;
      else if (c.st === SRS.REVIEW) learning++;
    });
    if (known >= (x.senses || []).length) return "known";
    if (known || learning) return "learning";
    return "new";
  }

  /* ---------- 今日计划 ---------- */
  function plan(now) {
    now = now || Date.now();
    var st = load(), cfg = st.cfg, cards = st.cards;
    var due = [], news = [];
    var seen = {};
    Object.keys(cards).forEach(function (k) {
      var c = cards[k];
      if (!c || c.st === SRS.KNOWN) return;
      seen[k] = 1;
      if (c.st === SRS.REVIEW && c.due != null && c.due <= SRS.endOfDay(now)) due.push(c);
    });
    ALL_SENSES.forEach(function (it) {
      if (!seen[ckey(it.w, it.sense.id)]) news.push(it);
    });
    due.sort(function (a, b) { return (a.due || 0) - (b.due || 0); });
    return {
      due: due.slice(0, cfg.revPerDay), news: news.slice(0, cfg.newPerDay),
      dueAll: due.length, newAll: news.length,
      known: Object.keys(cards).filter(function (k) { return cards[k].st === SRS.KNOWN; }).length
    };
  }

  function pending() {
    if (!TOTAL_SENSE) return 0;
    var p = plan();
    return Math.min(99, p.due.length + p.news.length);
  }

  /* ---------- 面板 ---------- */
  var SN = null;

  function open(opts) {
    opts = opts || {};
    load();
    SN = {
      tab: opts.tab || "learn",
      view: "list", wid: opts.wid || null,
      q: "", filter: "all",
      mask: false,
      qlist: [], i: 0, shown: false, graded: 0, undo: [],
      quiz: null
    };
    var el = $("#sens");
    if (!el) return;
    el.hidden = false;
    document.body.classList.add("locked");
    render();
  }
  function close() {
    var el = $("#sens");
    if (el) el.hidden = true;
    document.body.classList.remove("locked");
    SN = null;
    if (KY.app && KY.app.panelClosed) KY.app.panelClosed("sens");
  }
  function isOpen() { var el = $("#sens"); return !!el && !el.hidden; }

  /* ---------- 渲染 ---------- */
  function render() {
    if (!SN) return;
    $$("#sens .sn-tabs button").forEach(function (b) {
      b.classList.toggle("on", b.dataset.sens === "tab:" + SN.tab);
    });
    var p = plan(), st = load();
    var prog = $("#sn-prog");
    if (prog) {
      prog.textContent = "义项 " + p.known + " / " + TOTAL_SENSE +
        " · 今天 " + (p.due.length + p.news.length) + " 张 · 练 " + st.quiz.n + " 题（对 " +
        (st.quiz.n ? Math.round(100 * st.quiz.right / st.quiz.n) : 0) + "%）";
    }
    var body = $("#sn-body");
    if (!body) return;
    var tools = $("#sens .sn-tools");
    if (tools) tools.hidden = !(SN.tab === "learn" && SN.view === "list");
    if (SN.tab === "quiz") { renderQuiz(body); return; }
    if (SN.tab === "card") { renderCard(body); return; }
    if (SN.view === "detail" && SN.wid) { renderDetail(body); return; }
    renderList(body);
  }

  function statusChip(s) {
    return s === "known" ? '<i class="sn-dot ok"></i>已掌握'
      : s === "learning" ? '<i class="sn-dot mid"></i>在学'
      : '<i class="sn-dot"></i>未学';
  }

  function renderList(body) {
    if (!WORDS.length) {
      body.innerHTML = '<div class="sn-empty">没有义项数据。先跑 <code>python tools/build_senses.py</code>，再 <code>python app/build.py</code>。</div>';
      return;
    }
    var q = (SN.q || "").trim().toLowerCase();
    var rows = WORDS.filter(function (x) {
      if (SN.filter !== "all" && SN.filter !== "all:" && wordState(x) !== SN.filter) return false;
      if (!q) return true;
      if (x.w.toLowerCase().indexOf(q) >= 0) return true;
      if ((x.root || "").indexOf(q) >= 0) return true;
      return (x.senses || []).some(function (s) {
        return (s.land || "").indexOf(q) >= 0 ||
          (s.label || []).some(function (l) { return l.indexOf(q) >= 0; });
      });
    });

    var h = "";
    ["logic", "verb", "noun", "adj"].forEach(function (kind) {
      /* adv 并入 adj 一组（副词就那么几个，单开一组反而空） */
      var g = rows.filter(function (x) { return x.kind === kind || (kind === "adj" && x.kind === "adv"); });
      if (!g.length) return;
      h += '<div class="sn-group">' + (KIND_LABEL[kind] || kind) + " · " + g.length + " 词</div>" +
        '<div class="sn-grid">';
      g.forEach(function (x) {
        var n = (x.senses || []).length;
        h += '<button class="sn-card" data-sens="open:' + esc(x.w) + '">' +
          '<span class="sn-w">' + esc(x.w) + '<i>' + esc(x.pos) + "</i></span>" +
          '<span class="sn-r">' + esc(x.root) + "</span>" +
          '<span class="sn-f">' + n + " 个义项 · " + statusChip(wordState(x)) + "</span>" +
          "</button>";
      });
      h += "</div>";
    });
    if (!rows.length) h = '<div class="sn-empty">没有匹配的词。搜单词、落词或本义都行。</div>';
    body.innerHTML = h;
  }

  function renderDetail(body) {
    var x = byWord[SN.wid];
    if (!x) { SN.view = "list"; renderList(body); return; }
    var mask = SN.mask;
    var h = '<div class="sn-detail">' +
      '<div class="sn-dhead">' +
        '<button class="mini" data-sens="back">← 列表</button>' +
        '<b class="sn-big">' + esc(x.w) + '<i>' + esc(x.pos) + "</i></b>" +
        '<span class="sn-kind">' + (KIND_LABEL[x.kind] || "") + " · " + x.senses.length + " 义</span>" +
        '<span class="sn-dact">' +
          '<button class="mini" data-sens="mask">' + (mask ? "显示中文" : "遮住中文") + "</button>" +
          '<button class="mini primary" data-sens="recite:' + esc(x.w) + '">背这个</button>' +
        "</span>" +
      "</div>" +
      '<div class="sn-root"><span class="sn-rootlab">本义</span>' + esc(x.root) + "</div>";

    h += '<div class="sn-senses">';
    (x.senses || []).forEach(function (s, i) {
      var c = cardOf(x.w, s, false);
      var show = !mask || (SN.reveal && SN.reveal[s.id]);
      h += '<div class="sn-sense' + (mask && !show ? " masked" : "") + '" data-sens="reveal:' + esc(s.id) + '">' +
        '<div class="sn-sh">' +
          '<span class="sn-no">' + (i + 1) + "</span>" +
          '<span class="sn-land">' + (show ? esc(s.land) : "？？？") + "</span>" +
          '<span class="sn-labs">' + (show ? esc((s.label || []).join(" / ")) : "") + "</span>" +
          (c && c.st === SRS.KNOWN ? '<i class="sn-ok">已掌握</i>' : "") +
        "</div>" +
        (show
          ? '<div class="sn-sb">' +
              '<div class="sn-path"><b>为什么</b>' + esc(s.path) + "</div>" +
              '<div class="sn-trig"><b>看到就定这个义</b>' +
                (s.trig || []).map(function (t) { return '<span class="sn-chip">' + esc(t) + "</span>"; }).join("") +
              "</div>" +
              '<div class="sn-ex">' +
                (s.ex || []).map(function (e) {
                  return '<div class="sn-exrow"><span class="sn-exsrc">' + esc(e.y + " " + e.p + " · " + e.m) + "</span>" +
                    '<div class="sn-exen">' + esc(e.en) + "</div>" +
                    '<div class="sn-exzh">' + esc(e.zh) + "</div></div>";
                }).join("") +
                (s.eg || []).map(function (e) {
                  return '<div class="sn-exrow eg"><div class="sn-exen">' + esc(e[0]) + "</div>" +
                    '<div class="sn-exzh">' + esc(e[1]) + "</div></div>";
                }).join("") +
              "</div>" +
              (s.note ? '<div class="sn-note">' + esc(s.note) + "</div>" : "") +
            "</div>"
          : '<div class="sn-sb"><div class="sn-hint">点这一行看落词与理由</div></div>') +
        "</div>";
    });
    h += "</div></div>";
    body.innerHTML = h;
  }

  /* ---------- 练习 ---------- */
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* 一句英文：真题句优先，没有就用 eg[0] */
  function sentenceOf(s) {
    if (s.ex && s.ex.length) return { en: s.ex[0].en, zh: s.ex[0].zh, src: s.ex[0].y + " " + s.ex[0].m };
    if (s.eg && s.eg.length) return { en: s.eg[0][0], zh: s.eg[0][1], src: "例证" };
    return { en: (s.trig || [])[0] || "", zh: "", src: "搭配" };
  }

  function buildQuiz(n) {
    // 只出「有句可读」的义项；干扰项优先同词其他义项
    var pool = ALL_SENSES.filter(function (it) {
      var s = it.sense;
      return (s.ex && s.ex.length) || (s.eg && s.eg.length);
    });
    if (pool.length < 4) return [];
    var picked = shuffle(pool.slice()).slice(0, Math.min(n, pool.length));
    return picked.map(function (it) {
      var w = it.w, s = it.sense;
      var dis = (byWord[w].senses || []).filter(function (x) { return x.land !== s.land; })
        .map(function (x) { return x.land; });
      if (dis.length > 3) dis = shuffle(dis).slice(0, 3);
      // 不足 3 个干扰项时，从别的词借（同 kind 优先）
      if (dis.length < 3) {
        var others = ALL_SENSES.filter(function (o) {
          return o.w !== w && o.item.kind === it.item.kind && o.sense.land !== s.land;
        }).map(function (o) { return o.sense.land; });
        others = shuffle(Array.from(new Set(others)));
        while (dis.length < 3 && others.length) dis.push(others.pop());
      }
      var opts = shuffle([s.land].concat(dis));
      return { w: w, sid: s.id, sense: s, sent: sentenceOf(s), opts: opts, land: s.land };
    });
  }

  function startQuiz() {
    var n = (load().cfg.quizPerDay) || 12;
    SN.quiz = { items: buildQuiz(n), i: 0, ans: null, right: 0, n: 0 };
    render();
  }

  function renderQuiz(body) {
    if (!SN.quiz) {
      var cnt = Math.min((load().cfg.quizPerDay) || 12, ALL_SENSES.length);
      body.innerHTML = '<div class="sn-quizov">' +
        '<div class="sn-qo-h">搭配触发练习</div>' +
        '<div class="sn-qo-n">' + cnt + "</div>" +
        '<div class="sn-qo-l">给一句英文，选出目标词在这里的意思。干扰项优先取同一个词的其他义项——这才是考场上的真实抉择。</div>' +
        '<div class="srs-f"><button class="mini primary" data-sens="qstart">开始</button>' +
        '<button class="mini" data-sens="tab:learn">先去学</button></div></div>';
      return;
    }
    var Q = SN.quiz;
    if (!Q.items.length) { body.innerHTML = '<div class="sn-empty">题目不够（至少要有 4 个带例句的义项）。</div>'; return; }
    if (Q.i >= Q.items.length) {
      body.innerHTML = '<div class="srs-done"><div class="sd-emoji">✓</div><h3>这一轮做完了</h3>' +
        '<div class="sd-line">共 ' + Q.n + " 题，答对 " + Q.right + " 题（" +
        (Q.n ? Math.round(100 * Q.right / Q.n) : 0) + "%）。答错的义项已自动降级，会重新排进背诵。" + "</div>" +
        '<div class="srs-f"><button class="mini primary" data-sens="qstart">再来一轮</button>' +
        '<button class="mini" data-sens="tab:card">去背义项</button>' +
        '<button class="mini" data-sens="close">返回</button></div></div>';
      return;
    }
    var it = Q.items[Q.i];
    var h = '<div class="sn-quiz">' +
      '<div class="srs-meta"><span class="srs-st">第 ' + (Q.i + 1) + " / " + Q.items.length + " 题</span>" +
        '<span class="srs-tag">' + esc(it.sent.src) + "</span>" +
        '<span class="srs-count">对 ' + Q.right + " / " + Q.n + "</span></div>" +
      '<div class="sn-qword">' + esc(it.w) + "</div>" +
      '<div class="sn-qsent">' + esc(it.sent.en) + "</div>";
    if (Q.ans) {
      h += '<div class="sn-qzh">' + esc(it.sent.zh) + "</div>";
    }
    h += '<div class="sn-opts">';
    it.opts.forEach(function (o, k) {
      var cls = "";
      if (Q.ans) {
        if (o === it.land) cls = " right";
        else if (o === Q.ans) cls = " wrong";
        else cls = " dim";
      }
      h += '<button class="sn-opt' + cls + '" data-sens="pick:' + k + '">' +
        '<b>' + "ABCD"[k] + "</b>" + esc(o) + "</button>";
    });
    h += "</div>";
    if (Q.ans) {
      var ok = Q.ans === it.land;
      h += '<div class="sn-fb ' + (ok ? "ok" : "bad") + '">' +
        '<div class="sn-fbh">' + (ok ? "对了" : "应该是：" + esc(it.land)) + "</div>" +
        '<div class="sn-fbp"><b>为什么</b>' + esc(it.sense.path) + "</div>" +
        '<div class="sn-fbt"><b>看到就定这个义</b>' +
          (it.sense.trig || []).map(function (t) { return '<span class="sn-chip">' + esc(t) + "</span>"; }).join("") +
        "</div>" +
        '<div class="srs-f"><button class="mini primary" data-sens="qnext">下一题 →</button>' +
        '<button class="mini" data-sens="open:' + esc(it.w) + '">看这个词的全部义项</button></div>' +
        "</div>";
    }
    h += "</div>";
    body.innerHTML = h;
  }

  function pick(k) {
    var Q = SN && SN.quiz;
    if (!Q || Q.ans) return;
    var it = Q.items[Q.i];
    if (!it || !it.opts[k]) return;
    Q.ans = it.opts[k];
    Q.n++;
    var ok = Q.ans === it.land;
    if (ok) Q.right++;
    var st = load();
    st.quiz.n++; if (ok) st.quiz.right++;
    // 答错：把该义项的卡降级重排（没有卡就建一张，强制进入背诵）
    var c = cardOf(it.w, it.sense, true);
    var g = ok ? SRS.GRADE.GOOD : SRS.GRADE.AGAIN;
    var out = SRS.grade(c, g);
    st.cards[ckey(it.w, it.sense.id)] = out.card;
    var dk = SRS.dayKey(Date.now());
    var day = st.day[dk] || (st.day[dk] = { n: 0 });
    day.n++;
    save();
    render();
  }

  /* ---------- 背诵卡 ---------- */
  function startCard() {
    var p = plan();
    SN.qlist = p.due.map(function (c) { return { w: c.w, sid: c.sid, card: c }; })
      .concat(p.news.map(function (it) { return { w: it.w, sid: it.sense.id }; }));
    SN.i = 0; SN.shown = false; SN.graded = 0; SN.undo = []; SN.started = true;
  }

  function cardItem(x) {
    var w = x.w, s = null;
    var it = byWord[w];
    if (!it) return null;
    (it.senses || []).forEach(function (y) { if (y.id === x.sid) s = y; });
    if (!s) return null;
    return { w: w, item: it, sense: s, card: cardOf(w, s, true) };
  }

  function renderCard(body) {
    if (!SN.started) {
      var p = plan();
      var total = p.due.length + p.news.length;
      body.innerHTML = '<div class="srs-card sn-over">' +
        '<div class="sn-ov-h">义项背诵</div>' +
        '<div class="sn-ov-n">' + total + "</div>" +
        '<div class="sn-ov-l">今天要背（复习 ' + p.due.length + " · 新义项 " + p.news.length + "）</div>" +
        '<div class="sn-ov-cfg">' +
          "<span>新义项</span><button data-sens=\"cfg:nw-2\">−</button><b>" + S.cfg.newPerDay + "</b><button data-sens=\"cfg:nw+2\">+</button>" +
          "<span>复习</span><button data-sens=\"cfg:rv-10\">−</button><b>" + S.cfg.revPerDay + "</b><button data-sens=\"cfg:rv+10\">+</button>" +
        "</div>" +
        '<div class="srs-f">' +
          (total ? '<button class="mini primary" data-sens="cstart">开始</button>'
                 : '<span class="sn-dim">今天的量做完了，明天再来</span>') +
          '<button class="mini" data-sens="tab:quiz">去练搭配</button>' +
        "</div></div>";
      return;
    }
    if (SN.i >= SN.qlist.length) {
      var known = Object.keys(S.cards).filter(function (k) { return S.cards[k].st === SRS.KNOWN; }).length;
      body.innerHTML = '<div class="srs-done"><div class="sd-emoji">✓</div><h3>这一轮背完了</h3>' +
        '<div class="sd-line">已掌握义项 ' + known + " / " + TOTAL_SENSE + " · 卡片库 " + Object.keys(S.cards).length + " 张。</div>" +
        '<div class="srs-f"><button class="mini primary" data-sens="cstart">再来一轮</button>' +
        '<button class="mini" data-sens="tab:learn">去学</button>' +
        '<button class="mini" data-sens="close">返回</button></div></div>';
      return;
    }
    var x = SN.qlist[SN.i];
    var it = cardItem(x);
    if (!it) { SN.i++; render(); return; }
    var s = it.sense, c = it.card, sent = sentenceOf(s);
    var h = '<div class="srs-card">' +
      '<div class="srs-meta"><span class="srs-st">' + (c.st === SRS.NEW ? "新义项" : "第 " + (c.reps || 1) + " 次复习") + "</span>" +
        '<span class="srs-tag">' + esc(it.w) + " · " + esc(it.item.pos) + "</span>" +
        '<span class="srs-count">剩 ' + Math.max(0, SN.qlist.length - SN.i) + " 张</span></div>" +
      '<div class="srs-word">' + esc(it.w) + '<button class="srs-say" data-sens="say:' + esc(it.w) + '">🔊</button></div>' +
      '<div class="sn-cqs">' + esc(sent.en) + "</div>" +
      '<div class="sn-cqh">它在这里是什么意思？</div>';
    if (!SN.shown) {
      h += '<div class="srs-blank" data-sens="flip"><div class="srs-hint">先自己说一个中文，再翻</div>' +
        '<div class="srs-kbd">Space / 回车 翻面 · R 朗读</div></div>';
    } else {
      h += '<div class="srs-ans">' +
        '<div class="srs-g">' + esc(s.land) + "</div>" +
        '<div class="sn-cpath"><b>为什么</b>' + esc(s.path) + "</div>" +
        '<div class="sn-ctrig"><b>触发</b>' +
          (s.trig || []).map(function (t) { return '<span class="sn-chip">' + esc(t) + "</span>"; }).join("") +
        "</div>" +
        '<div class="sn-czh">' + esc(sent.zh) + "</div>" +
        "</div>";
      h += gradesHTML(c);
    }
    h += "</div>";
    body.innerHTML = h;
  }

  function gradesHTML(c) {
    return '<div class="srs-grades">' +
      '<button class="sg g1" data-sens="g1"><b>不认识</b><small>' + pv(c, 1) + "</small></button>" +
      '<button class="sg g2" data-sens="g2"><b>模糊</b><small>' + pv(c, 2) + "</small></button>" +
      '<button class="sg g3" data-sens="g3"><b>认识</b><small>' + pv(c, 3) + "</small></button>" +
      "</div>" +
      '<div class="srs-foot"><button class="mini" data-sens="undo">撤销 Ctrl+Z</button>' +
      '<button class="mini" data-sens="g4">太熟了（0）</button>' +
      '<span class="srs-kbd">1 不认识 · 2 模糊 · 3 认识 · 回车 认识 · Esc 退出</span></div>';
  }
  function pv(c, g) {
    var r = SRS.grade(c, g, Date.now());
    if (r.retired) return "不再出现";
    if (r.sameDay) return r.requeue ? "今天再来" : "今天最后一次";
    return SRS.ivlText(r.ivl);
  }

  function grade(g) {
    if (!SN || !SN.started) return;
    if (SN.i >= SN.qlist.length) return;
    var x = SN.qlist[SN.i], it = cardItem(x);
    if (!it) { SN.i++; render(); return; }
    var k = ckey(it.w, it.sense.id);
    var before = JSON.parse(JSON.stringify(S.cards[k] || null));
    var out = SRS.grade(it.card, g);
    S.cards[k] = out.card;
    var dk = SRS.dayKey(Date.now());
    var day = S.day[dk] || (S.day[dk] = { n: 0 });
    day.n++;
    SN.undo.push({ k: k, before: before });
    if (SN.undo.length > 30) SN.undo.shift();
    save();
    SN.i++; SN.shown = false; SN.graded++;
    render();
  }

  function undo() {
    if (!SN || !SN.undo.length) return;
    var it = SN.undo.pop();
    if (it.before) S.cards[it.k] = it.before; else delete S.cards[it.k];
    save();
    SN.i = Math.max(0, SN.i - 1);
    SN.shown = true;
    render();
  }

  function flip() {
    if (!SN || !SN.started) return;
    if (SN.tab !== "card" || SN.i >= SN.qlist.length) return;
    SN.shown = true;
    render();
  }

  /* ---------- 动作 ---------- */
  function act(a, el) {
    if (!SN) return;
    if (a === "close") { close(); return; }
    if (a.indexOf("tab:") === 0) {
      var tb = a.slice(4);
      SN.tab = tb;
      if (tb !== "card") SN.started = false;
      if (tb === "quiz") SN.quiz = null;
      render(); return;
    }
    if (a === "back") { SN.view = "list"; SN.wid = null; render(); return; }
    if (a.indexOf("open:") === 0) {
      SN.wid = a.slice(5); SN.view = "detail"; SN.reveal = {}; SN.mask = false;
      SN.tab = "learn";
      render();
      var b = $("#sn-body"); if (b) b.scrollTop = 0;
      return;
    }
    if (a === "mask") { SN.mask = !SN.mask; SN.reveal = {}; render(); return; }
    if (a.indexOf("reveal:") === 0) {
      if (!SN.mask) return;
      SN.reveal = SN.reveal || {};
      SN.reveal[a.slice(7)] = !SN.reveal[a.slice(7)];
      render(); return;
    }
    if (a.indexOf("recite:") === 0) {
      var w = a.slice(7), it = byWord[w];
      if (!it) return;
      SN.tab = "card";
      SN.qlist = (it.senses || []).map(function (s) { return { w: w, sid: s.id }; });
      SN.i = 0; SN.shown = false; SN.started = true; SN.undo = [];
      render(); return;
    }
    if (a === "qstart") { startQuiz(); return; }
    if (a.indexOf("pick:") === 0) { pick(+a.slice(5)); return; }
    if (a === "qnext") {
      if (!SN.quiz) return;
      SN.quiz.i++; SN.quiz.ans = null;
      render(); return;
    }
    if (a === "cstart") { startCard(); render(); return; }
    if (a === "flip") { flip(); return; }
    if (a === "g1") { grade(1); return; }
    if (a === "g2") { grade(2); return; }
    if (a === "g3") { grade(3); return; }
    if (a === "g4") { grade(4); return; }
    if (a === "undo") { undo(); return; }
    if (a.indexOf("cfg:") === 0) {
      var c = a.slice(4), key = c.slice(0, 2), delta = +c.slice(2);
      if (key === "nw") S.cfg.newPerDay = Math.max(0, Math.min(40, S.cfg.newPerDay + delta));
      if (key === "rv") S.cfg.revPerDay = Math.max(0, Math.min(300, S.cfg.revPerDay + delta));
      save(); render(); return;
    }
    if (a.indexOf("say:") === 0) {
      if (KY.app && KY.app.say) KY.app.say(a.slice(4));
      return;
    }
  }

  /* ---------- 键盘 ---------- */
  function keyAct(a) {
    if (!SN) return false;
    if (a === "sens.exit") { close(); return true; }
    if (SN.tab === "quiz") {
      if (!SN.quiz) { if (a === "sens.start") { startQuiz(); return true; } return false; }
      if (a === "sens.start") {
        if (SN.quiz.ans) { SN.quiz.i++; SN.quiz.ans = null; render(); }
        return true;
      }
      if (a === "sens.pickD") { pick(3); return true; }
      if (a === "sens.g1" || a === "sens.g2" || a === "sens.g3" || a === "sens.g4") {
        var n = { "sens.g1": 0, "sens.g2": 1, "sens.g3": 2, "sens.g4": 3 }[a];
        pick(n); return true;
      }
      return false;
    }
    if (SN.tab !== "card" || !SN.started) {
      if (a === "sens.start") {
        if (SN.tab !== "card") { SN.tab = "card"; }
        if (!SN.started) startCard();
        render(); return true;
      }
      return false;
    }
    if (SN.i >= SN.qlist.length) {
      if (a === "sens.start") { startCard(); render(); return true; }
      return false;
    }
    if (a === "sens.say") {
      var x = SN.qlist[SN.i];
      if (x && KY.app && KY.app.say) KY.app.say(x.w);
      return true;
    }
    if (a === "sens.flip") { flip(); return true; }
    if (a === "sens.start" || a === "sens.next") {
      if (!SN.shown) flip(); else grade(3);
      return true;
    }    if (a === "sens.g1") { if (SN.shown) grade(1); else flip(); return true; }
    if (a === "sens.g2") { if (SN.shown) grade(2); else flip(); return true; }
    if (a === "sens.g3") { if (SN.shown) grade(3); else flip(); return true; }
    if (a === "sens.g4") { if (SN.shown) grade(4); return true; }
    if (a === "sens.undo") { undo(); return true; }
    return false;
  }

  /* ---------- 事件 ---------- */
  document.addEventListener("input", function (e) {
    if (!SN) return;
    var t = e.target;
    if (t && t.id === "sn-q") {
      SN.q = t.value;
      var list = $("#sn-body");
      if (list && SN.view === "list") renderList(list);
    }
  });
  document.addEventListener("click", function (e) {
    if (!SN) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    var t = e.target.closest ? e.target.closest("[data-sens]") : null;
    if (!t || !t.dataset.sens) return;
    e.stopPropagation();
    act(t.dataset.sens, t);
  }, true);

  /* ---------- 给背诵中心 ---------- */
  function stats() {
    var st = load(), p = plan();
    return {
      totalWords: WORDS.length, totalSenses: TOTAL_SENSE,
      known: p.known, today: p.due.length + p.news.length,
      quizN: st.quiz.n, quizRight: st.quiz.right
    };
  }

  KY.senses = {
    open: open, close: close, isOpen: isOpen, render: render, stats: stats,
    act: act, keyAct: keyAct, pending: pending,
    data: DATA,
    _state: function () { return SN; },
    _store: function () { return load(); },
    _quiz: buildQuiz
  };
})(typeof window !== "undefined" ? window : globalThis);
