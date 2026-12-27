/* comp.js —— 考研英语二「作文训练」
 *
 * 定位：真题选择 → 限时写作 → 提交存档 → 历史复看。
 * 与阅读模块共用同一套东西：同一个 index.html、同一份 doc（study.json / 云端 states.doc）、
 * 同一个用户体系；不新建账号、不新建存储。
 *
 * 数据落在 doc.comp（由 store.js 负责落盘与云同步）：
 *   { v, attempts:[], templates:[], errors:[], vocab:[], improvements:[], memos:[], ui:{} }
 *
 * 一条 attempt 同时承担「草稿」与「已交卷」两种状态（status: draft / submitted）：
 *   - 草稿就地更新，不产生历史；
 *   - 交卷时把 status 改成 submitted，下次再写新建一条 —— 历史永不被覆盖。
 *
 * 计时规则（按规格书 §5）：
 *   - 开始记 startedAt，暂停把已用时间累进 accum；
 *   - **刷新/离开页面期间继续计时**，同时记 leaves（离开次数），不偷偷清零；
 *   - 重置只清当前计时，resets 累加，不影响已用总时长统计口径。
 */
(function (root) {
  "use strict";

  var D = root.__KY__ || {};
  var BANK = (D.writing && D.writing.items) || [];
  var KB = "ky2:";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  };

  function ls(k, d) { try { var v = localStorage.getItem(KB + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function ss(k, v) { try { localStorage.setItem(KB + k, JSON.stringify(v)); } catch (e) {} }

  /* ---------------- 数据 ---------------- */
  var C = null;            // 全量数据
  var VIEW = "list";       // list | write | history | attempt
  var CUR = null;          // 当前正在写的 attempt
  var SHOW = null;         // 只看页正在看的那条
  var TICK = null;         // 计时器 interval
  var FIL = { type: "all", year: "all", done: "all" };
  var toastT = null;

  function blank() {
    return { v: 1, attempts: [], templates: [], errors: [], vocab: [], improvements: [], memos: [], imports: [], essays: {}, ui: {} };
  }
  function norm(o) {
    var c = blank();
    if (!o || typeof o !== "object") return c;
    c.v = o.v || 1;
    ["attempts", "templates", "errors", "vocab", "improvements", "memos", "imports"].forEach(function (k) {
      c[k] = Array.isArray(o[k]) ? o[k] : [];
    });
    c.essays = o.essays && typeof o.essays === "object" && !Array.isArray(o.essays) ? o.essays : {};
    c.ui = o.ui && typeof o.ui === "object" ? o.ui : {};
    return c;
  }
  function load() {
    if (C) return C;
    C = norm(ls("comp", null));
    return C;
  }
  function save() {
    if (!C) return;
    ss("comp", C);
    if (root.KY && root.KY.store && root.KY.store.syncComp) {
      try { root.KY.store.syncComp(C); } catch (e) {}
    }
  }
  function uid(p) {
    return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function qById(id) {
    for (var i = 0; i < BANK.length; i++) if (BANK[i].id === id) return BANK[i];
    return null;
  }
  function attemptsOf(qid) {
    return load().attempts.filter(function (a) { return a.qid === qid && a.status === "submitted"; });
  }
  function draftOf(qid) {
    for (var i = 0; i < load().attempts.length; i++) {
      var a = load().attempts[i];
      if (a.qid === qid && a.status === "draft") return a;
    }
    return null;
  }

  /* ---------------- 词数 / 时间 ---------------- */
  function wordCount(t) {
    var s = String(t || "").trim();
    if (!s) return 0;
    return s.split(/\s+/).filter(function (w) { return /[A-Za-z0-9]/.test(w); }).length;
  }
  function elapsedOf(a, now) {
    var t = a.t || {};
    return (t.accum || 0) + (t.running ? Math.max(0, (now || Date.now()) - (t.startedAt || 0)) : 0);
  }
  function mmss(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
  }
  function humanMs(ms) {
    var m = Math.round(ms / 60000);
    return m < 1 ? "不足 1 分钟" : m + " 分钟";
  }
  function fmtTime(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  /* 「2 分钟前」这种，列表顶部的「继续上次批改」用 */
  function agoOf(ts) {
    var d = Date.now() - (ts || 0);
    if (!ts) return "";
    if (d < 60000) return "刚刚";
    if (d < 3600000) return Math.floor(d / 60000) + " 分钟前";
    if (d < 86400000) return Math.floor(d / 3600000) + " 小时前";
    return Math.floor(d / 86400000) + " 天前";
  }
  function limitOf(q) {
    var wl = (q && q.word_limit) || {};
    var ms = wl.text ? 0 : 0;
    return ms;
  }
  /* 默认时长：小作文 15 分、大作文 25 分（规格书 §4.3），可按题目覆盖 */
  function defaultLimit(q) {
    if (q && q.limit_ms) return q.limit_ms;
    return (q && q.type === "small" ? 15 : 25) * 60000;
  }

  /* ---------------- AI 批改（DeepSeek，两段式） ----------------
   * 第一段：按 comp_prompts.grade 出结构化批改；
   * 第二段：按 comp_prompts.review 逐条裁决（keep/drop/fix）+ 补漏；
   * 客户端只做机械校验（原文能否定位、字段是否齐全），不改写结论。
   * Key 沿用阅读模块的设置（localStorage ky2:settings），与做题 AI 同一条通道。
   */
  var PROMPT = (root.KY && root.KY.compPrompt) || null;

  /* ---------------- R7：提示词覆盖层 ----------------
   * 内置提示词写死在 comp_prompts.js（改一个字就要重新构建 + 部署）。
   * 这里只在本机 localStorage 存一份覆盖：没覆盖就用内置，随时可恢复、导出备份。
   * 保存前有一道硬校验（关键字段/约束不能丢），免得把提示词改成模型看不懂的东西。 */
  var POVR_KEY = "ky2:compPrompt";
  var P_KINDS = [["grade", "批改"], ["review", "复核"], ["tplcheck", "模板校验"], ["memochk", "默写复核"], ["var", "替换词组"]];
  function povr() {
    try { return JSON.parse(localStorage.getItem(POVR_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function povrSave(o) {
    try { localStorage.setItem(POVR_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function promptOf(kind) {
    var o = povr()[kind];
    return (o && o.text) ? o.text : ((PROMPT && PROMPT[kind]) || "");
  }
  /* 内置版本串是「grade-v1.0 / review-v1.0 / …」，单份要拆出自己那一截 */
  function baseVer(kind) {
    var v = (PROMPT && PROMPT.version) || "v1.0";
    var m = v.match(new RegExp(kind + "-(v[0-9.]+)"));
    return m ? m[1] : "v1.0";
  }
  function promptVer(kind) {
    var o = povr()[kind];
    if (o && o.text) return baseVer(kind) + "-u" + (o.n || 1);
    return baseVer(kind);
  }
  function promptSet(kind, text, why) {
    var o = povr();
    var n = (o[kind] && o[kind].n ? o[kind].n : 0) + 1;
    o[kind] = { text: text, n: n, base: baseVer(kind), why: why || "", at: Date.now() };
    povrSave(o);
  }
  function promptReset(kind) {
    var o = povr();
    delete o[kind];
    povrSave(o);
  }
  /* 硬门槛：关键字段丢了就不许存（各提示词要求不同） */
  function promptCheck(kind, text) {
    var miss = [];
    var t = String(text || "");
    if (t.length < 80) miss.push("内容太短（< 80 字符）");
    if (kind === "grade") {
      if (t.indexOf("error_type") < 0) miss.push("缺 error_type 枚举");
      if (!/只输出[^，。；\n]{0,8}(JSON|json)|仅输出[^，。；\n]{0,8}JSON/i.test(t)) miss.push("缺「只输出 JSON」约束");
      if (t.indexOf("estimated_score") < 0) miss.push("缺 estimated_score");
    }
    if (kind === "review" && t.indexOf("verdict") < 0) miss.push("缺 verdict");
    if (kind === "tplcheck" && t.indexOf("verdict") < 0) miss.push("缺 verdict");
    if (kind === "memochk" && !/\bok\b/.test(t)) miss.push("缺 ok 字段");
    if (kind === "var" && t.indexOf("alts") < 0) miss.push("缺 alts 字段");
    return miss;
  }
  var GRADING = {};        // attemptId -> "grade" | "review"

  function aiSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem("ky2:settings") || "{}") || {}; } catch (e) { s = {}; }
    return {
      key: s.apiKey || "",
      base: String(s.baseUrl || "https://api.deepseek.com").replace(/\/+$/, ""),
      model: s.modelWord || "deepseek-chat"
    };
  }

  /* ---- 默写快捷键（R3）：与阅读模块共用同一份键位设置（localStorage ky2:settings.keys） ---- */
  function keyMapNow() {
    var K = root.KY && root.KY.keys;
    if (!K) return {};
    var s = {};
    try { s = JSON.parse(localStorage.getItem("ky2:settings") || "{}") || {}; } catch (e) { s = {}; }
    return K.apply(K.defaults(), s.keys || {});
  }
  function kLab(id) {
    var K = root.KY && root.KY.keys;
    if (!K) return "";
    return K.label(keyMapNow()[id] || "");
  }
  /* 返回 "memo.xxx"。同时接受两套写法：归一后的组合键，以及字面单字符（"?" 会被 fromEvent 写成 Shift+?） */
  function memoKeyAct(e) {
    var K = root.KY && root.KY.keys;
    if (!K) return "";
    var cands = [];
    var normed = K.norm(K.fromEvent(e) || "");
    if (normed) cands.push(normed);
    var raw = String(e.key == null ? "" : e.key);
    if (raw) {
      var n2 = K.norm(raw);
      if (n2 && cands.indexOf(n2) < 0) cands.push(n2);
    }
    var map = keyMapNow(), list = K.list;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.scope !== "memo" || !map[a.id]) continue;
      if (cands.indexOf(map[a.id]) >= 0) return a.id;
    }
    return "";
  }

  async function dsCall(system, user, tag) {
    var cfg = aiSettings();
    if (!cfg.key) throw new Error("还没配置 DeepSeek API Key：点右上角 ⚙ 填入后重试");
    if (!promptOf("grade")) throw new Error("提示词模块没加载（comp_prompts.js）");
    var body = JSON.stringify({
      model: cfg.model,
      temperature: 0.2,
      max_tokens: 4000,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }]
    });
    var lastErr = null;
    for (var i = 0; i < 2; i++) {
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, 120000) : 0;
      try {
        var res = await fetch(cfg.base + "/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
          body: body,
          signal: ctrl ? ctrl.signal : undefined
        });
        if (tm) clearTimeout(tm);
        if (!res.ok) {
          var detail = (await res.text()).slice(0, 160);
          if (res.status >= 500 && i === 0) { lastErr = new Error("API " + res.status); continue; }
          throw new Error("API " + res.status + " " + detail);
        }
        var data = await res.json();
        var txt = (data.choices && data.choices[0] && data.choices[0].message.content) || "";
        return { text: txt, model: cfg.model, usage: data.usage || {} };
      } catch (e) {
        if (tm) clearTimeout(tm);
        var msg = String((e && e.message) || e);
        if (e && e.name === "AbortError") throw new Error("请求超时（120 秒）。可重试，或把模型换成 deepseek-chat");
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
          throw new Error("连不上 " + cfg.base + "（网络被拦或 OpenAI 兼容地址不对，不是 Key 的问题）");
        }
        if (/^API 4\d\d/.test(msg)) throw e;
        lastErr = e;
      }
    }
    throw lastErr || new Error("调用失败");
  }

  /* 去掉 ```json 围栏与前后闲话，再解析 */
  function parseJSON(text) {
    var s = String(text || "").trim();
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
    var i = s.indexOf("{"), j = s.lastIndexOf("}");
    if (i > 0 || (j >= 0 && j < s.length - 1)) s = s.slice(i, j + 1);
    var obj = JSON.parse(s);
    if (!obj || typeof obj !== "object") throw new Error("返回的不是 JSON 对象");
    return obj;
  }

  function normForFind(s) {
    return String(s || "")
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ")
      .toLowerCase();
  }
  /* 在原文里找 original 的位置：先原样，再忽略大小写/引号/连字符/空白 */
  function findSpan(text, orig) {
    var o = String(orig || "").trim();
    if (!o) return -1;
    var idx = text.indexOf(o);
    if (idx >= 0) return idx;
    var lt = text.toLowerCase(), lo = o.toLowerCase();
    idx = lt.indexOf(lo);
    if (idx >= 0) return idx;
    /* 归一化后长度会变，按"逐段折叠空白"的方式做一次宽松匹配 */
    var nText = normForFind(text), nOrig = normForFind(o);
    var p = nText.indexOf(nOrig);
    if (p < 0) return -1;
    /* 把归一化位置映射回原文：累加非空白字符计数 */
    var count = 0, start = -1;
    for (var k = 0; k < text.length; k++) {
      if (start < 0 && count === p) start = k;
      if (count >= p + nOrig.length) break;
      if (!/\s/.test(text[k])) count++;
    }
    return start >= 0 ? start : -1;
  }

  function buildGradeUser(q, a) {
    var wl = q.word_limit || {};
    var reqs = (q.requirements || []).map(function (r, i) { return (i + 1) + ") " + r; }).join("\n");
    var tpl = load().templates || [];
    var lines = [];
    lines.push("【题目】" + (q.title || "") + "（考研英语二，" + (q.type === "small" ? "应用文/小作文" : "图表/大作文") + "）");
    lines.push("");
    lines.push("题目原文：");
    lines.push(String(q.prompt_en || "").trim());
    lines.push("");
    lines.push("题目要求（requirements，必须逐项核对，不得增删或改写编号）：");
    lines.push(reqs || "（本题未解析出编号要求，请按题干自行核对，但不要新增题目没有的要求）");
    lines.push("");
    lines.push("词数要求：" + (wl.text || "题干未标注") +
      (wl.min ? "（约 " + wl.min + "–" + wl.max + " 词）" : ""));
    lines.push("分值：" + (q.points || (q.type === "small" ? 10 : 15)) + " 分");
    if (q.figure_note_zh) lines.push("图意（辅助理解，不是写作要求）：" + q.figure_note_zh);
    lines.push("");
    lines.push("学生个人模板库（可选复用；为空表示学生还没有积累）：");
    lines.push(tpl.length ? tpl.slice(0, 40).map(function (t) {
      return "- " + (t.cue_zh || "") + " → " + (t.english || "");
    }).join("\n") : "（空）");
    lines.push("");
    lines.push("学生作文（词数 " + wordCount(a.text) + "）：");
    lines.push("<<<");
    /* 右对齐署名会留一长串空格，喂给模型前压成一个：省 token，也更像正常作文 */
    lines.push(String(a.text || "").replace(/[ \t]{2,}/g, " ").trim());
    lines.push(">>>");
    lines.push("");
    lines.push("请按系统提示的要求批改，只输出 JSON。");
    return lines.join("\n");
  }

  function buildReviewUser(q, a, result) {
    var reqs = (q.requirements || []).map(function (r, i) { return (i + 1) + ") " + r; }).join("\n");
    return [
      "【题目】" + (q.title || ""),
      String(q.prompt_en || "").trim(),
      "",
      "题目要求：",
      reqs || "（无）",
      "",
      "学生作文：",
      "<<<",
      String(a.text || "").trim(),
      ">>>",
      "",
      "第一轮批改结果：",
      "<<<",
      JSON.stringify(result),
      ">>>",
      "",
      "请逐条裁决并只输出 JSON。"
    ].join("\n");
  }

  /* 机械校验：只判断"这条错误在原文里能不能定位"和字段是否齐全，不改语义 */
  function checkCorrections(essay, list) {
    var out = [], unlocated = 0;
    (Array.isArray(list) ? list : []).forEach(function (c, i) {
      if (!c || !c.original) return;
      var span = findSpan(essay, c.original);
      var item = {
        id: String(c.id || ("G" + (i + 1))),
        original: String(c.original),
        corrected: String(c.corrected == null ? "" : c.corrected),
        error_type: String(c.error_type || "grammar"),
        explanation_zh: String(c.explanation_zh || ""),
        severity: c.severity === "minor" ? "minor" : "major",
        confidence: typeof c.confidence === "number" ? c.confidence : null,
        from_review: c.from_review ? 1 : 0,
        review_note: c.review_note || "",
        start: span,
        status: "pending"
      };
      if (span < 0) { item.unlocated = 1; unlocated++; }
      out.push(item);
    });
    return { list: out, unlocated: unlocated };
  }

  function mergeReview(result, review) {
    var es = String(result.__essay || "");
    var keep = {}, stats = { keep: 0, drop: 0, fix: 0, missed: 0 };
    (Array.isArray(review && review.error_verdicts) ? review.error_verdicts : []).forEach(function (v) {
      if (!v || !v.id) return;
      if (v.verdict === "drop") { keep[v.id] = "drop"; stats.drop++; }
      else if (v.verdict === "fix") { keep[v.id] = { corrected: v.corrected || "", reason: v.reason_zh || "" }; stats.fix++; }
      else { keep[v.id] = "keep"; stats.keep++; }
    });
    var list = (result.grammar_corrections || []).filter(function (c) {
      var k = keep[c.id];
      if (k === "drop") return false;
      if (k && k.corrected) { c.corrected = k.corrected; c.review_note = k.reason; }
      return true;
    });
    /* 复核补漏的，接着编号 */
    var n = list.length;
    (Array.isArray(review && review.missed_errors) ? review.missed_errors : []).forEach(function (c) {
      if (!c || !c.original) return;
      n++;
      c.id = "R" + n;
      c.from_review = 1;
      list.push(c);
      stats.missed++;
    });
    return { list: list, stats: stats };
  }

  async function gradeAttempt(a, force) {
    var q = qById(a.qid);
    if (!q) { toast("找不到题目数据"); return; }
    if (!String(a.text || "").trim()) { toast("作文还是空的"); return; }
    if (GRADING[a.id]) return;
    if (a.grade && !force) return;
    GRADING[a.id] = "grade";
    a.gradeErr = "";
    a.gradeStatus = "grade";
    renderAttempt();
    try {
      var r1 = await dsCall(promptOf("grade"), buildGradeUser(q, a), "grade");
      var obj1 = parseJSON(r1.text);
      if (!obj1.estimated_score && !obj1.grammar_corrections) throw new Error("返回缺少必要字段（estimated_score / grammar_corrections）");
      obj1.__essay = String(a.text);

      GRADING[a.id] = "review";
      a.gradeStatus = "review";
      renderAttempt();
      var r2 = null, revObj = null, revErr = "";
      try {
        r2 = await dsCall(promptOf("review"), buildReviewUser(q, a, obj1), "review");
        revObj = parseJSON(r2.text);
      } catch (e2) {
        revErr = String((e2 && e2.message) || e2);   // 复核失败保留一轮结果，但明确标出来
      }

      var merged = revObj ? mergeReview(obj1, revObj) : { list: obj1.grammar_corrections || [], stats: null };
      var checked = checkCorrections(String(a.text), merged.list);

      a.grade = {
        v: 1,
        ver: promptVer("grade"),
        model: r1.model,
        at: Date.now(),
        result: {
          schema_version: obj1.schema_version || "1.0",
          estimated_score: obj1.estimated_score || null,
          dimensions: obj1.dimensions || null,
          content_review: obj1.content_review || null,
          content_improvements: obj1.content_improvements || [],
          minimal_corrected_essay: String(obj1.minimal_corrected_essay || ""),
          polished_reference_essay: String(obj1.polished_reference_essay || ""),
          template_candidates: obj1.template_candidates || [],
          vocabulary_candidates: obj1.vocabulary_candidates || [],
          summary: String(obj1.summary || "")
        },
        corrections: checked.list,
        unlocated: checked.unlocated,
        review: revObj ? { stats: merged.stats, notes: revObj.essay_notes || {}, summary: revObj.summary || "", ver: promptVer("review") } : null,
        reviewErr: revErr,
        usage: { grade: r1.usage || {}, review: (r2 && r2.usage) || {} }
      };
      a.gradeStatus = "done";
      a.updatedAt = Date.now();
      a.rev = (a.rev || 1) + 1;
      save();
    } catch (e) {
      a.gradeStatus = "error";
      a.gradeErr = String((e && e.message) || e);
    } finally {
      delete GRADING[a.id];
      renderAttempt();
    }
  }

  /* ---------------- 视图 ---------------- */
  function el() { return $("#comp"); }
  function isOpen() { var e = el(); return !!e && !e.hidden; }

  /* ---------------- 视图栈（R5） ----------------
   * 以前 back 一律回 list：从批改报告点进「积累 / 错题本」，再返回报告就没了，
   * 只能「历史作答 → 找那一篇 → 点开」三步。现在进子视图时把当前视图压栈，
   * 返回 = 弹栈；栈只存视图名和 id，刷新、关面板重开都能沿用。 */
  function pushNav() {
    var st = (C.ui.stack = C.ui.stack || []);
    var x = {
      v: VIEW,
      aid: (VIEW === "attempt" && SHOW && SHOW.id) || (VIEW === "write" && CUR && CUR.aid) || ""
    };
    var last = st[st.length - 1];
    if (last && last.v === x.v && last.aid === x.aid) return;
    st.push(x);
    if (st.length > 20) st.shift();
    save();
  }
  function navTo(v) { pushNav(); VIEW = v; }
  function popNav() {
    var st = (C.ui.stack = C.ui.stack || []);
    return st.length ? st.pop() : null;
  }

  function open() {
    load();
    var e = el();
    if (!e) return;
    e.hidden = false;
    document.body.classList.add("locked");
    document.body.classList.add("comp-open");
    e.classList.remove("w-fold");
    delete e.dataset.foldedOnce;
    /* 回到上次的视图：优先「正在看的批改报告」，其次没写完的草稿，再次账本 */
    var last = C.ui && C.ui.lastQid;
    var dr = last ? draftOf(last) : null;
    var la = (C.ui && C.ui.lastView === "attempt" && C.ui.lastAttemptId)
      ? load().attempts.filter(function (a) { return a.id === C.ui.lastAttemptId; })[0]
      : null;
    if (la) {
      SHOW = la; CUR = null; VIEW = "attempt";
    } else if (C.ui && C.ui.lastView === "write" && dr) {
      CUR = dr;
      VIEW = "write";
    } else if (C.ui && ["tpl", "err", "imp", "vocab", "history"].indexOf(C.ui.lastView) >= 0) {
      CUR = null; VIEW = C.ui.lastView;
    } else {
      CUR = null;
      VIEW = "list";
    }
    render();
    if (CUR && CUR.t && CUR.t.running) startTick();
    restoreScroll();
  }
  function close() {
    stopTick();
    var e = el();
    if (e) { e.hidden = true; e.classList.remove("w-fold"); delete e.dataset.foldedOnce; }
    document.body.classList.remove("locked");
    document.body.classList.remove("comp-open");
    if (window.KY && KY.dict) { try { KY.dict.close(); } catch (err) {} }
    /* 记住这次停在哪：报告页连 id 一起记，重开能直接回来（以前清空 → 一定回列表） */
    if (C) {
      C.ui.lastView = VIEW || "list";
      if (VIEW === "attempt" && SHOW) C.ui.lastAttemptId = SHOW.id;
      saveScroll();
      save();
    }
    renderHeaderBadge();
  }
  function scrollKey() { return VIEW + (VIEW === "attempt" && SHOW ? ":" + SHOW.id : ""); }
  function saveScroll() {
    var w = el() && el().querySelector(".cw-wrap");
    if (!w || !C) return;
    var m = (C.ui.scroll = C.ui.scroll || {});
    m[scrollKey()] = w.scrollTop;
    var keys = Object.keys(m);
    if (keys.length > 20) delete m[keys[0]];
  }
  function restoreScroll() {
    var y = (C.ui.scroll || {})[scrollKey()];
    if (!y) return;
    setTimeout(function () {
      var w = el() && el().querySelector(".cw-wrap");
      if (w) w.scrollTop = y;
    }, 0);
  }

  /* 所有面板重绘都走这里。
     原来每处都是 el().innerHTML = ...，而真正的滚动容器是内部的 .cw-wrap ——
     它被整体换掉，滚动位置就回到顶上了（点「加入错题本」「保存模板」时最明显）。
     这里在换之前记下 .cw-wrap / .cw-prompt / .cw-editor 的滚动位置，换完再写回去；
     切换视图时不恢复（新页面本来就该从顶部开始看）。 */
  function paint(html) {
    var e = el();
    if (!e) return;
    var prev = e.querySelector(".cw-wrap");
    var top = prev ? prev.scrollTop : 0;
    var pp = e.querySelector(".cw-prompt"), ptop = pp ? pp.scrollTop : 0;
    var pe = e.querySelector(".cw-editor"), etop = pe ? pe.scrollTop : 0;
    var key = String(VIEW) + "|" + (VIEW === "attempt" ? (CUR && CUR.aid || "") : "") +
      "|" + (VIEW === "tpl" ? (TFIL.scope + TFIL.cat + TFIL.q) : "");
    var same = e.dataset.paintKey === key;
    e.dataset.paintKey = key;
    e.innerHTML = html;
    if (!same) return;
    var nw = e.querySelector(".cw-wrap"); if (nw) nw.scrollTop = top;
    var np = e.querySelector(".cw-prompt"); if (np) np.scrollTop = ptop;
    var ne = e.querySelector(".cw-editor"); if (ne) ne.scrollTop = etop;
  }

  /* 搜索框统一绑定（R8）：输入只换列表容器，绝不重建输入框。
     中文输入法在 composition 阶段若 input 的 DOM 被换掉，候选窗会消失、手机上键盘会收起，
     表现就是「搜不了中文」。这里拼音阶段一律不筛，compositionend 补一次；
     其余按键 120ms 防抖（147 条模板时不至于每键全量重排）。 */
  function bindSearch(sel, state, key, rows, listId, nId) {
    var box = $(sel);
    if (!box) return;
    var tm = null, comp = false;
    function apply() {
      state[key] = box.value;
      var l = document.getElementById(listId);
      if (l) l.innerHTML = rows();
      var n = document.getElementById(nId);
      if (n) {
        var c = l ? l.querySelectorAll(".cw-bi, .cw-cat-li, .cw-tpl").length : 0;
        var qq = box.value.trim();
        n.textContent = qq ? ("找到 " + c + " 条") : "";
        n.className = "cw-sn" + (qq && !c ? " none" : "");
      }
    }
    box.addEventListener("compositionstart", function () { comp = true; });
    box.addEventListener("compositionend", function () { comp = false; clearTimeout(tm); apply(); });
    box.addEventListener("input", function () {
      if (comp) return;                       // 拼音还没上屏，不筛
      clearTimeout(tm);
      tm = setTimeout(apply, 120);
    });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && box.value) { e.preventDefault(); box.value = ""; clearTimeout(tm); apply(); }
    });
    if (box.value.trim()) apply();
  }

  function render() {
    var e = el();
    if (!e) return;
    if (VIEW === "write") return renderWrite();
    if (VIEW === "history") return renderHistory();
    if (VIEW === "tpl") return renderTpl();
    if (VIEW === "err") return renderErr();
    if (VIEW === "imp") return renderImp();
    if (VIEW === "vocab") return renderVocab();
    if (VIEW === "memo") return renderMemo();
    if (VIEW === "attempt") return renderAttempt();
    return renderList();
  }

  /* ---- 列表：真题选择 ---- */
  function years() {
    var ys = [];
    BANK.forEach(function (q) { if (ys.indexOf(q.year) < 0) ys.push(q.year); });
    ys.sort(function (a, b) { return b - a; });
    return ys;
  }
  function filtered() {
    return BANK.filter(function (q) {
      if (FIL.type !== "all" && q.type !== FIL.type) return false;
      if (FIL.year !== "all" && String(q.year) !== String(FIL.year)) return false;
      if (FIL.done === "done" && !attemptsOf(q.id).length) return false;
      if (FIL.done === "todo" && attemptsOf(q.id).length) return false;
      return true;
    });
  }
  function renderList() {
    var ys = years();
    var list = filtered();
    var done = BANK.filter(function (q) { return attemptsOf(q.id).length; }).length;
    var html = '';
    html += '<div class="cw-head">' +
      '<button class="mini" data-c="close">← 返回</button>' +
      '<div class="cw-title">作文训练</div>' +
      '<div class="cw-tabs">' +
        ['all:全部', 'small:小作文', 'big:大作文'].map(function (x) {
          var k = x.split(":")[0];
          return '<button data-c="type" data-v="' + k + '"' + (FIL.type === k ? ' class="on"' : "") + '>' + x.split(":")[1] + "</button>";
        }).join("") +
      '</div>' +
      '<div class="cw-prog">已练 <b>' + done + "</b>/" + BANK.length + " 篇</div>" +
      '<button class="mini" data-c="history">历史作答 <b>' + load().attempts.filter(function (a) { return a.status === "submitted"; }).length + "</b></button>" +
      '<button class="mini" data-c="more">积累</button>' +
      '</div>';
    /* 误触回到列表时的补救入口：一步回上次的报告，不用去历史里翻 */
    var la = C.ui.lastAttemptId
      ? load().attempts.filter(function (a) { return a.id === C.ui.lastAttemptId && a.status === "submitted"; })[0]
      : null;
    if (la) {
      var lq = qById(la.qid);
      html += '<div class="cw-resume">' +
        '<button class="mini primary" data-c="resume" data-id="' + esc(la.id) + '">↩ 继续上次批改 · ' +
          esc((lq && lq.title) || la.qid) + "（" + esc(agoOf(la.submittedAt || la.updatedAt)) + '）</button>' +
        "</div>";
    }
    html += '<div class="cw-filters">' +
      '<div class="cw-years cw-years-x">' +
      '<button data-c="year" data-v="all" class="cw-chip' + (FIL.year === "all" ? " on" : "") + '">全部年份</button>' +
      ys.map(function (y) {
        return '<button data-c="year" data-v="' + y + '" class="cw-chip' + (String(FIL.year) === String(y) ? " on" : "") + '">' + y + "</button>";
      }).join("") +
      "</div>" +
      '<span class="cw-sep"></span>' +
      '<button data-c="done" data-v="all" class="cw-chip' + (FIL.done === "all" ? " on" : "") + '">不限</button>' +
      '<button data-c="done" data-v="todo" class="cw-chip' + (FIL.done === "todo" ? " on" : "") + '">未写</button>' +
      '<button data-c="done" data-v="done" class="cw-chip' + (FIL.done === "done" ? " on" : "") + '">已写</button>' +
      '</div>';

    if (!BANK.length) {
      html += '<div class="empty">题库没有加载：构建时未找到写作真题数据。<br>先跑 <code>python tools/fetch_writing.py</code> 再 <code>python app/build.py</code>。</div>';
    } else if (!list.length) {
      html += '<div class="empty">这个筛选下没有题目。</div>';
    } else {
      html += '<div class="cw-grid">' + list.map(function (q) {
        var n = attemptsOf(q.id).length;
        var dr = draftOf(q.id);
        var wl = q.word_limit || {};
        var badge = n ? '<span class="cw-badge done">已写 ' + n + "</span>"
          : dr ? '<span class="cw-badge draft">草稿</span>' : "";
        return '<button class="cw-q" data-c="pick" data-qid="' + esc(q.id) + '">' +
          '<div class="cw-q-top"><b>' + q.year + "</b>" +
            '<span class="cw-kind ' + (q.type === "small" ? "s" : "b") + '">' + (q.type === "small" ? "小作文" : "大作文") + "</span>" +
            badge +
          "</div>" +
          '<div class="cw-q-line">' + esc(firstLine(q)) + "</div>" +
          '<div class="cw-q-meta">' +
            (wl.text ? esc(wl.text) : "题干未标词数") +
            (q.points ? " · " + q.points + " 分" : "") +
            " · 建议 " + Math.round(defaultLimit(q) / 60000) + " 分钟" +
          "</div>" +
        "</button>";
      }).join("") + "</div>";
    }
    html += '<div class="cw-foot">题库：2010–2026 英语二写作真题 ' + BANK.length + " 篇；题干取自懒笔记原页，逐条可溯源（点开题目看来源）。</div>";
    paint('<div class="cw-wrap">' + html + "</div>");
  }
  function firstLine(q) {
    var p = String(q.prompt_en || "").replace(/\s+/g, " ").trim();
    p = p.replace(/^Directions:\s*/i, "");
    return p.length > 90 ? p.slice(0, 88) + "…" : p;
  }

  /* ---- 写作页 ---- */
  function newAttempt(q) {
    var a = {
      id: uid("a_"), qid: q.id, year: q.year, part: q.part, type: q.type,
      text: "", wc: 0, status: "draft", createdAt: Date.now(), updatedAt: Date.now(), rev: 1,
      t: { limit: defaultLimit(q), accum: 0, running: false, startedAt: 0, resets: 0, leaves: 0 }
    };
    load().attempts.push(a);
    return a;
  }
  function pickQuestion(qid) {
    var q = qById(qid);
    if (!q) return;
    var a = draftOf(qid);
    if (!a) a = newAttempt(q);
    pushNav();
    CUR = a;
    VIEW = "write";
    C.ui.lastView = "write";
    C.ui.lastQid = qid;
    save();
    render();
    if (a.t && a.t.running) startTick();
  }

  function renderWrite() {
    var a = CUR;
    if (!a) { VIEW = "list"; return render(); }
    var q = qById(a.qid) || { title: a.title || a.qid, prompt_en: "", requirements: [], images: [] };
    var wl = q.word_limit || {};
    var wc = wordCount(a.text);
    var el2 = Math.round(elapsedOf(a) / 1000);
    var left = Math.max(0, (a.t.limit || 0) - elapsedOf(a));
    var over = elapsedOf(a) > (a.t.limit || 0);
    var html = '';
    var folded = el() && el().classList.contains("w-fold");
    html += '<div class="cw-head cw-head-w">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">' + esc(q.title) +
        '<small>' + (wl.text ? esc(wl.text) : "题干未标词数") + (q.points ? " · " + q.points + " 分" : "") + "</small></div>" +
      '<button class="mini cw-fold" data-c="fold" title="题目原文收起 / 展开">' +
        (folded ? "题目 ▴" : "题目 ▾") + "</button>" +
      '<div class="cw-timer" id="cw-timer">' +
        '<span class="cw-clock' + (over ? " over" : "") + '" id="cw-clock">' + mmss(over ? elapsedOf(a) : left) + "</span>" +
        '<span class="cw-clock-lab" id="cw-clock-lab">' + (over ? "已超时" : "剩余") + "</span>" +
        '<button class="mini" data-c="startpause">' + (a.t.running ? "暂停" : (elapsedOf(a) ? "继续" : "开始")) + "</button>" +
        '<button class="mini" data-c="reset">重置</button>' +
        '<button class="mini cw-cfg" data-c="clock-cfg" title="自定义本次倒计时分钟数">⏱ ' + Math.round((a.t.limit || 0) / 60000) + "′</button>" +
        '<button class="mini cw-cfg" data-c="calib" title="校准「已用多久」和「总时长」">校准</button>' +
      "</div>" +
      "</div>";

    html += '<div class="cw-body">';
    html += '<div class="cw-prompt">';
    html += '<div class="cw-sec-t">题目原文<span class="dim">（逐字取自原页）</span></div>';
    html += '<div class="cw-dir">' + esc(q.prompt_en || "（本题题干缺失）") + "</div>";
    if (q.images && q.images.length) {
      html += '<div class="cw-figs">' + q.images.map(function (src) {
        return '<img src="' + esc(typeof src === "string" ? src : src.url) + '" alt="题目配图">';
      }).join("") + "</div>";
    }
    /* R7：图意默认折叠——大作文第一段就是描述图表，先把中文摆出来等于把答案给了。
       兜底：万一以后出现「只有图意、没有图」的题，仍然直接显示，不然题干是空的。 */
    if (q.figure_note_zh) {
      var hasFig = !!(q.images && q.images.length);
      if (C.ui.figNote || !hasFig) {
        html += '<div class="cw-note"><b>图意</b>' + esc(q.figure_note_zh) + "</div>";
        if (hasFig) html += '<div class="cw-note-fold"><button class="mini" data-c="fig-note">收起图意</button></div>';
      } else {
        html += '<div class="cw-note-fold"><button class="mini" data-c="fig-note">显示图意（辅助）</button>' +
          '<span class="cw-hint">先自己看图——这段是写完之后对照用的</span></div>';
      }
    }
    if (q.requirements && q.requirements.length) {
      html += '<div class="cw-reqs"><b>本题要求</b><ol>' + q.requirements.map(function (r) {
        return "<li>" + esc(r) + "</li>";
      }).join("") + "</ol></div>";
    }
    html += '<div class="cw-src">来源：<a href="' + esc(q.source_url || "#") + '" target="_blank" rel="noopener">' + esc(q.source_url || "") + "</a>" +
      (q.essay_ref ? ' <button class="mini" data-c="essay-open" data-qid="' + esc(q.id) + '">参考范文</button>' +
        ' <button class="mini" data-c="memo-full" data-qid="' + esc(q.id) + '">默写参考范文</button>' : "") +
      "</div>";
    html += "</div>";

    html += '<div class="cw-editor">' +
      '<div class="cw-aln">' +
        '<span class="cw-aln-lab">本行</span>' +
        '<button class="mini cw-aln-b" data-c="aln-l" title="当前段落靠左（Alt+L）">靠左</button>' +
        '<button class="mini cw-aln-b" data-c="aln-c" title="当前段落居中（Alt+C）">居中</button>' +
        '<button class="mini cw-aln-b" data-c="aln-r" title="当前段落靠右（Alt+R）—— 署名用这个">靠右</button>' +
        '<button class="mini cw-aln-b" data-c="indent" title="所有非空段落段首空 2 格（Tab 也可以）">空 2 格</button>' +
        '<span class="cw-aln-hint">署名点「靠右」；Tab 缩进</span>' +
      "</div>" +
      '<textarea id="cw-text" class="cw-text" spellcheck="false" placeholder="在这里写英文作文。草稿会自动保存，刷新不会丢。">' + esc(a.text) + "</textarea>" +
      "</div>";
    html += "</div>";

    html += '<div class="cw-bot">' +
      '<div class="cw-stat"><b id="cw-wc">' + wc + "</b> 词" +
        (wl.min ? '<span class="cw-range">建议 ' + wl.min + "–" + wl.max + "</span>" : '<span class="cw-range">题干未标词数</span>') +
        '<span class="cw-used">已用 <b id="cw-used">' + mmss(elapsedOf(a)) + "</b></span>" +
        (a.t.resets ? '<span class="cw-used">重置 ' + a.t.resets + " 次</span>" : "") +
        (a.t.calibs ? '<span class="cw-used">校准 ' + a.t.calibs + " 次</span>" : "") +
        (a.t.leaves ? '<span class="cw-used">离开 ' + a.t.leaves + " 次</span>" : "") +
      "</div>" +
      '<div class="cw-acts">' +
        '<button class="mini" data-c="save">保存草稿</button>' +
        '<button class="mini primary" data-c="submit">交卷</button>' +
      "</div>" +
    "</div>";

    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
    var ta = $("#cw-text");
    if (ta) {
      ta.addEventListener("input", onType);
      ta.addEventListener("blur", function () { save(); });
      ta.addEventListener("keydown", onEssayKey);
      /* 手机上键盘弹出：把光标滚进可视区 */
      ta.addEventListener("focus", function () {
        setTimeout(function () {
          if (!ta.isConnected) return;
          ta.scrollIntoView({ block: "center" });
        }, 300);
        /* 进来就开始写 → 第一次自动收起题目，之后交给顶部那个按钮 */
        var box = el();
        if (box && window.innerWidth <= 820 && !box.dataset.foldedOnce) {
          box.dataset.foldedOnce = "1";
          setFold(true);
        }
      });
    }
    updateClock();
  }

  function onEssayKey(e) {
    var ta = e.target;
    /* Tab 插 4 个空格（≈ 2 个汉字宽），Shift+Tab 反缩进；不让焦点跳出输入框。
       选中多行时整块缩进/反缩进。 */
    if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      indentSel(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      var k = String(e.key || "").toLowerCase();
      if (k === "l" || k === "c" || k === "r") {
        e.preventDefault();
        alignLine(k === "r" ? "right" : k === "c" ? "center" : "left", true);
        return;
      }
    }
    /* 行首写 >> 再回车 = 这段靠右（署名的习惯写法） */
    if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey &&
        ta.selectionStart === ta.selectionEnd) {
      var p = ta.selectionStart;
      var ls = ta.value.lastIndexOf("\n", p - 1) + 1;
      if (!/^[ \t]*>>[ \t]*\S/.test(ta.value.slice(ls, p))) return;
      e.preventDefault();
      alignLine("right");
      var q = ta.selectionEnd;
      var okN = false;
      try { okN = document.execCommand("insertText", false, "\n"); } catch (err) { okN = false; }
      if (!okN) {
        ta.value = ta.value.slice(0, q) + "\n" + ta.value.slice(q);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        ta.setSelectionRange(q + 1, q + 1);
      }
    }
  }

  /* ---------------- 行对齐（署名不用再敲一长串空格） ----------------
     纯文本 textarea 没有段落对齐属性，只能补空格把它推到右边。
     用 canvas 按当前实际字体测宽，所以换字号/换字体也推得准。
     作用范围：光标所在段落；有选区时是选区覆盖到的每一段。 */
  var MW = null;
  /* 用真实 DOM 量字宽：canvas 的 measureText 与 textarea 里的排版偶尔对不上，
     差一格就会看出来，所以直接拿一个同字体的隐藏 span 量。 */
  function measBox(ta) {
    if (!MW) {
      MW = document.createElement("span");
      MW.setAttribute("aria-hidden", "true");
      MW.style.cssText = "position:absolute;left:-99999px;top:0;white-space:pre;visibility:hidden;";
      document.body.appendChild(MW);
    }
    var cs = getComputedStyle(ta);
    MW.style.fontFamily = cs.fontFamily;
    MW.style.fontSize = cs.fontSize;
    MW.style.fontWeight = cs.fontWeight;
    MW.style.fontStyle = cs.fontStyle;
    MW.style.letterSpacing = cs.letterSpacing;
    return MW;
  }
  function measW(str, ta) {
    var m = measBox(ta);
    m.textContent = str;
    return m.getBoundingClientRect().width;
  }
  /* padPx = 这一行前面要空出的像素宽 */
  function padTo(line, padPx, ta, sp) {
    if (!(padPx > 0)) return line;
    var n = Math.max(0, Math.round(padPx / sp));
    var pad = new Array(n + 1).join(" ");
    /* 空格宽度按单个量，多个连排的实际宽度会有零点几像素的差，来回校一次 */
    for (var k = 0; k < 8 && n > 0; k++) {
      var d = padPx - measW(pad, ta);
      if (Math.abs(d) < sp * 0.5) break;
      n += d > 0 ? 1 : -1;
      if (n <= 0) { n = 0; pad = ""; break; }
      pad = new Array(n + 1).join(" ");
    }
    return pad + line;
  }
  function alignLine(mode, onlyLine) {
    var ta = $("#cw-text");
    if (!ta) return false;
    var v = ta.value;
    var s = ta.selectionStart, e = ta.selectionEnd;
    var s0 = Math.max(0, s), e0 = Math.max(s0, e);
    var ls = v.lastIndexOf("\n", s0 - 1) + 1;
    var le = v.indexOf("\n", e0);
    if (le < 0) le = v.length;
    var block = v.slice(ls, le);
    if (!block.trim()) return false;
    var cs = getComputedStyle(ta);
    var inner = ta.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    var sp = measW(" ", ta) || 4;
    var out = block.split("\n").map(function (line) {
      /* 行首的 >> 只是「这段要右对齐」的标记，对齐时吃掉 */
      var raw = line.replace(/^[ \t]*>>[ \t]*/, "").replace(/^[ \t]+|[ \t]+$/g, "");
      if (!raw) return line;
      var w = measW(raw, ta);
      var padPx = mode === "center" ? (inner - w) / 2 : mode === "right" ? inner - w : 0;
      return padTo(raw, padPx, ta, sp);
    }).join("\n");
    if (out === block) { ta.focus(); return false; }
    /* 用 insertText 走原生编辑，Ctrl+Z 还能撤回这次对齐 */
    ta.focus();
    ta.setSelectionRange(ls, le);
    var okNative = false;
    try { okNative = document.execCommand("insertText", false, out); } catch (err) { okNative = false; }
    if (!okNative || ta.value.slice(ls, ls + out.length) !== out) {
      ta.value = v.slice(0, ls) + out + v.slice(le);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    /* 光标停在处理完这段的行尾，接着敲回车写下一段最顺 */
    ta.setSelectionRange(ls + out.length, ls + out.length);
    return true;
  }

  /* ---------------- 段首缩进（Tab / 空 2 格） ----------------
     英文作文的「空 2 格」实际是 4 个空格（≈ 2 个汉字宽），这也是 Word/WPS 的默认首行缩进。
     全部幂等：已经缩过的不会再缩，靠右/居中推出来的大段空格不会被当成缩进。 */
  var INDENT_UNIT = "    ";

  function indentSel(dir) {
    var ta = $("#cw-text");
    if (!ta) return false;
    var v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
    var ls = s === e ? v.lastIndexOf("\n", s - 1) + 1 : v.lastIndexOf("\n", s - 1) + 1;
    var le = v.indexOf("\n", e);
    if (le < 0) le = v.length;
    var block = v.slice(ls, le);
    var out = block.split("\n").map(function (line) {
      if (dir < 0) {
        if (/^ {4}/.test(line)) return line.slice(4);
        if (/^ {1,3}/.test(line)) return line.replace(/^ +/, "");
        return line;
      }
      return INDENT_UNIT + line;      // 空行也缩，光标能直接落进去
    }).join("\n");
    if (out === block) { ta.focus(); return false; }
    /* 走原生编辑，Ctrl+Z 能撤回这次缩进 */
    ta.focus();
    ta.setSelectionRange(ls, le);
    var ok = false;
    try { ok = document.execCommand("insertText", false, out); } catch (err) { ok = false; }
    if (!ok) {
      ta.value = v.slice(0, ls) + out + v.slice(le);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    var d = out.length - block.length;
    ta.setSelectionRange(Math.max(0, s + (dir > 0 ? 4 : 0)), Math.max(0, e + d + (dir > 0 ? 0 : 0)));
    return true;
  }

  /* 「空 2 格」：整篇非空段落补段首缩进；已缩过的跳过（连点结果一样） */
  function indentParagraphs() {
    var ta = $("#cw-text");
    if (!ta) return false;
    var v = ta.value;
    var out = v.split("\n").map(function (line) {
      if (!line.trim()) return line;                 // 空行不动
      if (/^ {4}/.test(line)) return line;           // 已缩进
      if (/^ {8,}\S/.test(line)) return line;        // 靠右/居中推出来的，不算段首
      return INDENT_UNIT + line.replace(/^[ \t]+/, "");
    }).join("\n");
    if (out === v) { toast("每段都已经空 2 格了"); ta.focus(); return false; }
    ta.focus();
    ta.setSelectionRange(0, v.length);
    var ok = false;
    try { ok = document.execCommand("insertText", false, out); } catch (err) { ok = false; }
    if (!ok) {
      ta.value = out;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    ta.setSelectionRange(0, 0);
    return true;
  }

  function onType(e) {
    if (!CUR) return;
    CUR.text = e.target.value;
    CUR.wc = wordCount(CUR.text);
    CUR.updatedAt = Date.now();
    var w = $("#cw-wc");
    if (w) w.textContent = CUR.wc;
    clearTimeout(onType.tm);
    onType.tm = setTimeout(function () { save(); flashSaved(); }, 700);
  }
  function flashSaved() {
    var b = $('.cw-bot [data-c="save"]');
    if (!b) return;
    b.textContent = "已自动保存";
    clearTimeout(flashSaved.tm);
    flashSaved.tm = setTimeout(function () { b.textContent = "保存草稿"; }, 1200);
  }

  /* 手机上一屏就那么大，题目占掉四成，正文只剩几行；收起后整屏给写作。
     桌面两栏并排看得见题目，不需要收，所以这个 class 只在窄屏的 CSS 里生效。 */
  function setFold(on) {
    var e = el();
    if (!e) return;
    e.classList.toggle("w-fold", !!on);
    var b = e.querySelector(".cw-fold");
    if (b) b.textContent = on ? "题目 ▴" : "题目 ▾";
  }

  /* ---------------- 错题归档 / 复制复核材料 ---------------- */
  function errKey(c) { return normForFind(c.original) + "|" + normForFind(c.corrected); }

  /* 确认入库：同一条错误（原文+改法一致）只累计次数，不无限新建 */
  function takeError(a, eid) {
    var g = a.grade;
    if (!g) return;
    var c = (g.corrections || []).filter(function (x) { return x.id === eid; })[0];
    if (!c) return;
    var k = errKey(c);
    var list = load().errors || (load().errors = []);
    var at = -1;
    for (var i = 0; i < list.length; i++) if (list[i].key === k) { at = i; break; }
    if (c.status === "accepted") {
      c.status = "pending";
      if (at >= 0 && list[at].count > 1) { list[at].count--; list[at].updatedAt = Date.now(); }
      else if (at >= 0) list.splice(at, 1);
    } else {
      c.status = "accepted";
      if (at >= 0) {
        list[at].count = (list[at].count || 1) + 1;
        list[at].updatedAt = Date.now();
        if (list[at].attemptIds.indexOf(a.id) < 0) list[at].attemptIds.push(a.id);
      } else {
        list.push({
          id: uid("e_"), key: k, original: c.original, corrected: c.corrected,
          error_type: c.error_type, explanation_zh: c.explanation_zh, severity: c.severity,
          source: a.qid, attemptIds: [a.id], count: 1,
          right: 0, wrong: 0, streak: 0, lastReview: 0, nextReview: 0, mastered: false,
          createdAt: Date.now(), updatedAt: Date.now(), rev: 1
        });
      }
    }
    a.updatedAt = Date.now();
    save();
    renderAttempt();
    toast(c.status === "accepted" ? "已加入错题本" : "已从错题本移除");
  }
  function skipError(a, eid) {
    var c = (a.grade && a.grade.corrections || []).filter(function (x) { return x.id === eid; })[0];
    if (!c) return;
    c.status = c.status === "ignored" ? "pending" : "ignored";
    save();
    renderAttempt();
  }

  function gptMaterial(a) {
    var q = qById(a.qid) || {};
    var g = a.grade || {};
    var r = g.result || {};
    var out = [];
    out.push("# 考研英语二作文 · 人工复核请求");
    out.push("");
    out.push("## 0. 元信息（必须原样回填到 JSON 顶层的 attempt_id / question_id）");
    out.push("- attempt_id: " + a.id);
    out.push("- question_id: " + a.qid);
    out.push("");
    out.push("## 1. 题目（英语二 " + (q.year || "") + " " + (q.type === "small" ? "小作文" : "大作文") + "）");
    out.push("```text");
    out.push(String(q.prompt_en || "").trim());
    out.push("```");
    out.push("");
    out.push("题目要求（逐项核对，不得增删）：");
    (q.requirements || []).forEach(function (x, i) { out.push((i + 1) + ". " + x); });
    out.push("词数要求：" + ((q.word_limit && q.word_limit.text) || "题干未标注"));
    out.push("分值：" + (q.points || 0) + " 分");
    out.push("");
    out.push("## 2. 我的作文（" + wordCount(a.text) + " 词，实际用时 " + humanMs(a.elapsed || 0) + "）");
    out.push("```text");
    out.push(String(a.text || "").trim());
    out.push("```");
    out.push("");
    out.push("## 3. 当前 AI 批改结果（DeepSeek，" + (g.ver || "") + "）");
    out.push("```json");
    out.push(JSON.stringify({
      estimated_score: r.estimated_score || null,
      dimensions: r.dimensions || null,
      content_review: r.content_review || null,
      grammar_corrections: (g.corrections || []).map(function (c) {
        return { id: c.id, original: c.original, corrected: c.corrected, error_type: c.error_type,
                 explanation_zh: c.explanation_zh, severity: c.severity };
      }),
      minimal_corrected_essay: r.minimal_corrected_essay || "",
      polished_reference_essay: r.polished_reference_essay || ""
    }, null, 1));
    out.push("```");
    out.push("");
    out.push("## 4. 我的模板库分类（推荐句子请从这里选）");
    ensureTemplates();
    var catList = cats().slice(0, 80);
    if (catList.length) {
      catList.forEach(function (x) { out.push("- " + x.path + (x.n ? "（已有 " + x.n + " 条）" : "")); });
    } else {
      out.push("- 小作文 → 书信 → 被动写信第一段 / 主动写信第一段 / 公用第二段 / 公用第三段");
      out.push("- 大作文 → 第一段（总体描述 / 细节描述 / 社会现象）/ 第二段（过渡 + 原因分析）/ 第三段（总结 + 措施 + 展望）");
    }
    out.push("");
    out.push("## 5. 请按这个 JSON 结构回答（只输出 JSON，不要代码围栏）");
    out.push("```json");
    out.push(JSON.stringify({
      schema_version: "1.0", source: "gpt",
      attempt_id: a.id, question_id: a.qid,
      estimated_score: { min: 0, max: 0, max_score: q.points || 10, note: "AI估分，仅供参考" },
      grammar_corrections: [{ id: "G001", original: "", corrected: "", error_type: "grammar|spelling|collocation|expression|advanced", explanation_zh: "", severity: "major|minor", confidence: 0.9 }],
      content_review: { requirements: [{ index: 1, requirement: "", status: "done|partial|missing", evidence: "", problem: "", suggestion: "" }], missing_points: [], off_topic_points: [], redundant_points: [], overall_comment: "" },
      content_improvements: [{ original: "", suggested: "", reason_zh: "", type: "task_fulfillment" }],
      minimal_corrected_essay: "", polished_reference_essay: "",
      template_candidates: [{ category_path: [], cue_zh: "", english: "", translation_zh: "", usage_notes: "", priority: "core" }],
      vocabulary_candidates: [{ english: "", chinese: "", example: "", tags: [] }],
      summary: "", needs_human_review: true
    }, null, 1));
    out.push("```");
    out.push("");
    out.push("要求：每条 error 的 original 必须是我作文里原样出现的连续片段；" +
      "只有 grammar/spelling/collocation 算错误，expression/advanced 只是优化建议；" +
      "requirements 必须与上面编号一一对应，不得增删。");
    return out.join("\n");
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast("已复制，去 ChatGPT 粘贴"); },
        function () { legacyCopy(txt); });
    } else legacyCopy(txt);
  }
  function legacyCopy(txt) {
    var ta = document.createElement("textarea");
    ta.value = txt;
    ta.style.cssText = "position:fixed;left:-9999px";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("已复制，去 ChatGPT 粘贴"); }
    catch (e) { toast("复制失败，请手动选中"); }
    ta.remove();
  }

  /* ---------------- GPT 复核 JSON 导入（§12.2） ----------------
   * 顺序：剥围栏 → parse → 版本 → attempt/question 对齐 → 结构 + 定位校验
   *      → 预览（新增/合并/跳过） → 确认后一次性写入。
   * 幂等键：规范化 JSON 的双 32 位滚动哈希 + 长度（不依赖 crypto.subtle，file:// 下也能用）；
   * 同一份结果粘两次、只差空格，都会被拦住。
   */
  var ERR_TYPES = { grammar: 1, spelling: 1, collocation: 1, article: 1, punctuation: 1, agreement: 1, expression: 1, advanced: 1 };
  var GPT = null;   // {a, rep}

  function stripJSON(raw) {
    var s = String(raw || "").trim();
    s = s.replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
    var a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return "";
    return s.slice(a, b + 1);
  }
  function canon(o) {
    if (o === null || typeof o !== "object") return JSON.stringify(o);
    if (Array.isArray(o)) return "[" + o.map(canon).join(",") + "]";
    return "{" + Object.keys(o).sort().map(function (k) {
      return JSON.stringify(k) + ":" + canon(o[k]);
    }).join(",") + "}";
  }
  function hashStr(s) {
    var h1 = 5381, h2 = 52711;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = ((h1 * 33) ^ c) >>> 0;
      h2 = ((h2 * 31) + c) >>> 0;
    }
    return ("0000000" + h1.toString(16)).slice(-8) + ("0000000" + h2.toString(16)).slice(-8) + "-" + s.length;
  }

  function validateImport(raw, a) {
    var rep = {
      ok: false, err: "", warns: [], drops: [], dups: [],
      counts: { corr: 0, dup: 0, drop: 0, imp: 0, voc: 0, tpl: 0 },
      key: "", obj: null, corrections: [], imps: [], vocs: [], tpls: []
    };
    var body = stripJSON(raw);
    if (!body) { rep.err = "没找到 JSON 主体：应粘贴以 { 开头、} 结尾的内容"; return rep; }
    var obj;
    try { obj = JSON.parse(body); } catch (e) {
      rep.err = "JSON 解析失败：" + (e && e.message);
      return rep;
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) { rep.err = "顶层必须是一个对象"; return rep; }
    if (String(obj.schema_version || "") !== "1.0") {
      rep.err = "schema_version 必须是 \"1.0\"（收到 " + JSON.stringify(obj.schema_version) + "）";
      return rep;
    }
    if (obj.attempt_id && obj.attempt_id !== a.id) { rep.err = "attempt_id 与当前作答不一致，已拒绝（防串号）"; return rep; }
    if (!obj.attempt_id) rep.warns.push("JSON 里没有 attempt_id，已按当前这条作答导入");
    if (obj.question_id && obj.question_id !== a.qid) { rep.err = "question_id 与当前题目不一致，已拒绝"; return rep; }
    if (!obj.question_id) rep.warns.push("JSON 里没有 question_id，已按当前题目导入");

    var key = hashStr(canon(obj));
    var dupRec = (load().imports || []).filter(function (x) { return x.key === key; })[0];
    if (dupRec) {
      rep.err = "这份 JSON 已经导入过（" + fmtTime(dupRec.at) + "），同一份结果不会重复入库";
      return rep;
    }
    rep.key = key;

    /* 错误条目：结构 + 类型 + 定位 */
    var essay = String(a.text || "");
    var existing = (a.grade && a.grade.corrections) || [];
    var existKeys = {};
    existing.forEach(function (c) { existKeys[errKey(c)] = 1; });
    (Array.isArray(obj.grammar_corrections) ? obj.grammar_corrections : []).forEach(function (c, i) {
      if (!c || !c.original) { rep.drops.push("第 " + (i + 1) + " 条没有 original"); return; }
      if (!ERR_TYPES[String(c.error_type || "")]) {
        rep.drops.push("「" + String(c.original).slice(0, 24) + "」的 error_type=" + JSON.stringify(c.error_type) + " 不在白名单");
        return;
      }
      if (!String(c.corrected || "").length && String(c.corrected) !== "") {
        rep.drops.push("「" + String(c.original).slice(0, 24) + "」缺 corrected");
        return;
      }
      var span = findSpan(essay, c.original);
      if (span < 0) { rep.drops.push("「" + String(c.original).slice(0, 24) + "」在原文里找不到，已丢弃（否则高亮会错位）"); return; }
      var item = {
        id: String(c.id || ("G" + (i + 1))), original: String(c.original),
        corrected: String(c.corrected == null ? "" : c.corrected),
        error_type: String(c.error_type), explanation_zh: String(c.explanation_zh || ""),
        severity: c.severity === "minor" ? "minor" : "major",
        confidence: typeof c.confidence === "number" ? c.confidence : null,
        from_review: 0, review_note: "", start: span, status: "pending"
      };
      if (existKeys[errKey(item)]) { rep.dups.push(item.original + " → " + item.corrected); rep.counts.dup++; return; }
      existKeys[errKey(item)] = 1;
      rep.corrections.push(item);
      rep.counts.corr++;
    });
    rep.counts.drop = rep.drops.length;

    /* 分数 */
    var sc = obj.estimated_score || null;
    if (sc) {
      var maxScore = Number(sc.max_score || (qById(a.qid) || {}).points || 10);
      if (!(Number(sc.min) >= 0 && Number(sc.max) <= maxScore && Number(sc.min) <= Number(sc.max))) {
        rep.warns.push("估分区间不在 0–" + maxScore + " 内，已忽略估分");
        sc = null;
      }
    }

    /* 要求核对：只能沿用题库编号，不得增删 */
    var q = qById(a.qid) || {};
    var cr = obj.content_review || {};
    var reqs = Array.isArray(cr.requirements) ? cr.requirements : [];
    if (q.requirements && q.requirements.length && reqs.length !== q.requirements.length) {
      rep.warns.push("要求核对给了 " + reqs.length + " 项，题库是 " + q.requirements.length + " 项；保留但请自己核一眼");
    }

    /* 改进项 */
    (Array.isArray(obj.content_improvements) ? obj.content_improvements : []).forEach(function (x) {
      var txt = String((x && (x.original || x.suggested || "")) || "").trim();
      if (!txt) return;
      rep.imps.push({ kind: "content", text: txt, suggestion: String(x.suggested || ""), source: a.qid, attemptId: a.id });
      rep.counts.imp++;
    });
    ["missing_points", "off_topic_points", "redundant_points"].forEach(function (k) {
      var kind = k === "missing_points" ? "missing" : k === "off_topic_points" ? "off_topic" : "redundant";
      (Array.isArray(cr[k]) ? cr[k] : []).forEach(function (x) {
        var txt = String(typeof x === "string" ? x : (x && x.text) || "").trim();
        if (!txt) return;
        rep.imps.push({ kind: kind, text: txt, source: a.qid, attemptId: a.id });
        rep.counts.imp++;
      });
    });

    /* 词汇 */
    (Array.isArray(obj.vocabulary_candidates) ? obj.vocabulary_candidates : []).forEach(function (v) {
      if (!v || !String(v.english || "").trim()) return;
      rep.vocs.push({ english: String(v.english).trim(), chinese: String(v.chinese || "").trim(),
        example: String(v.example || "").trim(), tags: v.tags || [], source: a.qid, attemptId: a.id });
      rep.counts.voc++;
    });

    /* 模板候选：分类必须在现有分类树里，否则跳过（不许自造分类） */
    ensureTemplates();
    var known = {};
    cats().forEach(function (x) { known[x.path] = 1; });
    (Array.isArray(obj.template_candidates) ? obj.template_candidates : []).forEach(function (t, i) {
      if (!t || !String(t.english || "").trim()) return;
      var path = (t.category_path || []).join(" / ");
      if (!path || !known[path]) {
        rep.drops.push("模板候选 " + (i + 1) + " 的分类「" + (path || "空") + "」不在模板库分类树里，已跳过");
        rep.counts.drop++;
        return;
      }
      if (!String(t.cue_zh || t.translation_zh || "").trim()) {
        rep.drops.push("模板候选 " + (i + 1) + " 没有中文提示，已跳过（默写要靠它出题）");
        rep.counts.drop++;
        return;
      }
      rep.tpls.push({
        category_path: t.category_path, cue_zh: String(t.cue_zh || t.translation_zh),
        english: String(t.english).trim(), translation_zh: String(t.translation_zh || t.cue_zh || ""),
        usage_notes: String(t.usage_notes || ""), source: "GPT 导入"
      });
      rep.counts.tpl++;
    });

    rep.counts.drop = rep.drops.length;
    rep.obj = obj;
    rep.raw = body;
    rep.sc = sc;
    rep.ok = true;
    return rep;
  }

  function applyImport(a, rep) {
    var snapshot = JSON.stringify(C);
    try {
      var g = a.grade || {};
      var merged = (g.corrections || []).concat(rep.corrections);
      a.grade = {
        at: Date.now(), model: "GPT（人工粘贴导入）", ver: "import-v1.0",
        corrections: merged, review: null, unlocated: 0,
        result: {
          schema_version: "1.0",
          estimated_score: rep.sc || {},
          dimensions: (rep.obj && rep.obj.dimensions) || {},
          content_review: (rep.obj && rep.obj.content_review) || {},
          content_improvements: (rep.obj && rep.obj.content_improvements) || [],
          minimal_corrected_essay: (rep.obj && rep.obj.minimal_corrected_essay) || "",
          polished_reference_essay: (rep.obj && rep.obj.polished_reference_essay) || "",
          template_candidates: (rep.obj && rep.obj.template_candidates) || [],
          vocabulary_candidates: (rep.obj && rep.obj.vocabulary_candidates) || [],
          summary: (rep.obj && rep.obj.summary) || ""
        }
      };
      a.gradeStatus = "ok";
      a.gradeErr = "";
      a.updatedAt = Date.now();
      rep.imps.forEach(addImprovement);
      rep.vocs.forEach(addVocab);
      rep.tpls.forEach(function (t) {
        load().templates.push({
          id: uid("t_"), category_path: t.category_path, type: "sentence", cue_zh: t.cue_zh,
          english: t.english, translation_zh: t.translation_zh, usage_notes: t.usage_notes,
          tags: [], priority: "core", has_correction: false, status: "pending",
          source: "GPT 导入", provenance: "gpt", right: 0, wrong: 0, streak: 0,
          lastReview: 0, nextReview: 0, createdAt: Date.now(), updatedAt: Date.now(), rev: 1
        });
      });
      var c = load();
      (c.imports || (c.imports = [])).push({
        id: uid("imp_import_"), key: rep.key, at: Date.now(), attemptId: a.id, qid: a.qid,
        status: "committed", counts: rep.counts
      });
      save();
      return true;
    } catch (e) {
      /* 任何一步抛错都整体回滚，不留半写数据 */
      try {
        C = norm(JSON.parse(snapshot));
        ss("comp", C);
        if (root.KY && root.KY.store && root.KY.store.syncComp) root.KY.store.syncComp(C);
      } catch (e2) {}
      rep.err = "写入失败，已回滚：" + (e && e.message);
      return false;
    }
  }

  function gptSheet(a) {
    var html = '<div class="cw-sheet cw-sheet-gpt">' +
      '<div class="cw-sheet-t">粘贴 ChatGPT 的复核 JSON</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-hint">流程：先把「复制材料给 ChatGPT 复核」那段贴给 ChatGPT，再把它返回的 JSON 整段粘到这里。' +
        "导入前会先校验（版本 / 归属 / 结构 / 每条错误能否在原文定位），确认后一次性写入，不会留半截数据。</div>" +
        '<textarea id="gpt-in" class="cw-text" rows="10" placeholder="粘贴以 { 开头、} 结尾的 JSON（带 ```json 围栏也行）"></textarea>' +
      "</div>" +
      '<div class="cw-sheet-f"><button class="mini" data-c="sheet-close">取消</button>' +
        '<button class="mini primary" data-c="gpt-parse" data-id="' + esc(a.id) + '">校验并预览</button></div>' +
    "</div>";
    sheet(html);
  }
  function gptParse(a) {
    var raw = ($("#gpt-in") || {}).value || "";
    if (!raw.trim()) { toast("先粘贴 JSON"); return; }
    var rep = validateImport(raw, a);
    GPT = { a: a, rep: rep };
    if (!rep.ok) {
      /* 报错留在原表单里，不清空用户粘贴的内容 */
      var box = $(".cw-sheet-b");
      if (box) {
        var old = $("#gpt-err");
        if (old) old.remove();
        var d = document.createElement("div");
        d.id = "gpt-err";
        d.className = "cw-gwarn";
        d.textContent = rep.err;
        box.appendChild(d);
      }
      return;
    }
    gptPreview(rep);
  }
  function gptPreview(rep) {
    var c = rep.counts;
    var html = '<div class="cw-sheet cw-sheet-gpt">' +
      '<div class="cw-sheet-t">导入预览</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-kv"><span>语言错误</span><b>新增 ' + c.corr + " · 已存在 " + c.dup + " · 跳过 " + c.drop + "</b></div>" +
        '<div class="cw-kv"><span>内容改进</span><b>' + c.imp + " 条</b></div>" +
        '<div class="cw-kv"><span>词汇</span><b>' + c.voc + " 条</b></div>" +
        '<div class="cw-kv"><span>模板候选</span><b>' + c.tpl + " 条（进库后是待校对）</b></div>" +
        (rep.warns.length ? '<div class="cw-gwarn">' + rep.warns.map(esc).join("<br>") + "</div>" : "") +
        (rep.drops.length ? '<div class="cw-glist"><b>跳过的条目</b><ul>' +
          rep.drops.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" : "") +
        (rep.dups.length ? '<div class="cw-glist"><b>与现有批改重复（不重复记）</b><ul>' +
          rep.dups.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" : "") +
        '<div class="cw-hint">导入不会覆盖已有批改：新错误是追加，重复的按「原文+改法」判定。</div>' +
      "</div>" +
      '<div class="cw-sheet-f"><button class="mini" data-c="gpt-back">返回修改</button>' +
        '<button class="mini primary" data-c="gpt-apply">确认导入</button></div>' +
    "</div>";
    sheet(html);
  }
  function gptApply() {
    if (!GPT || !GPT.rep || !GPT.rep.ok) return;
    var a = GPT.a, rep = GPT.rep;
    if (applyImport(a, rep)) {
      GPT = null;
      closeSheet();
      SHOW = load().attempts.filter(function (x) { return x.id === a.id; })[0] || SHOW;
      VIEW = "attempt";
      render();
      toast("已导入：" + rep.counts.corr + " 条错误、" + (rep.counts.imp + rep.counts.voc + rep.counts.tpl) + " 条积累");
    } else {
      gptPreview(rep);
      toast(rep.err || "导入失败");
    }
  }

  /* ---- 计时 ---- */
  function startTick() {
    stopTick();
    TICK = setInterval(updateClock, 250);
  }
  function stopTick() { if (TICK) { clearInterval(TICK); TICK = null; } }
  function updateClock() {
    if (!CUR || VIEW !== "write") { stopTick(); return; }
    var a = CUR;
    var used = elapsedOf(a);
    var lim = a.t.limit || 0;
    var over = used > lim;
    var c = $("#cw-clock"), lab = $("#cw-clock-lab"), u = $("#cw-used");
    if (c) {
      c.textContent = mmss(over ? used : Math.max(0, lim - used));
      c.classList.toggle("over", over);
    }
    if (lab) lab.textContent = over ? "已超时 " + mmss(used - lim) : (a.t.running ? "剩余" : "已暂停");
    if (u) u.textContent = mmss(used);
    if (over && a.t.running && !a.t.warned) {
      a.t.warned = 1;
      save();
      toast("时间到：已超时，可以继续写完");
    }
    /* 到点不做强制提交，只提醒；超时继续记录（规格书 §4.3 第 6 条） */
  }
  function toggleTimer() {
    var a = CUR;
    if (!a) return;
    if (a.t.running) {
      a.t.accum = elapsedOf(a);
      a.t.running = false;
      a.t.startedAt = 0;
      stopTick();
    } else {
      a.t.running = true;
      a.t.startedAt = Date.now();
      startTick();
    }
    save();
    renderWrite();
  }
  function resetTimer() {
    var a = CUR;
    if (!a) return;
    if (!confirm("重置计时？已用时间会清零，重置次数会记录下来。")) return;
    a.t.accum = 0;
    a.t.startedAt = a.t.running ? Date.now() : 0;
    a.t.resets = (a.t.resets || 0) + 1;
    a.t.warned = 0;
    save();
    renderWrite();
  }
  function clockCfg() {
    var a = CUR;
    if (!a) return;
    var cur = Math.round((a.t.limit || 0) / 60000);
    var v = prompt("本次倒计时分钟数（小作文默认 15，大作文默认 25）", cur);
    if (v == null) return;
    var n = parseInt(v, 10);
    if (!(n > 0 && n <= 180)) { toast("请输入 1–180 之间的分钟数"); return; }
    a.t.limit = n * 60000;
    a.t.warned = 0;
    save();
    renderWrite();
  }

  /* ---- R6：通用编辑弹层（改完立即回写报告，留 editedAt） ---- */
  var ES = null;
  function editSheet(title, fields, onSave) {
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">' + esc(title) + '</div><div class="cw-sheet-b cw-form">';
    fields.forEach(function (f, i) {
      html += '<label>' + esc(f.label) + '</label>';
      if (f.sel) {
        html += '<select id="es-' + i + '">' + f.sel.map(function (o) {
          return '<option value="' + esc(o[0]) + '"' + (String(f.value) === String(o[0]) ? " selected" : "") +
            '>' + esc(o[1]) + '</option>';
        }).join("") + '</select>';
      } else if (f.rows) {
        html += '<textarea id="es-' + i + '" rows="' + f.rows + '">' + esc(f.value == null ? "" : f.value) + '</textarea>';
      } else {
        html += '<input id="es-' + i + '" value="' + esc(f.value == null ? "" : f.value) + '">';
      }
    });
    html += '</div><div class="cw-sheet-f">' +
      '<button class="mini" data-c="sheet-close">取消</button>' +
      '<button class="mini primary" data-c="es-ok">保存</button></div></div>';
    ES = { fields: fields, onSave: onSave };
    sheet(html);
    var e0 = $("#es-0");
    if (e0) e0.focus();
  }
  function editApply() {
    if (!ES) return;
    var vals = ES.fields.map(function (f, i) {
      var e = $("#es-" + i);
      return e ? e.value : "";
    });
    var fn = ES.onSave;
    ES = null;
    closeSheet();
    fn(vals);
  }
  function attemptById(id) {
    return load().attempts.filter(function (a) { return a.id === id; })[0] || null;
  }

  /* 计时校准：忘点开始/中途走开是常事，允许直接改「已经用了多久」并继续走 */
  function parseDur(v) {
    v = String(v == null ? "" : v).trim();
    if (!v) return null;
    var m = v.match(/^(\d+)\s*[:：]\s*(\d{1,2})$/);          // 12:30
    if (m) return (+m[1]) * 60 + (+m[2]);
    m = v.match(/^(\d+)\s*(?:分|m|min)\s*(\d+)?\s*(?:秒|s|sec)?$/i);  // 12分30秒 / 12m30s
    if (m) return (+m[1]) * 60 + (m[2] ? +m[2] : 0);
    m = v.match(/^(\d+)\s*(?:秒|s|sec)$/i);
    if (m) return +m[1];
    if (/^\d+$/.test(v)) return (+v) * 60;                   // 纯数字按分钟
    return null;
  }

  function calibClock() {
    var a = CUR;
    if (!a) return;
    var usedSec = Math.round(elapsedOf(a) / 1000);
    var limMin = Math.round((a.t.limit || 0) / 60000);
    sheet(
      '<div class="cw-sheet">' +
        '<div class="cw-sheet-t">校准计时</div>' +
        '<div class="cw-sheet-b">' +
          '<label class="cw-cal-l">已经用了多久</label>' +
          '<input id="cal-used" class="cw-cal-in" value="' + mmss(usedSec * 1000) + '" placeholder="12:30 或 12分30秒">' +
          '<label class="cw-cal-l">这次总时长（分钟）</label>' +
          '<input id="cal-limit" class="cw-cal-in" value="' + limMin + '" placeholder="小作文 15 / 大作文 25">' +
          '<label class="cw-cal-c"><input type="checkbox" id="cal-run"' + (a.t.running ? " checked" : "") + '> 校准后从现在继续计时</label>' +
          '<div class="cw-hint">写到一半发现忘了点开始？把「已经用了」改成估计值，勾上继续计时就行。总时长也能顺手改。</div>' +
        "</div>" +
        '<div class="cw-sheet-f">' +
          '<button class="mini" data-c="sheet-close">取消</button>' +
          '<button class="mini primary" data-c="cal-ok">保存</button>' +
        "</div>" +
      "</div>"
    );
  }

  function calibApply() {
    var a = CUR;
    if (!a) return;
    var sec = parseDur(($("#cal-used") || {}).value);
    var lim = parseInt(($("#cal-limit") || {}).value, 10);
    var run = !!($("#cal-run") && $("#cal-run").checked);
    if (sec == null || sec < 0 || sec > 6 * 3600) { toast("「已经用了」看不懂，写 12:30 这种"); return; }
    a.t.accum = sec * 1000;
    a.t.startedAt = run ? Date.now() : 0;
    a.t.running = run;
    a.t.calibs = (a.t.calibs || 0) + 1;
    a.t.warned = 0;
    if (lim > 0 && lim <= 180) a.t.limit = lim * 60000;
    a.updatedAt = Date.now();
    a.rev = (a.rev || 1) + 1;
    save();
    closeSheet();
    if (run) startTick(); else stopTick();
    renderWrite();
    toast("计时已校准：已用 " + mmss(sec * 1000));
  }

  /* ---- 提交 ---- */
  function submit() {
    var a = CUR;
    if (!a) return;
    var wc = wordCount(a.text);
    if (!wc) { toast("还没写内容，先写几句再交卷"); return; }
    var q = qById(a.qid) || {};
    var wl = q.word_limit || {};
    var msg = "交卷后这次作答会存进历史，不能覆盖。\n\n词数 " + wc + (wl.text ? "（题目要求 " + wl.text + "）" : "") +
      "\n用时 " + humanMs(elapsedOf(a)) + "\n\n确认交卷？";
    if (!confirm(msg)) return;
    a.t.accum = elapsedOf(a);
    a.t.running = false;
    a.t.startedAt = 0;
    a.status = "submitted";
    a.submittedAt = Date.now();
    a.updatedAt = a.submittedAt;
    a.wc = wc;
    a.elapsed = a.t.accum;
    a.over = Math.max(0, a.elapsed - (a.t.limit || 0));
    a.rev = (a.rev || 1) + 1;
    stopTick();
    save();
    SHOW = a;
    CUR = null;
    VIEW = "attempt";
    C.ui.lastView = "attempt";
    C.ui.lastAttemptId = a.id;
    save();
    render();
  }

  /* ---- 单条查看 ---- */
  function renderAttempt() {
    var a = SHOW;
    if (!a) { VIEW = "list"; return render(); }
    var q = qById(a.qid) || {};
    var wl = q.word_limit || {};
    var wc = a.wc || wordCount(a.text);
    var html = '';
    html += '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">' + esc(q.title || a.qid) + "<small>" + fmtTime(a.submittedAt) + "</small></div>" +
      '<div class="cw-prog">' + wc + " 词 · 用时 " + humanMs(a.elapsed || 0) +
        (a.over ? ' · <span class="cw-over">超时 ' + mmss(a.over) + "</span>" : " · 未超时") +
        (a.t && a.t.resets ? " · 重置 " + a.t.resets + " 次" : "") +
        (a.t && a.t.leaves ? " · 离开 " + a.t.leaves + " 次" : "") +
      "</div>" +
      '<button class="mini" data-c="again" data-qid="' + esc(a.qid) + '">再写一遍</button>' +
      (q.essay_ref ? '<button class="mini" data-c="essay-open" data-qid="' + esc(a.qid) + '">参考范文</button>' +
        '<button class="mini" data-c="memo-full" data-qid="' + esc(a.qid) + '">全文默写范文</button>' : "") +
      '<button class="mini" data-c="more">积累</button>' +
      '<button class="mini" data-c="del" data-id="' + esc(a.id) + '">删除</button>' +
      "</div>";
    html += '<div class="cw-read"><div class="cw-read-t">我的作答' +
      (a.grade ? '<span class="cw-hint">红色＝需修改 · 黄色＝表达优化（点一下看解释）</span>' : "") +
      '<button class="mini" data-c="sel-to-tpl">选中一句收进模板库</button>' +
      '</div><div class="cw-essay" spellcheck="false">' + essayHTML(a) + "</div>";
    html += gradeHTML(a, q);
    html += '<div class="cw-read-t">题目</div><div class="cw-dir">' + esc(q.prompt_en || "") + "</div>";
    if (q.images && q.images.length) {
      html += '<div class="cw-figs">' + q.images.map(function (src) {
        return '<img src="' + esc(typeof src === "string" ? src : src.url) + '" alt="题目配图">';
      }).join("") + "</div>";
    }
    html += "</div>";
    paint('<div class="cw-wrap">' + html + "</div>");
  }

  /* 逐条错误定位到原文；重叠的只留第一条，避免 <mark> 嵌套错乱 */
  function essayHTML(a) {
    var g = a.grade;
    if (!g || !g.corrections || !g.corrections.length) return esc(a.text);
    var spans = g.corrections.filter(function (c) { return c.start >= 0 && c.original; })
      .sort(function (x, y) { return x.start - y.start; });
    var out = "", cur = 0;
    spans.forEach(function (c) {
      if (c.start < cur) return;
      var end = c.start + c.original.length;
      if (end > a.text.length) return;
      var cls = (c.error_type === "expression" || c.error_type === "advanced") ? "adv" : "err";
      out += esc(a.text.slice(cur, c.start));
      out += '<mark class="cw-mk ' + cls + '" data-c="err" data-id="' + esc(c.id) + '" title="' +
        esc(c.corrected ? c.original + " → " + c.corrected : c.original) + '">' +
        esc(a.text.slice(c.start, end)) + "</mark>";
      cur = end;
    });
    return out + esc(a.text.slice(cur));
  }

  var TY_LABEL = {
    grammar: "语法", spelling: "拼写", collocation: "搭配",
    expression: "表达优化", advanced: "高级替换",
    article: "冠词", punctuation: "标点", agreement: "一致"
  };
  var ST_LABEL = { done: "已完成", partial: "部分完成", missing: "未完成" };
  /* 默写 diff 的差异类型（checkAnswer 的口径，跟错题本的 grammar/spelling 不是一套） */
  var DIFF_LABEL = { morphology: "词形", spelling: "拼写", missing: "漏写", extra: "多写", unknown_diff: "差异", peek: "偷看" };

  function gradeHTML(a, q) {
    var stage = GRADING[a.id];
    var h = '<div class="cw-grade">';
    if (stage) {
      h += '<div class="cw-working"><i></i>' +
        (stage === "review" ? "第一轮批改完成，正在独立复核（逐条验证误报/漏报）…" : "正在批改：读题 → 逐句查语法 → 核对要求 → 写两份范文…") +
        '<span class="cw-hint">通常 20–60 秒；可以切到别的页面，回来还在。</span></div>';
      return h + "</div>";
    }
    if (a.gradeStatus === "error" && !a.grade) {
      h += '<div class="cw-gerr"><b>批改失败</b><div>' + esc(a.gradeErr || "") + "</div>" +
        '<button class="mini primary" data-c="grade" data-id="' + esc(a.id) + '">重试</button></div>';
      return h + "</div>";
    }
    if (!a.grade) {
      var cfg = aiSettings();
      h += '<div class="cw-gstart">' +
        '<b>AI 批改</b>' +
        '<div class="cw-hint">两段式：先批改，再由第二轮独立复核逐条裁决误报与漏报；结论会标明证据，估分只给区间。</div>' +
        (cfg.key ? "" : '<div class="cw-gwarn">还没填 DeepSeek API Key（右上角 ⚙）。填完才能批改。</div>') +
        '<button class="mini primary" data-c="grade" data-id="' + esc(a.id) + '">开始批改</button>' +
        '<button class="mini" data-c="gpt-open" data-id="' + esc(a.id) + '">粘贴复核 JSON</button>' +
        '<div class="cw-hint">没有 Key 或不想等，也可以把材料贴给 ChatGPT，把它返回的 JSON 粘回来。</div>' +
        "</div>";
      return h + "</div>";
    }

    var g = a.grade, r = g.result || {};
    var sc = r.estimated_score || {};
    var max = sc.max_score || q.points || 10;
    h += '<div class="cw-ghead">' +
      '<div class="cw-gscore"><b>' + (sc.min != null ? sc.min + "–" + sc.max : "—") + "</b><span>/" + max + "</span></div>" +
      '<div class="cw-gmeta">' +
        '<div class="cw-hint">' + esc(sc.note || "AI 估分，仅供参考") + "</div>" +
        '<div class="cw-hint">模型 ' + esc(g.model || "") + " · 提示词 " + esc(g.ver || "") + " · " + fmtTime(g.at) + "</div>" +
        (g.review ? '<div class="cw-grev">复核：保留 ' + g.review.stats.keep + " · 删误报 " + g.review.stats.drop +
          " · 修正 " + g.review.stats.fix + " · 补漏 " + g.review.stats.missed + "</div>"
          : '<div class="cw-grev warn">复核未完成' + (g.reviewErr ? "：" + esc(g.reviewErr) : "") + "（以下是第一轮结果）</div>") +
      "</div>" +
      '<button class="mini" data-c="grade" data-id="' + esc(a.id) + '" data-force="1">重新批改</button>' +
      "</div>";

    if (r.summary) h += '<div class="cw-gsum">' + esc(r.summary) + "</div>";

    /* 五维 */
    var dims = r.dimensions || {};
    var DIM = [["content_completion", "内容完成度"], ["language_accuracy", "语言准确度"],
               ["grammar_spelling", "语法与拼写"], ["vocabulary_expression", "词汇与表达"],
               ["structure_coherence", "结构与连贯"]];
    if (Object.keys(dims).length) {
      h += '<div class="cw-gsec"><div class="cw-gsec-t">评分维度<span class="cw-hint">满分 10 分制，AI 估分</span></div><div class="cw-dims">';
      DIM.forEach(function (d) {
        var o = dims[d[0]];
        if (!o) return;
        var v = Math.max(0, Math.min(10, +o.score || 0));
        h += '<div class="cw-dim"><span>' + d[1] + '</span><i><b style="width:' + (v * 10) + '%"></b></i><em>' + v + "</em>" +
          (o.note ? '<div class="cw-dim-note">' + esc(o.note) + "</div>" : "") + "</div>";
      });
      h += "</div></div>";
    }

    /* 内容要求逐项 */
    var cr = r.content_review || {};
    var reqs = cr.requirements || [];
    if (reqs.length) {
      h += '<div class="cw-gsec"><div class="cw-gsec-t">题目要求核对<span class="cw-hint">按题库里的编号要求逐项判断，AI 不得增删</span></div><div class="cw-req">';
      reqs.forEach(function (x, i) {
        var st = x.status || "partial";
        h += '<div class="cw-req-i ' + st + '">' +
          '<div class="cw-req-h"><b>' + (x.index || (i + 1)) + "</b><span>" + esc(x.requirement || "") + '</span>' +
            '<em class="cw-st ' + st + '">' + (ST_LABEL[st] || st) + "</em></div>" +
          (x.evidence ? '<div class="cw-req-e"><i>原文</i>' + esc(x.evidence) + "</div>" : '<div class="cw-req-e none"><i>原文</i>没有对应内容</div>') +
          (x.problem ? '<div class="cw-req-p"><i>问题</i>' + esc(x.problem) + "</div>" : "") +
          (x.suggestion ? '<div class="cw-req-s"><i>建议</i>' + esc(x.suggestion) + "</div>" : "") +
          ((x.problem || x.suggestion)
            ? '<div class="cw-req-a"><button class="mini" data-c="imp-add" data-kind="requirement" data-i="' +
              (x.index || (i + 1)) + '">收进改进本</button></div>'
            : "") +
          "</div>";
      });
      h += "</div>";
      [["off_topic_points", "偏题内容", "off_topic"], ["redundant_points", "凑字数内容", "redundant"],
       ["missing_points", "缺失要点", "missing"]].forEach(function (k) {
        var arr = cr[k[0]] || [];
        if (!arr.length) return;
        h += '<div class="cw-glist"><b>' + k[1] + "</b><ul>" + arr.map(function (t, idx) {
          var txt = typeof t === "string" ? t : (t.text || JSON.stringify(t));
          return '<li><span>' + esc(txt) + '</span>' +
            '<button class="mini" data-c="imp-add" data-kind="' + k[2] + '" data-i="' + idx + '">收进改进本</button></li>';
        }).join("") + "</ul></div>";
      });
      if (cr.overall_comment) h += '<div class="cw-gsum">' + esc(cr.overall_comment) + "</div>";
      h += "</div>";
    }

    /* 语言错误 */
    var errs = g.corrections || [];
    h += '<div class="cw-gsec"><div class="cw-gsec-t">语言错误<span class="cw-hint">共 ' + errs.length +
      " 条" + (g.unlocated ? "，其中 " + g.unlocated + " 条未能在原文定位" : "") + "</span></div>";
    if (!errs.length) {
      h += '<div class="empty">没有发现语法/拼写/搭配错误。</div>';
    } else {
      h += '<div class="cw-errs">' + errs.map(function (c) {
        var st = c.status || "pending";
        var cls = (c.error_type === "expression" || c.error_type === "advanced") ? "adv" : "err";
        return '<div class="cw-err ' + cls + (c.unlocated ? " unloc" : "") + '" data-c="err" data-id="' + esc(c.id) + '">' +
          '<div class="cw-err-h"><code class="bad">' + esc(c.original) + "</code>" +
            '<span class="cw-arrow">→</span><code class="good">' + esc(c.corrected || "（删除）") + "</code>" +
            '<span class="cw-ty">' + (TY_LABEL[c.error_type] || c.error_type) + "</span>" +
            (c.severity === "minor" ? '<span class="cw-sev">轻微</span>' : "") +
            (c.from_review ? '<span class="cw-sev rev">复核补漏</span>' : "") +
            (c.unlocated ? '<span class="cw-sev bad">未定位</span>' : "") +
            (c.editedAt ? '<span class="cw-sev rev">人工改</span>' : "") +
            '<button class="mini cw-err-edit" data-c="err-edit" data-id="' + esc(a.id) + '" data-eid="' + esc(c.id) + '" title="改这条的改法与解释">改</button>' +
          "</div>" +
          (c.explanation_zh ? '<div class="cw-err-x">' + esc(c.explanation_zh) + "</div>" : "") +
          (c.review_note ? '<div class="cw-err-x dim">复核：' + esc(c.review_note) + "</div>" : "") +
          (c.error_type === "grammar" || c.error_type === "spelling" || c.error_type === "collocation"
            ? '<div class="cw-err-a"><button class="mini' + (st === "accepted" ? " on" : "") + '" data-c="err-take" data-id="' + esc(a.id) + '" data-eid="' + esc(c.id) + '">' +
              (st === "accepted" ? "已加入错题本" : "加入错题本") + "</button>" +
              '<button class="mini' + (st === "ignored" ? " on" : "") + '" data-c="err-skip" data-id="' + esc(a.id) + '" data-eid="' + esc(c.id) + '">' +
              (st === "ignored" ? "已忽略" : "忽略") + "</button></div>"
            : '<div class="cw-err-a dim">表达类不进错题本' +
              (c.corrected && c.corrected !== "（删除）"
                ? '<button class="mini" data-c="err-to-tpl" data-id="' + esc(a.id) + '" data-eid="' + esc(c.id) + '">收进模板库</button>'
                : "") +
              "</div>") +
        "</div>";
      }).join("") + "</div>";
    }
    h += "</div>";

    /* 两份作文（可人工编辑；用户版优先，AI 版永远留着能恢复） */
    [["minimal_corrected_essay", "最小修改版", "只改真正的错误，保留你的原句和结构"],
     ["polished_reference_essay", "完整润色版", "在切题前提下调整句式与衔接"]].forEach(function (k) {
      var ai = r[k[0]] || "";
      var mine = r[k[0] + "_user"];
      var t = mine != null && mine !== "" ? mine : ai;
      if (!t) return;
      h += '<div class="cw-gsec"><div class="cw-gsec-t">' + k[1] +
        '<span class="cw-hint">' + k[2] + " · " + wordCount(t) + " 词</span>" +
        (mine != null && mine !== "" ? '<span class="cw-sev rev">你改过</span>' : "") +
        '<button class="mini cw-es-edit" data-c="essay-edit" data-id="' + esc(a.id) + '" data-k="' + k[0] + '">编辑</button>' +
        (mine != null && mine !== "" ? '<button class="mini" data-c="essay-reset" data-id="' + esc(a.id) + '" data-k="' + k[0] + '">恢复 AI 原文</button>' : "") +
        "</div>" +
        '<div class="cw-essay cw-essay-ref">' + esc(t) + "</div></div>";
    });

    /* 可积累的表达 */
    if ((r.template_candidates || []).length) {
      h += '<div class="cw-gsec"><div class="cw-gsec-t">值得背的句子<span class="cw-hint">收进模板库前必须确认分类</span></div>';
      r.template_candidates.forEach(function (t, i) {
        h += '<div class="cw-cand"><div class="cw-cand-en">' + esc(t.english || "") + "</div>" +
          '<div class="cw-cand-zh">' + esc(t.translation_zh || t.cue_zh || "") + "</div>" +
          '<div class="cw-cand-f"><span class="cw-hint">' + esc((t.category_path || []).join(" · ")) +
            (t.usage_notes ? " — " + esc(t.usage_notes) : "") + "</span>" +
            '<button class="mini" data-c="cand-to-tpl" data-i="' + i + '">收进模板库</button></div></div>';
      });
      h += "</div>";
    }

    /* 可积累的词汇 */
    if ((r.vocabulary_candidates || []).length) {
      h += '<div class="cw-gsec"><div class="cw-gsec-t">可积累词汇<span class="cw-hint">单词与固定搭配，整句请走模板库</span></div>';
      r.vocabulary_candidates.forEach(function (v, i) {
        h += '<div class="cw-cand"><div class="cw-cand-en">' + esc(v.english || "") +
          '<span class="cw-bi-zh">' + esc(v.chinese || "") + "</span></div>" +
          (v.example ? '<div class="cw-cand-zh">' + esc(v.example) + "</div>" : "") +
          '<div class="cw-cand-f"><span class="cw-hint">' + esc((v.tags || []).join(" · ")) + "</span>" +
            '<button class="mini" data-c="vocab-add" data-i="' + i + '">加入词汇本</button></div></div>';
      });
      h += "</div>";
    }

    h += '<div class="cw-gacts">' +
      '<button class="mini" data-c="copy-gpt" data-id="' + esc(a.id) + '">复制材料给 ChatGPT 复核</button>' +
      '<button class="mini" data-c="gpt-open" data-id="' + esc(a.id) + '">粘贴复核 JSON</button>' +
      '<span class="cw-hint">对批改不满意：复制材料 → 让 ChatGPT 按同一份 JSON 结构复核 → 粘回来（会先校验再写入）</span>' +
      "</div>";
    h += "</div>";
    return h;
  }

  /* ---------------- 四本账：错题 / 内容改进 / 词汇 ---------------- */

  /* 规格书 §10.1 的红线：表达偏好与高级替换永远不进语法错误本。
     这里用 error_type + severity 双字段判定，不只靠 severity——AI 常把同义替换标成 major。 */
  var ERR_BOOK_TYPES = { spelling: 1, grammar: 1, collocation: 1, article: 1, punctuation: 1, agreement: 1 };
  var EB_FIL = { type: "all", q: "" };
  var IB_FIL = { kind: "all" };
  var VB_FIL = { q: "" };
  var KIND_LABEL = {
    missing: "缺失要点", off_topic: "偏题内容", redundant: "凑字数",
    requirement: "要求未达成", content: "表达改进"
  };

  function inErrorBook(c) {
    if (!c) return false;
    if (c.severity === "suggestion") return false;
    if (c.error_type === "expression" || c.error_type === "advanced") return false;
    return !!ERR_BOOK_TYPES[c.error_type];
  }
  /* 去重键：归一化后的文本，空白与标点不影响判重 */
  function keyOf(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, " ").trim();
  }

  function addImprovement(o) {
    var list = load().improvements || (load().improvements = []);
    var kind = o.kind || "content";
    var k = kind + "|" + keyOf(o.text);
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === k) {
        list[i].count = (list[i].count || 1) + 1;
        list[i].updatedAt = Date.now();
        if (o.attemptId && (list[i].attemptIds || []).indexOf(o.attemptId) < 0) list[i].attemptIds.push(o.attemptId);
        save();
        return list[i];
      }
    }
    var it = {
      id: uid("imp_"), key: k, kind: kind, text: String(o.text || ""), suggestion: String(o.suggestion || ""),
      reqIndex: o.reqIndex || 0, source: o.source || "",
      attemptIds: o.attemptId ? [o.attemptId] : [], count: 1, status: "active",
      createdAt: Date.now(), updatedAt: Date.now(), rev: 1
    };
    list.push(it);
    save();
    return it;
  }

  function addVocab(o) {
    var list = load().vocab || (load().vocab = []);
    var k = keyOf(o.english);
    if (!k) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === k) {
        list[i].count = (list[i].count || 1) + 1;
        list[i].updatedAt = Date.now();
        save();
        return list[i];
      }
    }
    var it = {
      id: uid("v_"), key: k, english: String(o.english || "").trim(), chinese: String(o.chinese || "").trim(),
      example: String(o.example || "").trim(), tags: o.tags || [],
      source: o.source || "", attemptIds: o.attemptId ? [o.attemptId] : [], count: 1,
      right: 0, wrong: 0, streak: 0, lastReview: 0, nextReview: 0, mastered: false,
      createdAt: Date.now(), updatedAt: Date.now(), rev: 1
    };
    list.push(it);
    save();
    return it;
  }

  function dropFrom(book, id) {
    var c = load();
    c[book] = (c[book] || []).filter(function (x) { return x.id !== id; });
    save();
  }

  /* ---- 错题本 ---- */
  function renderErr() {
    var all = load().errors || [];
    /* 列表单独成函数：搜索时只换这块，不重建输入框（中文输入法会被打断，见 bindSearch） */
    function rows() {
      var q = EB_FIL.q.trim().toLowerCase();
      var list = all.filter(function (e) {
        if (EB_FIL.type !== "all" && e.error_type !== EB_FIL.type) return false;
        if (q && (e.original + " " + e.corrected + " " + (e.explanation_zh || "")).toLowerCase().indexOf(q) < 0) return false;
        return true;
      }).sort(function (x, y) {
        if ((y.count || 1) !== (x.count || 1)) return (y.count || 1) - (x.count || 1);
        return (y.updatedAt || 0) - (x.updatedAt || 0);
      });
      if (!list.length) {
        return '<div class="empty">' + (all.length
          ? (q ? "没搜到「" + esc(EB_FIL.q) + "」，换个词试试。" : "这个筛选下没有条目。")
          : "错题本还是空的。在批改报告里点「加入错题本」，表达类（同义替换/高级替换）不会进这里。") + "</div>";
      }
      return list.map(function (e) {
        return '<div class="cw-bi">' +
          '<div class="cw-bi-h"><code class="bad">' + esc(e.original) + "</code>" +
            '<span class="cw-arrow">→</span><code class="good">' + esc(e.corrected || "（删除）") + "</code>" +
            '<span class="cw-ty">' + (TY_LABEL[e.error_type] || e.error_type || "其他") + "</span>" +
            (e.count > 1 ? '<span class="cw-sev rev">出现 ' + e.count + " 次</span>" : "") +
            (e.right || e.wrong ? '<span class="cw-sev">对 ' + e.right + " / 错 " + e.wrong + "</span>" : "") +
          "</div>" +
          (e.explanation_zh ? '<div class="cw-bi-x">' + esc(e.explanation_zh) + "</div>" : "") +
          '<div class="cw-bi-f"><span class="cw-hint">' + esc(srcLabel(e.source)) + "</span>" +
            '<button class="mini" data-c="eb-del" data-id="' + esc(e.id) + '">移除</button></div>' +
        "</div>";
      }).join("");
    }
    var types = ["all"].concat(Object.keys(ERR_BOOK_TYPES));
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">错题本<small>' + all.length + " 条 · 累计 " +
        all.reduce(function (n, e) { return n + (e.count || 1); }, 0) + " 次</small></div>" +
      '<button class="mini" data-c="memo-mode" data-v="err">默写错题</button>' +
      "</div>";
    html += '<div class="cw-filters"><div class="cw-years">' +
      types.map(function (k) {
        var n = k === "all" ? all.length : all.filter(function (e) { return e.error_type === k; }).length;
        var lb = k === "all" ? "全部" : (TY_LABEL[k] || k);
        return '<button class="cw-chip' + (EB_FIL.type === k ? " on" : "") + '" data-c="eb-type" data-v="' + k + '">' +
          lb + (n ? " " + n : "") + "</button>";
      }).join("") +
      '</div><input id="eb-q" class="cw-search" placeholder="搜原文 / 改法 / 解释" value="' + esc(EB_FIL.q) + '"></div>';
    html += '<div class="cw-sn" id="eb-n"></div>';
    html += '<div class="cw-book" id="eb-list">' + rows() + "</div>";
    paint('<div class="cw-wrap">' + html + "</div>");
    bindSearch("#eb-q", EB_FIL, "q", rows, "eb-list", "eb-n");
  }

  /* ---- 内容改进本 ---- */
  function renderImp() {
    var all = load().improvements || [];
    var kinds = ["all", "missing", "off_topic", "redundant", "requirement", "content"];
    var list = all.filter(function (x) {
      return IB_FIL.kind === "all" || x.kind === IB_FIL.kind;
    }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">内容改进本<small>' + all.length + " 条</small></div>" +
      "</div>";
    html += '<div class="cw-filters"><div class="cw-years">' +
      kinds.map(function (k) {
        var n = k === "all" ? all.length : all.filter(function (x) { return x.kind === k; }).length;
        return '<button class="cw-chip' + (IB_FIL.kind === k ? " on" : "") + '" data-c="ib-kind" data-v="' + k + '">' +
          (k === "all" ? "全部" : KIND_LABEL[k] || k) + (n ? " " + n : "") + "</button>";
      }).join("") + "</div></div>";
    html += '<div class="cw-book">';
    if (!list.length) {
      html += '<div class="empty">' + (all.length ? "这个分类下没有条目。" :
        "改进本是空的。批改报告里「题目要求核对」和「偏题/缺失/凑字数」旁边都有「收进改进本」。") + "</div>";
    } else {
      html += list.map(function (x) {
        return '<div class="cw-bi">' +
          '<div class="cw-bi-h"><span class="cw-ty">' + (KIND_LABEL[x.kind] || x.kind) + "</span>" +
            (x.reqIndex ? '<span class="cw-sev">第 ' + x.reqIndex + " 项要求</span>" : "") +
            (x.count > 1 ? '<span class="cw-sev rev">出现 ' + x.count + " 次</span>" : "") +
          "</div>" +
          '<div class="cw-bi-t">' + esc(x.text) + "</div>" +
          (x.suggestion ? '<div class="cw-bi-x"><i>改法</i>' + esc(x.suggestion) + "</div>" : "") +
          '<div class="cw-bi-f"><span class="cw-hint">' + esc(srcLabel(x.source)) + "</span>" +
            '<button class="mini" data-c="ib-del" data-id="' + esc(x.id) + '">移除</button></div>' +
        "</div>";
      }).join("");
    }
    html += "</div>";
    paint('<div class="cw-wrap">' + html + "</div>");
  }

  /* ---- 词汇短语本 ---- */
  function renderVocab() {
    var all = load().vocab || [];
    function rows() {
      var q = VB_FIL.q.trim().toLowerCase();
      var list = all.filter(function (v) {
        if (q && (v.english + " " + v.chinese).toLowerCase().indexOf(q) < 0) return false;
        return true;
      }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
      if (!list.length) {
        return '<div class="empty">' + (all.length
          ? (q ? "没搜到「" + esc(VB_FIL.q) + "」，换个词试试。" : "这个筛选下没有条目。")
          : "词汇本是空的。批改报告里的「可积累词汇」可以逐条收进来。") + "</div>";
      }
      return list.map(function (v) {
        return '<div class="cw-bi">' +
          '<div class="cw-bi-h"><code class="good">' + esc(v.english) + "</code>" +
            '<span class="cw-bi-zh">' + esc(v.chinese) + "</span>" +
            (v.count > 1 ? '<span class="cw-sev rev">出现 ' + v.count + " 次</span>" : "") +
          "</div>" +
          (v.example ? '<div class="cw-bi-x"><i>例句</i>' + esc(v.example) + "</div>" : "") +
          '<div class="cw-bi-f"><span class="cw-hint">' + esc(srcLabel(v.source)) + "</span>" +
            '<button class="mini" data-c="vb-del" data-id="' + esc(v.id) + '">移除</button></div>' +
        "</div>";
      }).join("");
    }
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">词汇短语本<small>' + all.length + " 条</small></div>" +
      '<button class="mini" data-c="memo-mode" data-v="vocab">默写单词</button>' +
      "</div>";
    html += '<div class="cw-filters"><input id="vb-q" class="cw-search" placeholder="搜英文 / 中文" value="' + esc(VB_FIL.q) + '"></div>';
    html += '<div class="cw-sn" id="vb-n"></div>';
    html += '<div class="cw-book" id="vb-list">' + rows() + "</div>";
    paint('<div class="cw-wrap">' + html + "</div>");
    bindSearch("#vb-q", VB_FIL, "q", rows, "vb-list", "vb-n");
  }

  function srcLabel(qid) {
    var q = qById(qid);
    if (!q) return "来源：手动/导入";
    return "来源：" + q.year + " 英语二 " + (q.type === "small" ? "小作文" : "大作文");
  }

  /* ---------------- 分类多级选择器 ----------------
   * 分类层级最深有 5 级（小作文/书信/被动写信第一段/第一段：背景+意图），
   * 让用户手打「A / B / C」既慢又容易打错一个字就多出一个新分类。
   * 这里做成「面包屑 + 逐级下钻 + 跨层搜索 + 每级可新建」：
   *   - 面包屑每一级都能点回去，等于随时能改上层；
   *   - 列表显示每级「几条 + 几个子类」，深的层级一眼看得出该往哪走；
   *   - 搜索直接搜整条路径，命中后点一下就是完整路径（不用一级级点）。
   */
  var PICK = { path: [], q: "", newMode: false, target: "" };

  function catTree() {
    var root = { name: "", kids: [], map: {}, n: 0 };
    (load().templates || []).forEach(function (t) {
      var p = (t.category_path || []).filter(Boolean);
      if (!p.length) return;
      var cur = root;
      p.forEach(function (nm) {
        if (!cur.map[nm]) {
          cur.map[nm] = { name: nm, kids: [], map: {}, n: 0 };
          cur.kids.push(cur.map[nm]);
        }
        cur = cur.map[nm];
      });
      cur.n++;
    });
    return root;
  }

  function nodeAt(root, path) {
    var cur = root;
    for (var i = 0; i < path.length; i++) {
      if (!cur.map[path[i]]) return null;
      cur = cur.map[path[i]];
    }
    return cur;
  }

  function subCount(node) {
    var n = node.n;
    node.kids.forEach(function (k) { n += subCount(k); });
    return n;
  }

  function catAllPaths(root) {
    var out = [];
    (function walk(node, path) {
      node.kids.forEach(function (k) {
        var p = path.concat(k.name);
        out.push({ path: p, n: k.n, sub: subCount(k), leaf: !k.kids.length });
        walk(k, p);
      });
    })(root, []);
    return out;
  }

  function openCatPicker() {
    var v = ($("#tf-cat") && $("#tf-cat").value) || "";
    PICK.path = v.split("/").map(function (x) { return x.trim(); }).filter(Boolean);
    PICK.q = "";
    PICK.newMode = false;
    var box = $("#cw-cat");
    if (!box) {
      box = document.createElement("div");
      box.id = "cw-cat";
      box.className = "cw-cat";
      el().appendChild(box);
    }
    box.hidden = false;
    paintCat();
  }
  function closeCatPicker() {
    var box = $("#cw-cat");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }

  function paintCat() {
    var box = $("#cw-cat");
    if (!box) return;
    var root = catTree();
    var node = nodeAt(root, PICK.path) || root;
    var crumb = ['<button class="cw-crumb-i' + (PICK.path.length ? "" : " on") + '" data-c="cat-go" data-i="0">全部分类</button>'];
    PICK.path.forEach(function (nm, i) {
      crumb.push('<span class="cw-crumb-s">/</span>' +
        '<button class="cw-crumb-i' + (i === PICK.path.length - 1 ? " on" : "") +
        '" data-c="cat-go" data-i="' + (i + 1) + '">' + esc(nm) + "</button>");
    });
    var html = '<div class="cw-cat-mask" data-c="cat-close"></div>' +
      '<div class="cw-cat-p">' +
        '<div class="cw-cat-h"><b>选择分类</b>' +
          '<span class="cw-hint">' + (PICK.path.length ? "第 " + PICK.path.length + " 级，最深的在第 5 级" : "顶层") + "</span>" +
          '<button class="mini" data-c="cat-close">关闭</button></div>' +
        '<div class="cw-cat-crumb" id="cat-crumb">' + crumb.join("") + "</div>" +
        '<input id="cat-q" class="cw-search" placeholder="搜分类（可搜任意一级）" value="' + esc(PICK.q) + '">' +
        '<div class="cw-cat-list" id="cat-list"></div>' +
        (PICK.newMode
          ? '<div class="cw-cat-new"><input id="cat-new-in" placeholder="新分类名（建在「' +
              esc(PICK.path.length ? PICK.path.join(" / ") : "根目录") + '」下）">' +
            '<button class="mini primary" data-c="cat-new-ok">建好并选中</button>' +
            '<button class="mini" data-c="cat-new-cancel">取消</button></div>'
          : "") +
        '<div class="cw-cat-f">' +
          '<div class="cw-cat-cur">当前：<b>' + esc(PICK.path.length ? PICK.path.join(" / ") : "（未选）") + "</b></div>" +
          '<button class="mini" data-c="cat-new">＋ 新建子分类</button>' +
          '<button class="mini primary" data-c="cat-ok"' + (PICK.path.length ? "" : " disabled") + ">就选这一层</button>" +
        "</div>" +
      "</div>";
    box.innerHTML = html;
    paintCatList();
    bindSearch("#cat-q", PICK, "q", catRows, "cat-list", null);
    var q = $("#cat-q");
    if (q) q.focus();
  }

  /* 分类列表内容（只返回 HTML，搜索时局部替换，输入框不重建） */
  function catRows() {
    var root = catTree();
    var q = PICK.q.trim().toLowerCase();
    if (q) {
      var hits = catAllPaths(root).filter(function (x) {
        return x.path.join(" / ").toLowerCase().indexOf(q) >= 0;
      });
      return hits.length
        ? hits.slice(0, 80).map(function (x) {
            return '<button class="cw-cat-i hit" data-c="cat-set" data-path="' + esc(x.path.join("/")) + '">' +
              '<span class="nm">' + esc(x.path[x.path.length - 1]) + "</span>" +
              '<span class="pa">' + esc(x.path.slice(0, -1).join(" / ") || "根目录") + "</span>" +
              '<span class="n">' + x.sub + " 条</span><span class=\"ar\">›</span></button>";
          }).join("")
        : '<div class="cw-cat-empty">没有匹配的分类。可以点下面「新建子分类」或换个词。</div>';
    }
    var node = nodeAt(root, PICK.path) || root;
    var out = node.kids.map(function (k) {
      var sub = subCount(k);
      return '<button class="cw-cat-i" data-c="cat-into" data-name="' + esc(k.name) + '">' +
        '<span class="nm">' + esc(k.name) + "</span>" +
        '<span class="n">' + sub + " 条" + (k.kids.length ? " · " + k.kids.length + " 个子类" : "") + "</span>" +
        (k.kids.length ? '<span class="ar">›</span>' : '<span class="ar dot">·</span>') +
        "</button>";
    }).join("");
    if (!node.kids.length) {
      out = '<div class="cw-cat-empty">这一层没有子分类。可以直接「就选这一层」，或新建子分类。</div>';
    }
    return out;
  }

  function paintCatList() {
    var list = $("#cat-list");
    if (!list) return;
    list.innerHTML = catRows();
  }

  function catApply(path) {
    var v = (path || PICK.path || []).join(" / ");
    var inp = $("#tf-cat");
    if (inp) inp.value = v;
    closeCatPicker();
    catHint();
  }

  /* 输入框下面那行提示：这个分类下已有几条，或者它是个还没人用过的新分类 */
  function catHint() {
    var box = $("#tf-cat-hint");
    if (!box) return;
    var v = (($("#tf-cat") && $("#tf-cat").value) || "").trim();
    var path = v.split("/").map(function (x) { return x.trim(); }).filter(Boolean);
    if (!path.length) { box.textContent = "还没选分类。默写要按分类出题，必须先选。"; box.className = "cw-pick-hint bad"; return; }
    var root = catTree();
    var node = nodeAt(root, path);
    var same = (load().templates || []).filter(function (t) {
      return (t.category_path || []).join(" / ") === path.join(" / ");
    }).length;
    if (!node) {
      box.textContent = "新分类（模板库里还没有这一层）· " + path.length + " 级";
      box.className = "cw-pick-hint new";
    } else if (!node.kids.length) {
      box.textContent = "叶子分类 · 这里已有 " + same + " 条";
      box.className = "cw-pick-hint";
    } else {
      box.textContent = "这一层有 " + node.kids.length + " 个子分类 · 直接挂在这一层的有 " + same + " 条";
      box.className = "cw-pick-hint";
    }
  }

  /* ---------------- 模板库 ---------------- */  var TPL_BANK = (D.templates && D.templates.items) || [];
  var TPL_BANK_VER = (D.templates && D.templates.ver) || 1;
  var TPL_NOTES = (D.templates && D.templates.notes) || [];
  var TPL_NODES = (D.templates && D.templates.nodes) || [];   // 原文里的目录骨架（含层级与原始顺序）
  var TFIL = { scope: "all", q: "", cat: "" };
  var TEDIT = null;          // 正在编辑的模板
  var TEDIT_PF = null;       // 新增模板时的预填（来自报告/选区）

  function bankTpl(t) {
    return {
      id: t.id || uid("t_"), category_path: t.category_path || [], type: t.type || "sentence",
      cue_zh: t.cue_zh || "", english: t.english || "", translation_zh: t.translation_zh || "",
      usage_notes: "", tags: [], priority: t.priority || "core",
      has_correction: !!t.has_correction, status: "pending",
      source: t.source || "英语作文.md", provenance: "user_template",
      right: 0, wrong: 0, streak: 0, lastReview: 0, nextReview: 0,
      seq: bankIndex(t.id),                        // 组内顺序 = 原文顺序（导入时的下标）
      createdAt: Date.now(), updatedAt: Date.now(), rev: 1
    };
  }
  function bankIndex(id) {
    for (var i = 0; i < TPL_BANK.length; i++) if (TPL_BANK[i].id === id) return i;
    return -1;
  }
  /* 组内排序用的序号：老数据没有 seq 就按原文下标补，用户新增的排在该组末尾 */
  function tplSeqOf(t) {
    if (typeof t.seq === "number") return t.seq;
    var i = bankIndex(t.id);
    return i < 0 ? 1e9 + (t.createdAt || 0) : i;
  }
  /* 迁移：147 条老数据没有 seq，一次性补上（不改其它字段，不动 schema 版本） */
  function migrateSeq(c) {
    var dirty = false;
    (c.templates || []).forEach(function (t) {
      if (typeof t.seq !== "number") {
        var i = bankIndex(t.id);
        t.seq = i < 0 ? 1e9 + (t.createdAt || 0) : i;
        dirty = true;
      }
    });
    if (dirty) save();
  }

  /* 首次打开把导入的模板灌进 doc（之后以 doc 为准，导入不再覆盖用户改动）。
     题库版本升级（比如这次补了 6 张表格 → 147 条）时按 id 增量补齐，
     用户改过的条目不动；用户删掉的记在 tplDropped 里，不再复活。 */
  function ensureTemplates() {
    var c = load();
    if (c.tplSeeded && c.tplVer === TPL_BANK_VER) { migrateSeq(c); return c; }
    var have = {}, drop = {};
    (c.templates || []).forEach(function (t) { have[t.id] = 1; });
    (c.tplDropped || []).forEach(function (id) { drop[id] = 1; });
    var added = 0;
    TPL_BANK.forEach(function (t) {
      if (have[t.id] || drop[t.id]) return;
      c.templates.push(bankTpl(t));
      added++;
    });
    c.tplSeeded = 1;
    c.tplVer = TPL_BANK_VER;
    migrateSeq(c);
    if (added) save();
    return c;
  }
  function tplOf(id) {
    return load().templates.filter(function (t) { return t.id === id; })[0] || null;
  }
  function cats() {
    var m = {}, out = [];
    load().templates.forEach(function (t) {
      var k = (t.category_path || []).join(" / ");
      if (!k) return;
      if (!m[k]) { m[k] = 0; out.push(k); }
      m[k]++;
    });
    return out.map(function (k) { return { path: k, n: m[k] }; });
  }
  function tplFiltered() {
    var q = TFIL.q.trim().toLowerCase();
    return load().templates.filter(function (t) {
      if (TFIL.scope === "pending" && t.status !== "pending") return false;
      if (TFIL.scope === "verified" && t.status !== "verified") return false;
      if (TFIL.scope === "rejected" && t.status !== "rejected") return false;
      if (TFIL.scope === "small" && (t.category_path || [])[0] !== "小作文") return false;
      if (TFIL.scope === "big" && (t.category_path || [])[0] !== "大作文") return false;
      if (TFIL.cat && (t.category_path || []).join(" / ") !== TFIL.cat) return false;
      if (q) {
        var hay = (t.english + " " + t.cue_zh + " " + (t.category_path || []).join(" ")).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  /* ---------------- 待校对：导出 md / DS 批量校验 ----------------
   * 目的：模板句对不对这件事不该靠人工一条条点。导出 md 给 GPT 看，
   * 或者直接让 DeepSeek 按同一套标准判 pass / fix / drop，判过就算 verified。
   */
  var TPL_VER = null;          // { running, done, total, ok, fix, drop, skip, err }
  var TPL_VER_BATCH = 20;

  function dlText(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || "text/markdown;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      return true;
    } catch (e) { return false; }
  }

  function mdOfTemplates(list) {
    var out = [];
    out.push("# 考研英语二作文 · 模板校对请求");
    out.push("");
    out.push("来源：个人笔记《英语作文》+ 其中 6 张内嵌表格（核心论证词组等）。共 **" + list.length + "** 条待校对。");
    out.push("");
    out.push("## 一、判定标准");
    out.push("");
    out.push("逐条判断这条英文能否**直接用于考研英语二作文**：");
    out.push("");
    out.push("1. 语法正确（时态、主谓一致、单复数、冠词、介词、句子结构）；");
    out.push("2. 搭配地道、不是中式英语、没有拼写错误；");
    out.push("3. 与中文提示的意思对应；");
    out.push("4. 占位符 `____` `___` `sth.` `sb.` `某活动` `A, B` 是刻意留的，不是错误；");
    out.push("5. `type=phrase` 的词组只判搭配与拼写，不要求是完整句子。");
    out.push("");
    out.push("**不要**因为“有更高级的同义表达”就判错（improve 不必改成 enhance）；");
    out.push("`fix` 只改错处，保留原结构、原占位符写法，不要顺手润色。拿不准就 `pass`。");
    out.push("");
    out.push("## 二、输出格式（严格 JSON，不要解释文字）");
    out.push("");
    out.push("```json");
    out.push('{"results":[{"id":"t_001","verdict":"pass","corrected":"","reason":"搭配正确"}]}');
    out.push("```");
    out.push("");
    out.push("- `verdict` 只能是 `pass` / `fix` / `drop`；");
    out.push("- `results` 必须覆盖下面每一条 `id`，条数与顺序一致；");
    out.push("- `fix` 时 `corrected` 写**改后的完整英文**（非空）；`pass` / `drop` 留空；");
    out.push("- `reason` 用中文一句话说明。");
    out.push("");
    out.push("## 三、待校对条目（" + list.length + " 条）");
    out.push("");
    list.forEach(function (t) {
      out.push("### " + t.id);
      out.push("");
      out.push("- 分类：" + (t.category_path || []).join(" / "));
      out.push("- 类型：" + (t.type || "sentence"));
      out.push("- 中文：" + (t.cue_zh || "（无）"));
      out.push("- 英文：" + (t.english || ""));
      if (t.source) out.push("- 来源：" + t.source);
      if (t.has_correction) out.push("- 备注：**原文带加粗订正痕迹，重点看这里**");
      out.push("");
    });
    return out.join("\n");
  }

  function mdOfExtras() {
    var out = [];
    var c = load();
    if (TPL_NOTES.length) {
      out.push("## 四、未自动配对的原文块（" + TPL_NOTES.length + " 段，只作参考，不用逐条判）");
      out.push("");
      out.push("这些是原文里的讲解、要点、多选项混写，解析器没有硬拆成模板。如果里面有现成好句，可另外告诉我。");
      out.push("");
      TPL_NOTES.slice(0, 400).forEach(function (n) {
        out.push("- [" + (n.category_path || []).join(" / ") + "] " + n.text);
      });
      out.push("");
    }
    var bank = (D.writing && D.writing.items) || [];
    if (bank.length) {
      out.push("## 五、真题题干核对（" + bank.length + " 篇）");
      out.push("");
      out.push("请只检查：题干有没有漏字/错词、`requirements` 是否与题干一致、词数是否与题干一致。");
      out.push("");
      bank.forEach(function (q) {
        out.push("### " + q.id + " · " + q.year + " 英语二 " + (q.type === "small" ? "小作文" : "大作文"));
        out.push("");
        out.push("- 题干：" + String(q.directions || "").replace(/\n+/g, " "));
        (q.requirements || []).forEach(function (r, i) {
          out.push("- 要求 " + (i + 1) + "：" + r);
        });
        out.push("- 词数：" + ((q.word_limit && q.word_limit.text) || "题干未写"));
        out.push("");
      });
    }
    return out.join("\n");
  }

  function exportPendingMd(scope) {
    var c = ensureTemplates();
    var list = c.templates.filter(function (t) {
      if (scope === "all") return true;
      if (scope === "pending") return t.status !== "verified";
      return t.status !== "verified";
    });
    if (!list.length) { toast("没有要导出的条目"); return; }
    var md = mdOfTemplates(list) + "\n" + mdOfExtras();
    var name = "作文模板_待校对_" + new Date().toISOString().slice(0, 10) + ".md";
    if (dlText(name, md)) toast("已导出 " + list.length + " 条 → " + name);
    else { legacyCopy(md); toast("下载被拦，已复制到剪贴板"); }
  }

  /* ---------------- 一键打包：整个模板库 → 一份可读 md ----------------
   * 和上面的「导出待校对」不是一回事：这份是给人 / 给 GPT 读的完整积累稿。
   * 顺序按目录树深度优先（= 原文标题顺序），已剔除的条目不收录，
   * 末尾附「没配成模板的原文块」。同一套格式也在 tools/export_templates_md.py 里，
   * 两边输出应逐字一致，改一处记得改另一处。
   */
  function pkLine(s) { return String(s == null ? "" : s).split(/\s+/).join(" ").trim(); }

  function pkJunkNote(txt) {
    var s = pkLine(txt);
    if (s.length < 6) return true;
    if (s.length <= 8 && /[：:]$/.test(s)) return true;
    return s === "➕" || s === "-";
  }

  function packItem(t, i) {
    var en = pkLine(t.english), cues = pkLine(t.cue_zh), lines = [];
    var head = i + ". **" + en + "**";
    if (t.type === "phrase") head += "（词组）";
    if (t.status === "pending") head += " · 待校对";
    lines.push(head);
    if (cues) lines.push("   - 中文：" + cues);
    var note = pkLine(t.usage_notes);
    if (note) lines.push("   - 备注：" + note);
    var vp = t.vparts || {}, alts = (vp.alts || []).filter(Boolean), pick = vp.pick || 0;
    if (alts.length && alts[pick] === t.english) {
      var others = alts.filter(function (x, xi) { return xi !== pick; });
      if (others.length) lines.push("   - 备选：" + others.join(" ／ "));
    }
    var src = pkLine(t.source);
    if (src && src !== "英语作文.md") lines.push("   - 来源：" + src);
    return lines;
  }

  function packMdOf(list) {
    list = list || [];
    var ver = 0, pend = 0, rej = 0, keep = [];
    list.forEach(function (t) {
      if (t.status === "rejected") { rej++; return; }
      if (t.status === "verified") ver++; else pend++;
      keep.push(t);
    });
    var d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var stamp = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes());

    var out = [];
    out.push("# 考研英语二作文 · 模板积累");
    out.push("");
    out.push("> 个人模板库整理稿，导出于 " + stamp);
    out.push("> 共 " + list.length + " 条，收录 " + keep.length + " 条（已确认 " + ver +
      (pend ? " · 待校对 " + pend : "") + "）" + (rej ? "，已剔除 " + rej + " 条不收录" : ""));
    out.push("> 英文可直接用在作文里；`____`、`A`、`B`、`某活动`、`sth.` 是刻意留的占位符，不是错误。");
    out.push("");
    out.push("---");

    var ord = tplPathOrder(), groups = {}, keys = [];
    keep.forEach(function (t) {
      var k = (t.category_path || []).filter(Boolean).join(" / ") || "（未分类）";
      if (!groups[k]) { groups[k] = []; keys.push(k); }
      groups[k].push(t);
    });
    keys.sort(function (a, b) {
      var x = ord[a] == null ? 1e9 : ord[a], y = ord[b] == null ? 1e9 : ord[b];
      return x - y;
    });
    function subtotal(k) {
      var n = 0;
      keys.forEach(function (kk) {
        if (kk === k || kk.indexOf(k + " / ") === 0) n += groups[kk].length;
      });
      return n;
    }

    var shown = [];
    keys.forEach(function (k) {
      var parts = k === "（未分类）" ? ["（未分类）"] : k.split(" / ");
      var common = 0;
      while (common < parts.length && common < shown.length && shown[common] === parts[common]) common++;
      for (var dp = common; dp < parts.length; dp++) {
        var lv = Math.min(dp + 2, 6);
        out.push("");
        out.push(new Array(lv + 1).join("#") + " " + parts[dp] +
          "（" + subtotal(parts.slice(0, dp + 1).join(" / ")) + " 条）");
      }
      shown = parts;
      out.push("");
      groups[k].slice().sort(function (a, b) { return tplSeqOf(a) - tplSeqOf(b); })
        .forEach(function (t, i) { out.push.apply(out, packItem(t, i + 1)); });
    });

    var by = {}, nk = [];
    TPL_NOTES.forEach(function (n) {
      var txt = pkLine(n.text);
      if (pkJunkNote(txt)) return;
      var k = (n.category_path || []).filter(Boolean).join(" / ") || "（未分类）";
      if (!by[k]) { by[k] = []; nk.push(k); }
      if (by[k].indexOf(txt) < 0) by[k].push(txt);
    });
    var total = 0;
    nk.forEach(function (k) { total += by[k].length; });
    if (total) {
      out.push("");
      out.push("---");
      out.push("");
      out.push("## 附：原文里没配成模板的要点与例句（" + total + " 段）");
      out.push("");
      out.push("> 来自《英语作文》原文的讲解、提示、多选项混写，解析时没有硬拆成模板，留作参考，不是可直接套用的模板。");
      nk.forEach(function (k) {
        out.push("");
        out.push("### " + k.split(" / ").join(" › ") + "（" + by[k].length + " 段）");
        out.push("");
        by[k].forEach(function (txt) { out.push("- " + txt); });
      });
    }
    return out.join("\n").replace(/\s+$/, "") + "\n";
  }

  function packTemplatesMd() {
    var c = ensureTemplates();
    var md = packMdOf(c.templates);
    var d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var name = "作文模板-积累-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + ".md";
    var n = c.templates.filter(function (t) { return t.status !== "rejected"; }).length;
    if (dlText(name, md)) toast("已打包 " + n + " 条 → " + name);
    else { legacyCopy(md); toast("下载被拦，已复制到剪贴板"); }
  }

  function verifySheet() {
    var c = ensureTemplates();
    var pend = c.templates.filter(function (t) { return t.status !== "verified"; }).length;
    var html = '<div class="cw-sheet cw-sheet-ver">' +
      '<div class="cw-sheet-t">模板校验</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-kv"><span>待校对</span><b>' + pend + "</b></div>" +
        '<div class="cw-kv"><span>已确认</span><b>' + (c.templates.length - pend) + "</b></div>" +
        '<div class="cw-todo" style="margin-top:12px">' +
          "<b>让 DeepSeek 判一遍</b>：按「能否直接用于考研作文」逐条判 pass / fix / drop。" +
          "pass 直接标已确认，fix 用最小修改后的英文覆盖（原句留存可回滚），drop 剔除出默写。" +
        "</div>" +
        '<div class="cw-todo" style="margin-top:10px">' +
          "<b>或者导出 md 给 GPT 看</b>：文件里已写好判定标准与 JSON 输出格式，粘回来即可。" +
        "</div>" +
        '<div class="cw-hint" style="margin-top:10px">当前模型：' + esc((aiSettings().model || "deepseek-chat")) +
          "。会分 " + Math.ceil(pend / TPL_VER_BATCH) + " 批，每批 " + TPL_VER_BATCH + " 条。</div>" +
      "</div>" +
      '<div class="cw-sheet-f">' +
        '<button class="mini" data-c="sheet-close">取消</button>' +
        '<button class="mini" data-c="tpl-export">导出 md</button>' +
        '<button class="mini primary" data-c="tpl-verify" data-v="pending">开始校验（' + pend + " 条）</button>" +
      "</div></div>";
    sheet(html);
  }

  function verifyProgress() {
    var V = TPL_VER || {};
    var html = '<div class="cw-sheet cw-sheet-ver">' +
      '<div class="cw-sheet-t">正在校验模板</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-ver-bar"><i id="tpl-ver-bar" style="width:' +
          (V.total ? Math.round(V.done / V.total * 100) : 0) + '%"></i></div>' +
        '<div class="cw-kv"><span>进度</span><b id="tpl-ver-num">' + V.done + " / " + V.total + "</b></div>" +
        '<div class="cw-kv"><span>通过 pass</span><b id="tpl-ver-ok">' + V.ok + "</b></div>" +
        '<div class="cw-kv"><span>修正 fix</span><b id="tpl-ver-fix">' + V.fix + "</b></div>" +
        '<div class="cw-kv"><span>剔除 drop</span><b id="tpl-ver-drop">' + V.drop + "</b></div>" +
        '<div class="cw-hint" id="tpl-ver-msg" style="margin-top:10px">' +
          (V.err ? '<span class="cw-bad">' + esc(V.err) + "</span>" : "正在请求，每批约 10–30 秒…") + "</div>" +
      "</div>" +
      '<div class="cw-sheet-f">' +
        '<button class="mini" data-c="tpl-verify-stop">' + (V.running ? "停止" : "关闭") + "</button>" +
      "</div></div>";
    var box = $(".cw-mask");
    if (box) { box.innerHTML = '<div class="cw-sheet-wrap">' + html + "</div>"; box.hidden = false; }
  }

  function verifyPaint() {
    var V = TPL_VER; if (!V) return;
    var b = $("#tpl-ver-bar"); if (b) b.style.width = (V.total ? Math.round(V.done / V.total * 100) : 0) + "%";
    var n = $("#tpl-ver-num"); if (n) n.textContent = V.done + " / " + V.total;
    var o = $("#tpl-ver-ok"); if (o) o.textContent = V.ok;
    var f = $("#tpl-ver-fix"); if (f) f.textContent = V.fix;
    var d = $("#tpl-ver-drop"); if (d) d.textContent = V.drop;
    var m = $("#tpl-ver-msg"); if (m && V.err) m.innerHTML = '<span class="cw-bad">' + esc(V.err) + "</span>";
  }

  /* 按 id 把一批裁决落库（可单测：不联网也能喂 JSON 进来） */
  function applyVerdicts(batch, obj) {
    var rows = (obj && (obj.results || obj.items)) || [];
    if (!rows.length) throw new Error("返回里没有 results 数组");
    var want = {}, byId = {};
    batch.forEach(function (t) { want[t.id] = 1; byId[t.id] = t; });
    var st = { ok: 0, fix: 0, drop: 0, skip: 0, bad: [] };
    rows.forEach(function (r) {
      var id = r && r.id;
      if (!id || !want[id]) { st.skip++; return; }
      var t = byId[id];
      var v = String(r.verdict || "").toLowerCase();
      if (v === "pass") {
        t.status = "verified"; st.ok++;
      } else if (v === "fix") {
        var cor = String(r.corrected || "").trim();
        if (!cor) { st.skip++; return; }
        if (cor !== t.english) {
          t.englishBeforeFix = t.englishBeforeFix || [];
          t.englishBeforeFix.push({ en: t.english, at: Date.now(), by: "ds" });
          if (t.englishBeforeFix.length > 5) t.englishBeforeFix.shift();
          t.english = cor;
        }
        t.status = "verified"; st.fix++;
      } else if (v === "drop") {
        t.status = "rejected"; st.drop++;
      } else { st.skip++; return; }
      t.verify = { by: "ds", at: Date.now(), ver: promptVer("tplcheck"), reason: String(r.reason || "") };
      t.updatedAt = Date.now();
      t.rev = (t.rev || 1) + 1;
    });
    /* 返回里漏掉的 id 保持原状，不当作 pass */
    var seen = {};
    rows.forEach(function (r) { if (r && r.id) seen[r.id] = 1; });
    batch.forEach(function (t) { if (!seen[t.id]) st.skip++; });
    return st;
  }

  async function runVerify(scope) {
    var c = ensureTemplates();
    var pool = c.templates.filter(function (t) {
      return scope === "all" ? true : t.status !== "verified";
    });
    if (!pool.length) { toast("没有待校对的条目"); return; }
    if (!aiSettings().key) { toast("先配置 DeepSeek API Key（右上角 ⚙）"); return; }
    TPL_VER = { running: true, done: 0, total: pool.length, ok: 0, fix: 0, drop: 0, skip: 0, err: "" };
    verifyProgress();
    for (var i = 0; i < pool.length; i += TPL_VER_BATCH) {
      if (!TPL_VER.running) break;
      var batch = pool.slice(i, i + TPL_VER_BATCH);
      var payload = batch.map(function (t) {
        return {
          id: t.id, category: (t.category_path || []).join(" / "), type: t.type || "sentence",
          zh: t.cue_zh || "", en: t.english || ""
        };
      });
      try {
        var r = await dsCall(promptOf("tplcheck"), "# 待校对条目\n" + JSON.stringify(payload, null, 1), "tplcheck");
        var obj = parseJSON(r.text);
        var st = applyVerdicts(batch, obj);
        TPL_VER.ok += st.ok; TPL_VER.fix += st.fix; TPL_VER.drop += st.drop; TPL_VER.skip += st.skip;
        TPL_VER.done += batch.length;
        save();
      } catch (e) {
        TPL_VER.err = "第 " + (Math.floor(i / TPL_VER_BATCH) + 1) + " 批失败：" + String((e && e.message) || e) +
          "（已判的已保存，可再点一次接着判）";
        TPL_VER.running = false;
        break;
      }
      verifyPaint();
    }
    TPL_VER.running = false;
    save();
    verifyPaint();
    var msg = "校验完成：通过 " + TPL_VER.ok + " · 修正 " + TPL_VER.fix + " · 剔除 " + TPL_VER.drop +
      (TPL_VER.skip ? " · 跳过 " + TPL_VER.skip : "");
    toast(msg);
    renderTpl();
  }

  /* ---------------- R1：模板库目录树 ----------------
   * 数据里本来就有 53 个目录节点（nodes，带层级 + 原文顺序），前端以前没用，
   * 只按「路径字符串」扁平分组，于是顺序变成"谁先被加进来谁在前"。
   * 这里按 nodes 建骨架，用户新建的路径挂到父节点末尾；主区按树做深度优先排序。 */
  function tplTree() {
    var root = { name: "", path: [], kids: [], map: {}, n: 0 };
    var ord = 0;
    function ensure(cur, nm, order) {
      if (!cur.map[nm]) {
        cur.map[nm] = { name: nm, path: cur.path.concat(nm), kids: [], map: {}, n: 0, ord: order };
        cur.kids.push(cur.map[nm]);
      }
      return cur.map[nm];
    }
    TPL_NODES.forEach(function (nd) {
      var p = (nd.path || []).filter(Boolean);
      if (!p.length) return;
      var cur = root;
      p.forEach(function (nm) { cur = ensure(cur, nm, ord++); });
    });
    (load().templates || []).forEach(function (t) {
      var p = (t.category_path || []).filter(Boolean);
      if (!p.length) return;
      var cur = root;
      p.forEach(function (nm) { cur = ensure(cur, nm, 1e9 + (t.createdAt || 0)); });
      cur.n++;
    });
    (function sortKids(node) {
      node.kids.sort(function (a, b) { return a.ord - b.ord; });
      node.kids.forEach(sortKids);
    })(root);
    return root;
  }

  /* 路径 → 深度优先序号（主区分组就按这个排，而不是数组顺序） */
  function resolveAlias(p) {
    var a = C.ui.pathAlias || {}, n = 0;
    while (a[p] && n++ < 6) p = a[p];
    return p;
  }
  function tplPathOrder() {
    var m = {}, i = 0;
    (function walk(node) {
      node.kids.forEach(function (k) {
        m[k.path.join(" / ")] = i++;
        walk(k);
      });
    })(tplTree());
    /* 改名后新路径不在骨架上 → 用别名找回原来的序位，别让整组掉到列表末尾 */
    Object.keys(C.ui.pathAlias || {}).forEach(function (np) {
      if (m[np] != null) return;
      var op = resolveAlias(np);
      if (m[op] != null) m[np] = m[op];
    });
    return m;
  }

  /* ---------------- R6b：多选分类一起默写 ---------------- */
  function catsSel() {
    return Array.isArray(C.ui.memoCats) ? C.ui.memoCats.slice() : [];
  }
  function setCats(list) {
    C.ui.memoCats = (list || []).filter(Boolean);
    save();
  }
  function inPrefix(p, pre) {
    return p === pre || p.indexOf(pre + " / ") === 0;
  }
  function coveredBy(sel, p) {
    for (var i = 0; i < sel.length; i++) if (inPrefix(p, sel[i])) return sel[i];
    return "";
  }
  /* 0 未选 / 1 半选（有子孙被勾）/ 2 全选（自己或祖先被勾） */
  function selState(node, sel) {
    var p = node.path.join(" / ");
    if (coveredBy(sel || catsSel(), p)) return 2;
    for (var i = 0; i < (sel || catsSel()).length; i++) {
      if ((sel || catsSel())[i].indexOf(p + " / ") === 0) return 1;
    }
    return 0;
  }
  function toggleCat(path) {
    var sel = catsSel(), cov = coveredBy(sel, path);
    if (cov) {
      /* 已选（自己或祖先）→ 连同覆盖它的那一条一起取消，并把子孙清掉 */
      setCats(sel.filter(function (x) { return x !== cov && !inPrefix(x, path); }));
      return;
    }
    setCats(sel.filter(function (x) { return !inPrefix(x, path); }).concat([path]));
  }
  function selStat() {
    var sel = catsSel(), seen = {}, v = 0, pend = 0;
    (load().templates || []).forEach(function (t) {
      var p = (t.category_path || []).join(" / ");
      if (!coveredBy(sel, p) || seen[t.id]) return;
      seen[t.id] = 1;
      if (t.status === "verified") v++;
      else if (t.status === "pending") pend++;
    });
    return { n: sel.length, v: v, pend: pend };
  }
  function catStat(pre) {
    var v = 0, pend = 0, subs = {};
    (load().templates || []).forEach(function (t) {
      var p = (t.category_path || []).join(" / ");
      if (!inPrefix(p, pre)) return;
      if (t.status === "verified") v++;
      else if (t.status === "pending") pend++;
      var rest = p.slice(pre.length).replace(/^ \/ /, "");
      if (rest && rest.indexOf(" / ") >= 0) subs[rest.split(" / ")[0]] = 1;
    });
    return { v: v, pend: pend, subs: Object.keys(subs).length, total: v + pend };
  }
  /* 批量改写 category_path：fn(oldPathArray) → newPathArray；同时记下别名保住排序 */
  function rewriteCats(oldPath, fn) {
    var c = load(), oldFull = oldPath.join(" / "), alias = C.ui.pathAlias || (C.ui.pathAlias = {}), n = 0;
    (c.templates || []).forEach(function (t) {
      var p = t.category_path || [], s = p.join(" / ");
      if (!inPrefix(s, oldFull)) return;
      var np = fn(p.slice());
      if (!np || !np.length) return;
      var nf = np.join(" / ");
      if (nf === s) return;
      alias[nf] = s;
      t.category_path = np;
      t.updatedAt = Date.now();
      t.rev = (t.rev || 1) + 1;
      n++;
    });
    /* 展开状态也要跟着改名，否则改名后子树是收起的，点不到里面 */
    if (C.ui.tplOpen && typeof C.ui.tplOpen === "object") {
      var no = {};
      Object.keys(C.ui.tplOpen).forEach(function (k) {
        if (inPrefix(k, oldFull)) no[fn(k.split(" / ")).join(" / ")] = C.ui.tplOpen[k];
        else no[k] = C.ui.tplOpen[k];
      });
      C.ui.tplOpen = no;
    }
    /* 选中态 / 当前定位也跟着走 */
    if (C.ui.memoCats && C.ui.memoCats.length) {
      C.ui.memoCats = C.ui.memoCats.map(function (x) { return inPrefix(x, oldFull) ? fn(x.split(" / ")).join(" / ") : x; });
    }
    if (C.ui.tplCur && inPrefix(C.ui.tplCur, oldFull)) C.ui.tplCur = fn(C.ui.tplCur.split(" / ")).join(" / ");
    save();
    return n;
  }
  function allCatPaths() {
    return catAllPaths(tplTree()).map(function (x) { return x.path.join(" / "); });
  }
  /* 目录节点 ⋯ 菜单 */
  function treeMenu(path) {
    var pp = String(path || "").split(" / ").filter(Boolean);
    if (!pp.length) return;
    var st = catStat(pp.join(" / "));
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">' + esc(pp[pp.length - 1]) + "</div>" +
      '<div class="cw-sheet-b">' +
        '<div class="cw-hint">' + esc(pp.join(" › ")) + " · " + st.v + " 条已确认" +
          (st.pend ? " · " + st.pend + " 条待校对" : "") + (st.subs ? " · " + st.subs + " 个子分类" : "") + "</div>" +
        '<div class="cw-cat-ops">' +
          '<button class="cw-cat-op" data-c="cat-op" data-op="rename" data-path="' + esc(pp.join(" / ")) + '">重命名</button>' +
          '<button class="cw-cat-op" data-c="cat-op" data-op="move" data-path="' + esc(pp.join(" / ")) + '">移动到…</button>' +
          '<button class="cw-cat-op" data-c="cat-op" data-op="merge" data-path="' + esc(pp.join(" / ")) + '">合并到…</button>' +
          '<button class="cw-cat-op danger" data-c="cat-op" data-op="del" data-path="' + esc(pp.join(" / ")) + '">删除</button>' +
        "</div>" +
        '<div class="cw-hint">改名 / 移动会批量改这一层下面所有条目的分类路径；历史错点里的旧路径不追改。</div>' +
      '</div><div class="cw-sheet-f"><button class="mini primary" data-c="sheet-close">关闭</button></div></div>';
    sheet(html);
  }
  function treePickTargets(path, forMerge) {
    var self = String(path || "");
    var list = allCatPaths().filter(function (p) {
      if (p === self) return false;
      if (p.indexOf(self + " / ") === 0) return false;      /* 不能移到自己的子孙里 */
      return true;
    });
    return '<option value="">（顶层）</option>' + list.map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(p.split(" / ").join(" › ")) + "</option>";
    }).join("");
  }
  function catOpSheet(path, op) {
    var pp = String(path || "").split(" / ").filter(Boolean);
    if (!pp.length) return;
    var full = pp.join(" / "), st = catStat(full);
    var title = { rename: "重命名", move: "移动到", merge: "合并到", del: "删除" }[op] || "";
    var body = "";
    if (op === "rename") {
      body = '<label class="lf">新的这一层名字</label>' +
        '<input id="cat-op-name" value="' + esc(pp[pp.length - 1]) + '">' +
        '<div class="cw-hint">将影响 <b>' + st.total + "</b> 条（已确认 " + st.v + " / 待校对 " + st.pend + "）" +
          (st.subs ? "，涉及 " + st.subs + " 个子分类" : "") + "。</div>";
    } else if (op === "move" || op === "merge") {
      body = '<label class="lf">' + (op === "move" ? "挂到哪个父分类下" : "合并进哪个分类") + "</label>" +
        '<select id="cat-op-to">' + treePickTargets(full, op === "merge") + "</select>" +
        '<div class="cw-hint">将影响 <b>' + st.total + "</b> 条（已确认 " + st.v + " / 待校对 " + st.pend + "）。" +
          (op === "merge" ? "两边同名的会并到目标分类里。" : "") + "</div>";
    } else {
      body = '<div class="cw-hint">这个分类下还有 <b>' + st.total + "</b> 条（已确认 " + st.v + " / 待校对 " + st.pend + "）。" +
        "非空分类不能直接删——先把条目移走或合并到别处。</div>";
    }
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">' + title + " · " + esc(pp[pp.length - 1]) + "</div>" +
      '<div class="cw-sheet-b cw-form">' + body + "</div>" +
      '<div class="cw-sheet-f">' +
        '<button class="mini" data-c="sheet-close">取消</button>' +
        (op === "del"
          ? (st.total ? '<button class="mini" disabled>先移走条目</button>'
                      : '<button class="mini primary" data-c="cat-op-do" data-op="del" data-path="' + esc(full) + '">确认删除</button>')
          : '<button class="mini primary" data-c="cat-op-do" data-op="' + op + '" data-path="' + esc(full) + '">确认</button>') +
      "</div></div>";
    sheet(html);
  }
  function catOpDo(path, op) {
    var pp = String(path || "").split(" / ").filter(Boolean);
    if (!pp.length) return;
    var full = pp.join(" / ");
    if (op === "rename") {
      var nm = String((($("#cat-op-name") || {}).value) || "").trim();
      if (!nm) { toast("先写个新名字"); return; }
      if (nm.indexOf("/") >= 0) { toast("名字里不要带 /"); return; }
      if (nm === pp[pp.length - 1]) { closeSheet(); return; }
      var n1 = rewriteCats(pp, function (p) {
        return p.slice(0, pp.length - 1).concat([nm]).concat(p.slice(pp.length));
      });
      SHEET_DIRTY = 1;
      closeSheet();
      renderTpl();
      toast("已改名，影响 " + n1 + " 条");
      return;
    }
    if (op === "move") {
      var to = String((($("#cat-op-to") || {}).value) || "");
      var base = to ? to.split(" / ") : [];
      /* 保留节点自己这一层：挂到新父目录下，而不是把它压平掉 */
      var n2 = rewriteCats(pp, function (p) { return base.concat(p.slice(pp.length - 1)); });
      SHEET_DIRTY = 1;
      closeSheet();
      renderTpl();
      toast("已移动，影响 " + n2 + " 条");
      return;
    }
    if (op === "merge") {
      var to2 = String((($("#cat-op-to") || {}).value) || "");
      if (!to2) { toast("先选一个目标分类"); return; }
      var base2 = to2.split(" / ");
      var n3 = rewriteCats(pp, function (p) { return base2.concat(p.slice(pp.length)); });
      C.ui.memoCats = catsSel().filter(function (x) { return !inPrefix(x, full); });
      SHEET_DIRTY = 1;
      closeSheet();
      renderTpl();
      toast("已合并，影响 " + n3 + " 条");
      return;
    }
    if (op === "del") {
      var st2 = catStat(full);
      if (st2.total) { toast("下面还有 " + st2.total + " 条，先移走再删"); return; }
      var alias = C.ui.pathAlias || {};
      Object.keys(alias).forEach(function (k) { if (k === full || k.indexOf(full + " / ") === 0) delete alias[k]; });
      C.ui.memoCats = catsSel().filter(function (x) { return x !== full; });
      save();
      SHEET_DIRTY = 1;
      closeSheet();
      renderTpl();
      toast("空分类已移除");
      return;
    }
  }

  /* 目录树 HTML。搜索时只保留命中路径及其祖先，免得树比结果还长 */
  function tplTreeHtml() {
    var root = tplTree();
    var q = TFIL.q.trim();
    var keep = null;
    if (q) {
      keep = {};
      tplFiltered().forEach(function (t) {
        var p = (t.category_path || []).filter(Boolean);
        for (var i = 1; i <= p.length; i++) keep[p.slice(0, i).join(" / ")] = 1;
      });
    }
    var open = C.ui.tplOpen;
    if (!open || typeof open !== "object") {
      open = C.ui.tplOpen = {};
      (function seed(node, lv) {
        node.kids.forEach(function (k) {
          if (lv <= 2) open[k.path.join(" / ")] = 1;   // 默认展开前三层（5 层的目录才有导航价值）
          seed(k, lv + 1);
        });
      })(root, 1);
      save();
    }
    var sel = catsSel();
    var out = '<div class="cw-tree-h">目录' +
      '<button class="mini cw-tree-q" data-c="tree-sel-all" title="勾上全部末级分类">全选</button>' +
      '<button class="mini cw-tree-q" data-c="tree-sel-none">清空</button>' +
      '<button class="mini cw-tree-x" data-c="tree-open">收起</button></div>';
    var any = false;
    (function walk(node, lv) {
      node.kids.forEach(function (k) {
        var kp = k.path.join(" / ");
        if (keep && !keep[kp]) return;
        if (!subCount(k)) return;
        any = true;
        var isOpen = !!open[kp];
        var ck = selState(k, sel);
        out += '<div class="cw-tn-row" style="--lv:' + (k.path.length - 1) + '">' +
          '<button class="cw-tn-ck' + (ck === 2 ? " on" : ck === 1 ? " half" : "") + '" data-c="tree-sel" data-path="' + esc(kp) +
            '" title="勾上 = 连同全部子分类一起默写">' + (ck === 2 ? "☑" : ck === 1 ? "▣" : "☐") + "</button>" +
          '<button class="cw-tn-ar' + (k.kids.length ? "" : " leaf") + '" data-c="tree-fold" data-path="' + esc(kp) + '" title="展开 / 折叠">' +
            (k.kids.length ? (isOpen ? "▾" : "▸") : "·") + "</button>" +
          '<button class="cw-tn' + (C.ui.tplCur === kp ? " on" : "") + '" data-c="tree-go" data-path="' + esc(kp) + '">' +
            esc(k.name) + '<span class="cw-tn-n">' + subCount(k) + "</span></button>" +
          '<button class="cw-tn-more" data-c="tree-menu" data-path="' + esc(kp) + '" title="改名 / 移动 / 合并 / 删除">⋯</button>' +
        "</div>";
        if (isOpen) walk(k, lv + 1);
      });
    })(root, 1);
    if (!any) out += '<div class="cw-tree-empty">没有匹配的分类</div>';
    return '<aside class="cw-tree" id="tpl-tree">' + out + "</aside>";
  }

  /* 滚到某一组并高亮 1.5 秒（不重绘，所以高亮能留一会儿） */
  function tplScrollTo(path) {
    var w = el() && el().querySelector(".cw-wrap");
    if (!w) return false;
    var gs = w.querySelectorAll(".cw-tpl-g");
    for (var i = 0; i < gs.length; i++) {
      if (gs[i].dataset.path !== path) continue;
      gs[i].classList.add("hit");
      try { gs[i].scrollIntoView({ block: "start" }); } catch (e2) {}
      (function (g) { setTimeout(function () { g.classList.remove("hit"); }, 1600); })(gs[i]);
      return true;
    }
    toast("这一组现在没有条目（可能被筛选掉了）");
    return false;
  }

  /* ---- R3：模板里的「/」可替换词组 ----
   * 数据里 25 条模板带 /（词级、短语级、整句二选一都有），以前只是一段纯文本。
   * 这里保守切分：整句按 / 拆 2–5 段，每段必须以字母开头，含日期/URL 的一律不切。 */
  function tplVars(t) {
    if (!t) return null;
    if (t.vparts && t.vparts.alts && t.vparts.alts.length >= 1) return t.vparts;
    if (t.noVar) return null;
    var s0 = String(t.english || "");
    if (s0.indexOf("/") < 0) return null;
    if ((s0.match(/\//g) || []).length > 4) { t.noVar = 1; return null; }
    if (/\d{4}\s*\/\s*\d{1,2}|https?:|www\.|\.com\//i.test(s0)) { t.noVar = 1; return null; }
    var segs = s0.split("/").map(function (x) { return x.trim(); }).filter(Boolean);
    if (segs.length < 2 || segs.length > 5) { t.noVar = 1; return null; }
    if (!segs.every(function (x) { return /[A-Za-z]/.test(x.charAt(0)); })) { t.noVar = 1; return null; }
    t.vparts = { alts: segs, pick: 0, raw: s0 };
    t.vraw = s0;                    /* 记住带 / 的原串，删候选删到只剩一条后还能「恢复默认」 */
    return t.vparts;
  }
  function tplPickVar(id, i, by) {
    var t = tplOf(id), v = tplVars(t);
    if (!v || !v.alts[i]) return;
    v.pick = i;
    t.english = v.alts[i];
    t.status = "pending";
    t.vHistory = (t.vHistory || []).concat([{ at: Date.now(), en: t.english, by: by || "user" }]).slice(-20);
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
    save();
    /* 弹层开着就只重开弹层，别把整页刷掉（否则弹层瞬间消失） */
    var mask = $(".cw-mask");
    if (mask && !mask.hidden) varSheet(id); else renderTpl();
  }
  var VAR_UNDO = null;            /* 删候选的 10 秒撤销位 */
  var SHEET_DIRTY = 0;            /* 弹层里改过模板，关掉时要重绘列表 */
  function varSheet(id) {
    var t = tplOf(id), v = tplVars(t);
    if (!v) { toast("这句没有可替换的词组"); return; }
    var undo = (VAR_UNDO && VAR_UNDO.id === id && Date.now() - VAR_UNDO.at < 10500)
      ? '<div class="cw-var-undo">已删掉一个候选<button class="mini" data-c="var-undo" data-id="' + esc(id) + '">撤销</button></div>'
      : "";
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">替换这个词组</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-hint">点一个候选就换上；换完这句回到「待校对」，等校验通过再用。右边的 × 删掉不想要的候选。</div>' +
        undo +
        v.alts.map(function (x, i) {
          return '<div class="cw-var-line">' +
            '<button class="cw-var-row' + (v.pick === i ? " on" : "") + '" data-c="var-pick" data-id="' + esc(id) + '" data-i="' + i + '">' +
            '<span class="cw-var-n">' + (i + 1) + "</span>" +
            (v.pick === i ? "✓ " : "") + esc(x) + "</button>" +
            '<button class="mini cw-var-x" data-c="var-del" data-id="' + esc(id) + '" data-i="' + i + '" title="删掉这个候选">×</button>' +
            "</div>";
        }).join("") +
        (v.alts.length <= 1 ? '<div class="cw-hint">只剩一个候选，等于没得换；再删这句就回到普通句子。</div>' : "") +
        '<div class="cw-var-add"><input id="var-new" placeholder="自己加一个（完整片段）">' +
          '<button class="mini" data-c="var-add" data-id="' + esc(id) + '">加入</button></div>' +
        '<div class="cw-var-ds"><button class="mini" data-c="var-ds" data-id="' + esc(id) + '">让 DS 再换 3 个</button>' +
          '<button class="mini" data-c="var-reset" data-id="' + esc(id) + '" title="按原句里的 / 重新切分">恢复默认候选</button>' +
          '<span class="cw-hint" id="var-ds-note"></span></div>' +
      '</div><div class="cw-sheet-f"><button class="mini" data-c="sheet-close">关闭</button></div></div>';
    sheet(html);
  }
  /* R4：删候选（可撤销 10 秒） */
  function varDel(id, i) {
    var t = tplOf(id), v = tplVars(t);
    if (!t || !v) return;
    i = parseInt(i, 10);
    if (isNaN(i) || !v.alts[i]) return;
    if (v.alts.length <= 1) { toast("只剩一个候选了；想还原就点「恢复默认候选」"); return; }
    VAR_UNDO = {
      id: id, at: Date.now(),
      before: { alts: v.alts.slice(), pick: v.pick, en: t.english, status: t.status, hasV: v.alts.length > 1 }
    };
    v.alts.splice(i, 1);
    if (v.pick >= v.alts.length || v.pick === i) v.pick = 0;
    t.english = v.alts[v.pick];
    t.vparts = v;
    t.status = "pending";
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
    SHEET_DIRTY = 1;
    save();
    varSheet(id);
    setTimeout(function () {
      if (!VAR_UNDO || VAR_UNDO.id !== id) return;
      VAR_UNDO = null;
      var mm = $(".cw-mask");
      if (mm && !mm.hidden) varSheet(id);
    }, 10000);
  }
  function varUndo(id) {
    if (!VAR_UNDO || VAR_UNDO.id !== id) return;
    var t = tplOf(id), b = VAR_UNDO.before;
    if (!t || !b) return;
    if (b.alts.length >= 2) {
      t.vparts = { alts: b.alts.slice(), pick: b.pick, raw: t.vraw || b.en };
      t.english = b.alts[b.pick] || b.en;
    } else {
      t.vparts = null;
      t.english = b.en;
    }
    t.status = b.status || "pending";
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
    VAR_UNDO = null;
    SHEET_DIRTY = 1;
    save();
    varSheet(id);
  }
  /* R4：按原句里的 / 重新切分（丢掉删过/加过的） */
  function varReset(id) {
    var t = tplOf(id);
    if (!t) return;
    var raw = t.vraw || (t.vparts && t.vparts.raw) || "";
    VAR_UNDO = null;
    t.vparts = null;
    t.noVar = 0;
    if (raw) t.english = raw;
    var v2 = tplVars(t);
    if (!v2) { toast("这条没有可恢复的默认候选"); renderTpl(); return; }
    t.status = "pending";
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
    SHEET_DIRTY = 1;
    save();
    varSheet(id);
    toast("已恢复默认候选");
  }
  function varAdd(id) {
    var t = tplOf(id), v = tplVars(t);
    if (!v) return;
    var x = String((($("#var-new") || {}).value) || "").trim();
    if (!x) { toast("先写一个候选"); return; }
    if (v.alts.indexOf(x) >= 0) { toast("这个候选已经有了"); return; }
    v.alts.push(x);
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
    save();
    tplPickVar(id, v.alts.length - 1, "user");
    toast("已加入候选并换上");
  }
  async function varDs(id) {
    var t = tplOf(id), v = tplVars(t);
    if (!v) return;
    var note = $("#var-ds-note");
    if (!aiSettings().key) { if (note) note.textContent = "先在右上角 ⚙ 填 API Key"; return; }
    if (!promptOf("var")) { if (note) note.textContent = "提示词没加载"; return; }
    if (note) note.textContent = "正在换词…";
    try {
      var payload = "# 原句\n" + t.english + "\n# 中文提示\n" + (t.cue_zh || "") +
        "\n# 已有候选\n" + v.alts.join("\n");
      var res = await dsCall(promptOf("var"), payload, "var");
      var o = parseJSON(res.text);
      var add = (o.alts || []).map(function (x) { return String(x).trim(); })
        .filter(function (x) { return x && v.alts.indexOf(x) < 0; }).slice(0, 3);
      if (!add.length) { if (note) note.textContent = "没拿到新候选，再试一次"; return; }
      v.alts = v.alts.concat(add);
      t.updatedAt = Date.now();
      t.rev = (t.rev || 1) + 1;
      save();
      varSheet(id);
      var n2 = $("#var-ds-note");
      if (n2) n2.textContent = "加了 " + add.length + " 个，点候选即换上";
    } catch (e) {
      if (note) note.textContent = "失败：" + String((e && e.message) || e).slice(0, 40);
    }
  }

  /* 组内上移 / 下移：交换相邻 seq，先把整组序号归一化再换，避免老数据撞号 */
  function tplMove(id, dir) {
    var t = tplOf(id);
    if (!t) return;
    var k = (t.category_path || []).join(" / ");
    var list = (load().templates || []).filter(function (x) {
      return (x.category_path || []).join(" / ") === k;
    }).sort(function (a, b) { return tplSeqOf(a) - tplSeqOf(b); });
    list.forEach(function (x, i) { x.seq = i * 10; });
    var i = list.indexOf(t), j = i + dir;
    if (j < 0 || j >= list.length) { toast("已经到头了"); return; }
    var tmp = list[i].seq;
    list[i].seq = list[j].seq;
    list[j].seq = tmp;
    list.forEach(function (x) { x.updatedAt = Date.now(); x.rev = (x.rev || 1) + 1; });
    save();
    renderTpl();
    toast(dir < 0 ? "已上移" : "已下移");
  }

  /* R5：被替换前的原句默认隐藏（列表能多看到一半句子）；要核对随时能点开 */
  function showOld() { return C.ui.hideOld === 0; }
  function oldPeek(id) {
    var t = tplOf(id);
    if (!t) return;
    var old = (t.englishBeforeFix || [])[(t.englishBeforeFix || []).length - 1];
    if (!old) { toast("这条没有旧句"); return; }
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">被替换前的原句</div>' +
      '<div class="cw-sheet-b"><div class="cw-tpl-old" style="display:block">' + esc(old.en) + "</div>" +
      (old.at ? '<div class="cw-hint">改于 ' + new Date(old.at).toLocaleString() + "</div>" : "") +
      '</div><div class="cw-sheet-f">' +
        '<button class="mini" data-c="tpl-rollback" data-id="' + esc(id) + '">用回原句</button>' +
        '<button class="mini primary" data-c="sheet-close">关闭</button></div></div>';
    sheet(html);
  }

  /* 底部选中条：只在勾了分类时出现 */
  function memoSelBar() {
    var sel = catsSel();
    if (!sel.length) return "";
    var st = selStat();
    var lim = C.ui.memoLimit == null ? 20 : +C.ui.memoLimit;
    return '<div class="cw-selbar">' +
      '<div class="cw-selbar-t">已选 <b>' + st.n + "</b> 个分类 · 已确认 <b>" + st.v + "</b> 句" +
        (st.pend ? ' · <span class="cw-hint">另有 ' + st.pend + " 条待校对不参与</span>" : "") + "</div>" +
      '<div class="cw-selbar-a">' +
        '<span class="cw-hint">上限</span>' +
        [[20, "20"], [50, "50"], [0, "全部"]].map(function (x) {
          return '<button class="cw-chip' + (lim === x[0] ? " on" : "") + '" data-c="memo-limit" data-v="' + x[0] + '">' + x[1] + "</button>";
        }).join("") +
        '<button class="mini" data-c="memo-sel-clear">清空</button>' +
        '<button class="mini primary" data-c="memo-sel-start"' + (st.v ? "" : " disabled") + ">开始默写</button>" +
      "</div></div>";
  }

  function renderTpl() {
    var c = ensureTemplates();
    var all = c.templates;
    var pend = all.filter(function (t) { return t.status === "pending"; }).length;
    var rej = all.filter(function (t) { return t.status === "rejected"; }).length;
    var ver = all.length - pend - rej;
    /* 分组列表单独成函数：搜索时只换这块，输入框原地不动（见 bindSearch） */
    function rows() {
      var list = tplFiltered();
      if (!all.length) {
        return '<div class="empty">模板库是空的。导入的 ' + TPL_BANK.length + " 条在构建时没带进来？</div>";
      }
      if (!list.length) {
        return '<div class="empty">' + (TFIL.q.trim() ? "没搜到「" + esc(TFIL.q) + "」，换个词或清空试试。" : "这个筛选下没有条目。") + "</div>";
      }
      /* 分组：顺序按目录树的深度优先（= 原文顺序），组内按 seq（不再按添加时间） */
      var g = {}, order = [];
      list.forEach(function (t) {
        var k = (t.category_path || []).join(" / ") || "（未分类）";
        if (!g[k]) { g[k] = []; order.push(k); }
        g[k].push(t);
      });
      var ord = tplPathOrder();
      order.sort(function (a, b) {
        var x = ord[a] == null ? 1e9 : ord[a], y = ord[b] == null ? 1e9 : ord[b];
        return x - y;
      });
      var out = "";
      /* R8：同名末级自动补上一级做前缀，避免两行「细节描述 | 动图图」分不清 */
      var lastN = {};
      order.forEach(function (k) {
        var nm0 = k === "（未分类）" ? k : k.split(" / ").slice(-1)[0];
        lastN[nm0] = (lastN[nm0] || 0) + 1;
      });
      order.forEach(function (k) {
        var items = g[k].sort(function (a, b) { return tplSeqOf(a) - tplSeqOf(b); });
        var lv = k === "（未分类）" ? 0 : k.split(" / ").length;
        var parts = k === "（未分类）" ? [k] : k.split(" / ");
        var nm = parts[parts.length - 1];
        var up = parts.length > 1 ? parts[parts.length - 2] : "";
        var label = (lastN[nm] > 1 && up) ? up + " › " + nm : nm;
        out += '<div class="cw-tpl-g" data-path="' + esc(k) + '" style="--lv:' + lv + '">' +
          '<div class="cw-tpl-h">' +
            '<button class="cw-tpl-crumb" data-c="tpl-crumb" title="' + esc(k.split(" / ").join(" › ")) + '">' + esc(label) + "</button>" +
            '<span class="cw-hint">' + items.length + " 条</span>" +
            '<button class="mini cw-tpl-plus" data-c="tpl-new" data-cat="' + esc(k) + '" title="在这一组里加一句">＋</button>' +
            '<button class="mini" data-c="memo-cat" data-cat="' + esc(k) + '">练这一组</button>' +
          "</div>" +
          '<div class="cw-tpl-full">' + esc(k.split(" / ").join(" › ")) + "</div>";
        items.forEach(function (t) {
          var tag = t.status === "rejected"
            ? '<span class="cw-sev bad">已剔除</span>'
            : t.status === "pending"
              ? '<span class="cw-sev bad">待校对</span>'
              : '<span class="cw-sev">已确认</span>';
          var old = (t.englishBeforeFix || [])[(t.englishBeforeFix || []).length - 1];
          var tv = tplVars(t);
          out += '<div class="cw-tpl-i' + (t.status === "pending" ? " pend" : t.status === "rejected" ? " rej" : "") + '">' +
            '<div class="cw-tpl-en">' + esc(tv ? tv.alts[tv.pick] : t.english) + "</div>" +
            (tv ? '<div class="cw-vars">' +
              tv.alts.map(function (x, xi) {
                return '<button class="cw-var-chip' + (tv.pick === xi ? " on" : "") + '" data-c="var-pick" data-id="' +
                  esc(t.id) + '" data-i="' + xi + '">' + esc(x) + "</button>";
              }).join("") +
              '<button class="mini cw-var-more" data-c="var-open" data-id="' + esc(t.id) + '">换 / DS / 自己加</button>' +
            "</div>" : "") +
            (old && showOld() ? '<div class="cw-tpl-old">原句：' + esc(old.en) + "</div>"
              : old ? '<button class="cw-old-peek" data-c="tpl-old-peek" data-id="' + esc(t.id) + '">原句</button>' : "") +
            '<div class="cw-tpl-zh">' + esc(t.cue_zh) + "</div>" +
            '<div class="cw-tpl-m">' +
              tag +
              (t.type === "phrase" ? '<span class="cw-sev">词组</span>' : "") +
              (t.has_correction ? '<span class="cw-sev rev">含订正痕迹</span>' : "") +
              (t.verify && t.verify.by === "ds" ? '<span class="cw-sev ai">DS 判过</span>' : "") +
              (t.right || t.wrong ? '<span class="cw-sev">对 ' + t.right + " / 错 " + t.wrong + "</span>" : "") +
            "</div>" +
            ((t.verify && t.verify.reason) ? '<div class="cw-tpl-why">' + esc(t.verify.reason) + "</div>" : "") +
            '<div class="cw-tpl-a">' +
              '<button class="mini cw-mv" data-c="tpl-up" data-id="' + esc(t.id) + '" title="同组内上移">↑</button>' +
              '<button class="mini cw-mv" data-c="tpl-dn" data-id="' + esc(t.id) + '" title="同组内下移">↓</button>' +
              (t.status === "verified"
                ? '<button class="mini" data-c="tpl-unok" data-id="' + esc(t.id) + '">取消确认</button>'
                : '<button class="mini primary" data-c="tpl-ok" data-id="' + esc(t.id) + '">确认</button>') +
              (old ? '<button class="mini" data-c="tpl-rollback" data-id="' + esc(t.id) + '">用回原句</button>' : "") +
              '<button class="mini" data-c="tpl-edit" data-id="' + esc(t.id) + '">编辑</button>' +
              '<button class="mini" data-c="tpl-del" data-id="' + esc(t.id) + '">删除</button>' +
              (t.status === "verified" ? '<button class="mini" data-c="memo-one" data-id="' + esc(t.id) + '">默写这句</button>' : "") +
            "</div>" +
          "</div>";
        });
        out += "</div>";
      });
      return out;
    }
    var html = '';
    html += '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">我的模板库<small>已确认 ' + ver + " · 待校对 " + pend +
        (rej ? " · 已剔除 " + rej : "") + " · 共 " + all.length + "</small></div>" +
      '<button class="mini" data-c="tpl-new">＋ 新增</button>' +
      '<button class="mini" data-c="memo-mine">练积累句</button>' +
      '<button class="mini" data-c="verify-open">校验</button>' +
      '<button class="mini" data-c="tpl-pack" title="把整个模板库整理成一份 md，发给 GPT 看">打包 md</button>' +
      '<button class="mini cw-tree-btn" data-c="tree-open">目录</button>' +
      '<button class="mini primary" data-c="memo-start">开始默写</button>' +
      "</div>";
    html += '<div class="cw-filters">' +
      '<div class="cw-years">' +
      [["all", "全部"], ["pending", "待校对"], ["verified", "已确认"], ["rejected", "已剔除"], ["small", "小作文"], ["big", "大作文"]].map(function (x) {
        return '<button class="cw-chip' + (TFIL.scope === x[0] ? " on" : "") + '" data-c="tpl-scope" data-v="' + x[0] + '">' + x[1] + "</button>";
      }).join("") +
      '<button class="cw-chip' + (showOld() ? " on" : "") + '" data-c="tpl-old" title="显示 / 隐藏被替换前的划线原句">原句</button>' +
      "</div>" +
      '<input id="tpl-q" class="cw-search" placeholder="搜英文 / 中文 / 分类" value="' + esc(TFIL.q) + '">' +
      "</div>";
    if (TFIL.cat) {
      html += '<div class="cw-filters"><span class="cw-hint">分类：' + esc(TFIL.cat) +
        '</span><button class="mini" data-c="tpl-cat" data-v="">清除</button></div>';
    }
    html += '<div class="cw-sn" id="tpl-n"></div>';
    html += '<div class="cw-tpl-wrap' + (C.ui.tplTreeOpen ? " tree-on" : "") + '">';
    html += tplTreeHtml();
    html += '<div class="cw-tpl-body" id="tpl-list">' + rows() + "</div>";
    html += "</div>";
    if (C.ui.tplTreeOpen) html += '<div class="cw-tree-mask" data-c="tree-close"></div>';
    html += memoSelBar();
    if (TPL_NOTES.length) {
      html += '<div class="cw-foot">另有 ' + TPL_NOTES.length +
        " 段原文未能自动配对（讲解、要点、例句混合），保留在 app/data/templates_bank.json 的 notes 里，未强行生成模板。可在「积累」里查看。</div>";
    }
    paint('<div class="cw-wrap">' + html + "</div>");
    bindSearch("#tpl-q", TFIL, "q", rows, "tpl-list", "tpl-n");
  }

  function tplEdit(id, pf) {
    var t = id ? tplOf(id) : null;
    var isNew = !t;
    TEDIT_PF = isNew ? (pf || null) : null;
    var src = pf || {};
    var val = t || {
      category_path: src.category_path && src.category_path.length ? src.category_path : ["小作文", "书信"],
      cue_zh: src.cue_zh || "", english: src.english || "", usage_notes: src.usage_notes || ""
    };
    var html = '<div class="cw-sheet">' +
      '<div class="cw-sheet-t">' + (isNew ? "新增模板" : "编辑模板") + "</div>" +
      '<div class="cw-sheet-b cw-form">' +
        (TEDIT_PF && TEDIT_PF.from
          ? '<div class="cw-hint">来源：' + esc(TEDIT_PF.from) + "。分类要从模板库现有层级里挑，别把一次性的个人内容塞进去。</div>"
          : "") +
        '<label>分类</label>' +
        '<div class="cw-pick">' +
          '<input id="tf-cat" value="' + esc((val.category_path || []).join(" / ")) + '" placeholder="点「选择」按层级挑，或直接写 A / B / C">' +
          '<button class="mini primary" data-c="cat-open">选择</button>' +
        "</div>" +
        '<div class="cw-pick-hint" id="tf-cat-hint"></div>' +
        '<label>中文提示（默写时只显示这一行）</label>' +
        '<textarea id="tf-cue" rows="2">' + esc(val.cue_zh || "") + "</textarea>" +
        '<label>英文标准答案</label>' +
        '<textarea id="tf-en" rows="3">' + esc(val.english || "") + "</textarea>" +
        '<label>使用场景（可选）</label>' +
        '<input id="tf-note" value="' + esc(val.usage_notes || "") + '">' +
      "</div>" +
      '<div class="cw-sheet-f">' +
        '<button class="mini" data-c="sheet-close">取消</button>' +
        '<button class="mini primary" data-c="tpl-save" data-id="' + esc(id || "") + '">保存</button>' +
      "</div>" +
    "</div>";
    sheet(html);
    catHint();
    var ci = $("#tf-cat");
    if (ci) ci.addEventListener("input", catHint);
  }
  function tplSave(id) {
    var cat = ($("#tf-cat").value || "").split("/").map(function (x) { return x.trim(); }).filter(Boolean);
    var cue = $("#tf-cue").value.trim();
    var en = $("#tf-en").value.trim();
    if (!en) { toast("英文答案不能为空"); return; }
    if (!cue) { toast("中文提示不能为空（默写只显示它）"); return; }
    if (!cat.length) { toast("分类不能为空：默写要靠分类出题"); return; }
    /* 从批改报告收进模板库时，必须先确认/调整分类——防止一键把一次性内容当模板 */
    if (!id && TEDIT_PF && TEDIT_PF.needCat &&
        cat.join(" / ") === (TEDIT_PF.category_path || []).join(" / ")) {
      toast("请先确认或修改分类，再保存");
      return;
    }
    var c = load();
    /* 收录前先确保导入的模板已经灌进来，否则第一次收录会把导入项挡在门外 */
    ensureTemplates();
    if (id) {
      var t = tplOf(id);
      if (t) {
        t.category_path = cat; t.cue_zh = cue; t.english = en;
        t.usage_notes = $("#tf-note").value.trim();
        t.updatedAt = Date.now(); t.rev = (t.rev || 1) + 1;
      }
    } else {
      c.templates.push({
        id: uid("t_"), category_path: cat, type: "sentence", cue_zh: cue, english: en,
        translation_zh: cue, usage_notes: $("#tf-note").value.trim(), tags: [],
        priority: "core", has_correction: false, status: "verified",
        source: (TEDIT_PF && TEDIT_PF.from) || "手动新增", provenance: "user",
        right: 0, wrong: 0, streak: 0, lastReview: 0, nextReview: 0,
        seq: 1e9 + Date.now(),                    // 新句排在该组末尾（不是全库末尾）
        createdAt: Date.now(), updatedAt: Date.now(), rev: 1
      });
    }
    TEDIT_PF = null;
    /* 新分类第一次出现时把它和祖先都展开，否则树上看不到刚建的那一组 */
    C.ui.tplOpen = C.ui.tplOpen || {};
    for (var oi = 1; oi <= cat.length; oi++) C.ui.tplOpen[cat.slice(0, oi).join(" / ")] = 1;
    save();
    closeSheet();
    if (VIEW === "attempt") renderAttempt(); else renderTpl();
    toast("已保存");
  }

  /* 从正文里选一句收进模板库（T17）：有选区才给入口，避免整段塞进去 */
  function selectedText() {
    try {
      var s = window.getSelection();
      var txt = s ? String(s.toString() || "") : "";
      return txt.replace(/\s+/g, " ").trim();
    } catch (e) { return ""; }
  }
  /* 点按钮会清掉选区，所以边选边记住最后一次非空选区 */
  var LAST_SEL = "";
  if (document.addEventListener) {
    document.addEventListener("selectionchange", function () {
      var t = selectedText();
      if (t) LAST_SEL = t;
    });
  }
  function selToTpl() {
    var txt = selectedText() || LAST_SEL;
    LAST_SEL = "";
    if (!txt) { toast("先在作文里选中一句要收的英文"); return; }
    if (!/[A-Za-z]{3}/.test(txt)) { toast("选中的内容里没有英文句子"); return; }
    tplEdit(null, { english: txt, cue_zh: "", category_path: [], needCat: true, from: "从作文里选中的句子" });
  }

  /* ---------------- 默写与自动校对（规格书 §11.2） ----------------
   * 归一化 → 词级对齐（LCS）→ 逐处判定 7 类：
   *   correct / correct+标点提示 / morphology_error / spelling_error /
   *   correct_variant / unknown_diff（中性）/ missing·extra
   * 判定只用规则与计数，不调 AI——默写是高频动作，调 AI 又慢又不稳。
   */
  var MEMO = null;   // {mode, from, queue:[], i, cur, checked, full, fullRes}

  function normTxt(s) {
    return String(s || "")
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[^0-9A-Za-z\s'\-]/g, " ")
      .replace(/\s+/g, " ").trim().toLowerCase();
  }
  function toks(s) {
    var n = normTxt(s);
    return n ? n.split(" ") : [];
  }
  var SUFFIXES = ["s", "es", "ed", "d", "ing", "ly", "er", "est", "ion", "ment", "al", "able", "ful", "less", "ous", "ive", "ity", "ness"];

  /* 词形相关：加/去后缀、去 e 加 ing、只差尾字母 */
  function morphRelated(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    for (var i = 0; i < SUFFIXES.length; i++) {
      var suf = SUFFIXES[i];
      if (a + suf === b || b + suf === a) return true;
      if (a.length > suf.length && a.slice(-suf.length) === suf && a.slice(0, a.length - suf.length) === b) return true;
      if (b.length > suf.length && b.slice(-suf.length) === suf && b.slice(0, b.length - suf.length) === a) return true;
    }
    if (a.slice(-1) === "e" && b === a.slice(0, -1) + "ing") return true;
    if (b.slice(-1) === "e" && a === b.slice(0, -1) + "ing") return true;
    if (a.length === b.length && a.length > 2 && a.slice(0, -1) === b.slice(0, -1)) return true;
    return false;
  }
  /* 编辑距离（词级拼写判定用） */
  function editDist(a, b) {
    var m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[n];
  }
  /* 单处替换判类：顺序按 §11.2 的表，先词形后拼写 */
  function classifyPair(a, b) {
    if (a === b) return { kind: "correct" };
    if (morphRelated(a, b)) return { kind: "morphology_error" };
    var d = editDist(a, b);
    if (d <= 1) return { kind: "spelling_error" };
    if (d <= 2 && Math.max(a.length, b.length) >= 5) return { kind: "spelling_error" };
    if ((a.indexOf(b) === 0 || b.indexOf(a) === 0) && Math.abs(a.length - b.length) <= 3) return { kind: "morphology_error" };
    return { kind: "unknown_diff" };
  }
  /* 词级对齐：LCS 得到 equal/delete/insert，再把相邻的 delete+insert 合成 replace */
  function alignTokens(A, B) {
    var n = A.length, m = B.length, i, j;
    var dp = [];
    for (i = 0; i <= n; i++) { dp.push(new Array(m + 1)); for (j = 0; j <= m; j++) dp[i][j] = 0; }
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var raw = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { raw.push({ op: "equal", a: A[i], b: B[j] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { raw.push({ op: "del", a: A[i] }); i++; }
      else { raw.push({ op: "ins", b: B[j] }); j++; }
    }
    while (i < n) raw.push({ op: "del", a: A[i++] });
    while (j < m) raw.push({ op: "ins", b: B[j++] });

    var out = [], k = 0;
    while (k < raw.length) {
      if (raw[k].op === "equal") { out.push(raw[k]); k++; continue; }
      var da = [], db = [];
      while (k < raw.length && raw[k].op !== "equal") {
        if (raw[k].op === "del") da.push(raw[k].a); else db.push(raw[k].b);
        k++;
      }
      if (da.length && db.length) out.push({ op: "replace", a: da, b: db });
      else if (da.length) out.push({ op: "del", a: da });
      else out.push({ op: "ins", b: db });
    }
    return out;
  }
  /* 高频错因（§11.3 第 2 级来源）：只写能一句话说清的，猜不出就不编 */
  var EXP_RULES = [
    { b: "hearing", a: "hear", x: "look forward to 里的 to 是介词，后面接动名词 hearing。" },
    { b: "doing", a: "do", x: "介词 to / 固定搭配（be used to、look forward to、be busy）后接动名词。" },
    { b: "does", a: "do", x: "主语是第三人称单数，谓语用 does；not only 提前时也要和主语一致。" },
    { b: "is", a: "are", x: "主语是单数，谓语用 is。" },
    { b: "are", a: "is", x: "主语是复数，谓语用 are。" },
    { b: "has", a: "have", x: "主语是第三人称单数，谓语用 has。" },
    { b: "have", a: "has", x: "主语是复数或第一/二人称，谓语用 have。" },
    { b: "students", a: "student", x: "many / a number of 后接可数名词复数。" },
    { b: "student", a: "students", x: "every / each 后接可数名词单数。" },
    { b: "consists", a: "consist", x: "consist of 的主语不是第三人称单数时用原形。" },
    { b: "consist", a: "consists", x: "主语是第三人称单数时 consist 要加 s。" },
    { b: "provides", a: "provide", x: "provide sb with sth：主语单数才加 s。" },
    { b: "depends", a: "depend", x: "depend on：主语单数才加 s。" },
    { b: "means", a: "mean", x: "主语单数才加 s；means 也可作名词（手段）。" },
    { b: "their", a: "there", x: "their 是“他们的”，there 表示“那里/存在”。" },
    { b: "its", a: "it's", x: "its 是“它的”；it's = it is。" },
    { b: "than", a: "then", x: "比较用 than；表先后用 then。" },
    { b: "advice", a: "advise", x: "advice 是名词，advise 是动词。" },
    { b: "economic", a: "economical", x: "economic 指“经济的”，economical 指“节省的”。" },
    { b: "considerable", a: "considerate", x: "considerable 指“相当大的”，considerate 指“体贴的”。" },
    /* —— 以下为 V1.11 扩充：三单 / 时态 / 复数 / 搭配 / 易混词 —— */
    { b: "discusses", a: "discuss", x: "主语是第三人称单数，谓语要加 -es。" },
    { b: "plays", a: "play", x: "主语单数，谓语用 plays。" },
    { b: "takes", a: "take", x: "主语单数，谓语用 takes。" },
    { b: "makes", a: "make", x: "主语单数，谓语用 makes。" },
    { b: "shows", a: "show", x: "主语单数，谓语用 shows。" },
    { b: "remains", a: "remain", x: "主语单数，谓语用 remains。" },
    { b: "exists", a: "exist", x: "主语单数，谓语用 exists。" },
    { b: "accounts", a: "account", x: "account for：主语单数才加 -s。" },
    { b: "contributes", a: "contribute", x: "contribute to：主语单数才加 -s。" },
    { b: "leads", a: "lead", x: "lead to：主语单数才加 -s。" },
    { b: "causes", a: "cause", x: "主语单数，谓语用 causes。" },
    { b: "allows", a: "allow", x: "allow sb to do：主语单数才加 -s。" },
    { b: "enables", a: "enable", x: "enable sb to do：主语单数才加 -s。" },
    { b: "requires", a: "require", x: "主语单数，谓语用 requires。" },
    { b: "offers", a: "offer", x: "主语单数，谓语用 offers。" },
    { b: "increased", a: "increase", x: "图表描述过去的数据，用过去式 increased。" },
    { b: "improved", a: "improve", x: "描述已发生的变化，用过去式 improved。" },
    { b: "became", a: "become", x: "叙述过去的变化，用 became。" },
    { b: "led", a: "lead", x: "叙述过去的因果，用过去式 led。" },
    { b: "rose", a: "rise", x: "rise 的过去式是 rose（不是 rised）。" },
    { b: "grew", a: "grow", x: "grow 的过去式是 grew。" },
    { b: "declined", a: "decline", x: "描述已发生的下降，用过去式 declined。" },
    { b: "phenomena", a: "phenomenon", x: "phenomenon 是单数，复数是 phenomena。" },
    { b: "criteria", a: "criterion", x: "criterion 是单数，复数是 criteria。" },
    { b: "analyses", a: "analysis", x: "analysis 是单数，复数是 analyses。" },
    { b: "effects", a: "effect", x: "多个影响用复数 effects。" },
    { b: "benefits", a: "benefit", x: "多个好处用复数 benefits。" },
    { b: "problems", a: "problem", x: "多个问题用复数 problems。" },
    { b: "measures", a: "measure", x: "take measures 是固定搭配，用复数。" },
    { b: "factors", a: "factor", x: "多个因素用复数 factors。" },
    { b: "advantages", a: "advantage", x: "多个优点用复数 advantages。" },
    { b: "individuals", a: "individual", x: "泛指很多人时用复数 individuals。" },
    { b: "companies", a: "company", x: "复数要变 y 为 ies：companies。" },
    { b: "businesses", a: "business", x: "多个企业用复数 businesses。" },
    { b: "jobs", a: "job", x: "多个岗位用复数 jobs。" },
    { b: "people", a: "person", x: "泛指人们用 people（already 复数）。" },
    { b: "going", a: "go", x: "介词后面接动名词：look forward to going。" },
    { b: "taking", a: "take", x: "介词后面接动名词：be used to taking。" },
    { b: "improving", a: "improve", x: "介词后面接动名词：focus on improving。" },
    { b: "learning", a: "learn", x: "介词后面接动名词：interested in learning。" },
    { b: "on", a: "of", x: "depend on / focus on / rely on 都接 on，不是 of。" },
    { b: "to", a: "for", x: "contribute to / lead to / devote to 接 to，不是 for。" },
    { b: "with", a: "for", x: "according to 是固定搭配，不是 according with。" },
    { b: "affect", a: "effect", x: "affect 是动词（影响），effect 是名词（影响/效果）。" },
    { b: "effect", a: "affect", x: "这里要名词 effect；affect 是动词。" },
    { b: "accept", a: "except", x: "accept 是“接受”，except 是“除…之外”。" },
    { b: "adapt", a: "adopt", x: "adapt 是“适应/改编”，adopt 是“采纳/收养”。" },
    { b: "principle", a: "principal", x: "principle 是“原则”，principal 是“主要的/校长”。" },
    { b: "personal", a: "personnel", x: "personal 是“个人的”，personnel 是“人员”。" },
    { b: "quiet", a: "quite", x: "quiet 是“安静的”，quite 是“相当”。" },
    { b: "lose", a: "loose", x: "lose 是动词“失去”，loose 是形容词“松的”。" },
    { b: "passed", a: "past", x: "passed 是动词过去式；past 是介词/名词“过去”。" },
    { b: "raise", a: "rise", x: "raise 及物（raise awareness），rise 不及物。" },
    { b: "sensible", a: "sensitive", x: "sensible 是“明智的”，sensitive 是“敏感的”。" },
    { b: "respectful", a: "respectable", x: "respectful 是“恭敬的”，respectable 是“体面的”。" },
    { b: "historical", a: "historic", x: "historical 指“历史的”，historic 指“有历史意义的”。" },
    { b: "industrial", a: "industrious", x: "industrial 是“工业的”，industrious 是“勤奋的”。" },
    { b: "comprehensive", a: "comprehensible", x: "comprehensive 是“全面的”，comprehensible 是“可理解的”。" },
    { b: "ensure", a: "assure", x: "ensure 后接事实/that 从句；assure 要接人。" },
    { b: "provide", a: "offer", x: "provide sb with sth / provide sth for sb：这里用 provide。" },
    { b: "lend", a: "borrow", x: "lend 是“借出”，borrow 是“借入”。" },
    { b: "tell", a: "say", x: "say 后不直接接人；告诉某人用 tell sb。" },
    { b: "listen", a: "hear", x: "listen 表示主动去听（listen to），hear 是听见。" },
    { b: "watching", a: "seeing", x: "看电影/看电视用 watch，不用 see。" },
    { b: "do", a: "make", x: "do harm / do research 用 do；make 是“制造”。" },
    { b: "make", a: "do", x: "make a decision / make progress 用 make。" },
    { b: "solve", a: "settle", x: "solve a problem 是“解决问题”；settle 多指“定居/解决争端”。" },
    { b: "reduce", a: "lower", x: "reduce 强调“减少数量”，lower 强调“降低水平”。" },
    { b: "improve", a: "increase", x: "improve 是“改善质量”，increase 是“增加数量”。" },
    { b: "arouse", a: "raise", x: "arouse awareness / arouse interest 更地道。" },
    { b: "pay", a: "spend", x: "pay attention to 用 pay，不用 spend。" }
  ];
  /* 解释优先级：自己的错题 > 规则表 > 只报差异不编理由 */
  /* 通用兜底：规则表没命中也别只说"不一样"——按错法给一句能看懂的原因 */
  function genericReason(stdWord, userWord, kind) {
    if (!stdWord || !userWord) return "";
    if (kind === "spelling_error") return "拼写差了一点：正确是 " + stdWord + "。";
    if (kind === "morphology_error") {
      if (stdWord === userWord + "s" || stdWord === userWord + "es") return "这里要用 " + stdWord + "（第三人称单数/复数加 -s）。";
      if (stdWord === userWord + "ed" || stdWord === userWord + "d") return "这里要用 " + stdWord + "（过去式/过去分词）。";
      if (stdWord === userWord + "ing") return "这里要用 " + stdWord + "（动名词/进行式）。";
      if (userWord === stdWord + "s" || userWord === stdWord + "es") return "这里不用加 -s，用 " + stdWord + "。";
      if (userWord === stdWord + "ed" || userWord === stdWord + "d") return "这里不用过去式，用 " + stdWord + "。";
      if (userWord === stdWord + "ing") return "这里不用 -ing 形式，用 " + stdWord + "。";
      if (/ly$/.test(userWord) && stdWord === userWord.slice(0, -2)) return "词性不对：这里用 " + stdWord + "，不是副词。";
      return "词形不对：这里要用 " + stdWord + "。";
    }
    return "";
  }
  /* 返回 { text, src }：src 用于界面上标 [规则] / [错题本] / [AI] */
  function explainFor(refText, stdWord, userWord, kind) {
    var list = load().errors || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].explanation_zh && normTxt(list[i].corrected) === normTxt(stdWord)) {
        return { text: list[i].explanation_zh, src: "错题本" };
      }
    }
    for (var k = 0; k < EXP_RULES.length; k++) {
      var r = EXP_RULES[k];
      if (r.b === stdWord && r.a === userWord) return { text: r.x, src: "规则" };
    }
    var g = genericReason(stdWord, userWord, kind);
    return g ? { text: g, src: "规则" } : { text: "", src: "" };
  }

  function checkAnswer(stdText, userText, refFull) {
    var A = toks(stdText), B = toks(userText);
    var ops = alignTokens(A, B);
    var parts = [], stats = { correct: 0, morphology: 0, spelling: 0, missing: 0, extra: 0, pending: 0 };
    function push(std, user, kind) {
      var p = { std: std, user: user, kind: kind, note: "" };
      if (kind === "morphology_error" || kind === "spelling_error") {
        var e = explainFor(refFull || stdText, std, user, kind);
        p.note = e.text; p.src = e.src;
      }
      parts.push(p);
    }
    ops.forEach(function (o) {
      if (o.op === "equal") { push(o.a, o.b, "correct"); return; }
      if (o.op === "replace") {
        var c = Math.min(o.a.length, o.b.length);
        for (var i = 0; i < c; i++) push(o.a[i], o.b[i], classifyPair(o.a[i], o.b[i]).kind);
        for (var x = c; x < o.a.length; x++) push(o.a[x], "", "missing");
        for (var y = c; y < o.b.length; y++) push("", o.b[y], "extra");
        return;
      }
      if (o.op === "del") { (Array.isArray(o.a) ? o.a : [o.a]).forEach(function (w) { push(w, "", "missing"); }); return; }
      (Array.isArray(o.b) ? o.b : [o.b]).forEach(function (w) { push("", w, "extra"); });
    });
    parts.forEach(function (p) {
      if (p.kind === "morphology_error") stats.morphology++;
      else if (p.kind === "spelling_error") stats.spelling++;
      else if (p.kind === "missing") stats.missing++;
      else if (p.kind === "extra") stats.extra++;
      else if (p.kind === "unknown_diff") stats.pending++;
      else stats.correct++;
    });
    var wrong = stats.morphology + stats.spelling + stats.missing + stats.extra;
    /* 只差大小写/标点：token 全等但原串不同 */
    var punctOnly = wrong === 0 && stats.pending === 0 &&
      String(stdText).trim() !== String(userText).trim();
    /* 有待复核项时不判"正确"——宁可让用户看一眼前后文，也不放过整句改写 */
    var soft = wrong === 0 && stats.pending > 0;
    return {
      parts: parts, stats: stats, bad: wrong, pending: stats.pending,
      ok: wrong === 0 && stats.pending === 0 && A.length > 0, soft: soft, punctOnly: punctOnly,
      stdN: A.length, userN: B.length
    };
  }
  /* 兼容旧调用（报告里的直接看答案等） */
  function cmpTokens(std, user) {
    var r = checkAnswer(std, user);
    return {
      parts: r.parts.map(function (p) {
        return { std: p.std, user: p.user, same: p.kind === "correct" || p.kind === "unknown_diff", kind: p.kind, note: p.note };
      }),
      bad: r.bad, ok: r.ok, stdN: r.stdN, userN: r.userN
    };
  }

  /* 出题队列：按模式取不同题源（规格书 §11.1）
     A 模板（全部已确认）· B 错题 · C 单词短语 · D 我积累的句子（非导入）· E 全文 */
  var MODE_LABEL = {
    all: "模板默写 A", tpl: "模板默写 A", auto: "模板默写 A",
    err: "错题默写 B", vocab: "单词短语 C", mine: "积累句子 D", full: "全文默写 E"
  };

  /* 复习优先：错得多、拖得久、没掌握的排前面（§11.4 的简化版） */
  function priorityOf(x) {
    var now = Date.now();
    var overdue = x.nextReview ? Math.max(0, Math.min(30, (now - x.nextReview) / 86400000)) : 0;
    return (x.wrong || 0) * 2 - (x.right || 0) * 0.5 + overdue * 0.3 + (x.mastered ? -3 : 0);
  }

  function memoPool(mode, oneId, cat) {
    var c = load();
    if (mode === "err") {
      return (c.errors || []).filter(function (e) {
        return e.corrected && e.corrected !== "（删除）" && keyOf(e.corrected);
      }).map(function (e) {
        return {
          id: e.id, ref: e, src: "err",
          cue_zh: "（" + (TY_LABEL[e.error_type] || "错误") + "）把 " + e.original + " 改对",
          english: e.corrected, category_path: ["错题本"]
        };
      });
    }
    if (mode === "vocab") {
      return (c.vocab || []).filter(function (v) { return v.english && v.chinese; }).map(function (v) {
        return {
          id: v.id, ref: v, src: "vocab",
          cue_zh: v.chinese, english: v.english, category_path: ["词汇短语"]
        };
      });
    }
    var pool = (c.templates || []).filter(function (t) { return t.status === "verified"; });
    if (oneId) pool = pool.filter(function (t) { return t.id === oneId; });
    if (cat) {
      var cats = Array.isArray(cat) ? cat.filter(Boolean) : [String(cat)];
      if (cats.length) {
        pool = pool.filter(function (t) {
          var p = (t.category_path || []).join(" / ");
          for (var i = 0; i < cats.length; i++) {
            var c0 = cats[i];
            if (p === c0 || p.indexOf(c0 + " / ") === 0) return true;
          }
          return false;
        });
      }
    }
    if (mode === "mine") {
      /* 自己积累的：手动新增、从报告收录、从正文选中——不含 md 导入的那批 */
      pool = pool.filter(function (t) {
        if (t.provenance === "user") return true;
        var src = String(t.source || "");
        return src.indexOf("英语作文.md") < 0 && src.indexOf("导入") < 0;
      });
    }
    if (mode === "small") pool = pool.filter(function (t) { return (t.category_path || [])[0] === "小作文"; });
    if (mode === "big") pool = pool.filter(function (t) { return (t.category_path || [])[0] === "大作文"; });
    return pool.map(function (t) {
      return {
        id: t.id, ref: t, src: "tpl",
        cue_zh: t.cue_zh, english: t.english, category_path: t.category_path || ["模板"]
      };
    });
  }

  function startMemo(mode, oneId, cat, limit) {
    mode = mode || "all";
    var cats = Array.isArray(cat) ? cat.filter(Boolean) : null;
    var cards = memoPool(mode, oneId, cat);
    if (!cards.length) {
      toast(mode === "err" ? "错题本还是空的，先去批改报告里收几条。"
        : mode === "vocab" ? "词汇本还是空的，先去批改报告里收几条。"
        : mode === "mine" ? "还没有自己积累的句子。从批改报告收一句，或在正文里选中一句。"
        : "没有已确认的模板。先去模板库把待校对的条目确认一下。");
      return;
    }
    cards.sort(function (a, b) { return priorityOf(b.ref) - priorityOf(a.ref); });
    var lim = limit == null ? (C.ui.memoLimit == null ? 20 : +C.ui.memoLimit) : +limit;
    MEMO = {
      mode: mode,
      cat: cats && cats.length > 1 ? "已选 " + cats.length + " 个分类" : (cat || ""),
      cats: cats || (cat ? [cat] : []),
      from: mode === "err" ? "err" : mode === "vocab" ? "vocab" : "tpl",
      queue: lim > 0 ? cards.slice(0, lim) : cards, poolN: cards.length, i: 0, cur: null, checked: null,
      phase: "write",            // write → checked →(drill)→ passed
      pass: 0, passNeed: 2,      // 连续 2 次全对才算过（Q3）
      peekN: 0, peeks: [], peekOn: false,
      drill: null, draft: ""
    };
    nextMemo();
    pushNav();
    VIEW = "memo";
    render();
  }
  function nextMemo() {
    if (!MEMO) return;
    if (MEMO.i >= MEMO.queue.length) { MEMO.cur = null; return; }
    MEMO.cur = MEMO.queue[MEMO.i];
    MEMO.checked = null;
    MEMO.draft = "";
  }
  function renderMemo() {
    var html = '';
    if (!MEMO) { VIEW = "tpl"; return render(); }
    if (MEMO.wd) return renderMemoWord();
    if (MEMO.mode === "full") return MEMO.gran === "whole" ? renderMemoFull() : renderMemoSeg();
    if (MEMO.phase === "drill") return renderMemoDrill();
    var total = MEMO.queue.length;
    var done = MEMO.i;
    var need = MEMO.passNeed || 2;
    var pass = MEMO.pass || 0;
    html += '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">默写训练<small>' + (MODE_LABEL[MEMO.mode] || "中文提示 → 写出英文") +
        (MEMO.cat ? " · " + esc(MEMO.cat) : "") + "</small></div>" +
      '<div class="cw-prog">' + Math.min(done + 1, total) + " / " + total + "</div>" +
      '<button class="mini" data-c="memo-end">结束</button>' +
      "</div>";
    html += '<div class="cw-memo-wrap">';
    if (!MEMO.cur) {
      html += '<div class="cw-memo-done"><b>这一组练完了</b>' +
        '<div class="cw-hint">共 ' + total + " 句。错得多的句子会排到下次最前面。</div>" +
        '<div class="cw-acts" style="justify-content:center;margin-top:14px">' +
        '<button class="mini primary" data-c="memo-again">再来一组</button>' +
        '<button class="mini" data-c="back">回' +
        (MEMO.from === "err" ? "错题本" : MEMO.from === "vocab" ? "词汇本" : "模板库") + "</button></div></div>";
      paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
      return;
    }
    var t = MEMO.cur;
    var cp = (t.category_path || []);
    var cFull = cp.join(" / ");
    html += '<div class="cw-memo">';
    html += '<div class="cw-memo-cat" title="' + esc(cFull) + '">' + esc(cp.length ? cp[cp.length - 1] : "") +
      (pass ? '<span class="cw-memo-pass">本句 ' + pass + "/" + need + "</span>" : "") +
      ((MEMO.peekN || 0) ? '<span class="cw-memo-peeked">偷看 ' + MEMO.peekN + " 次</span>" : "") +
      '<button class="mini cw-memo-clear" data-c="memo-clear" title="清空输入框，历史错点不动">清空</button>' + "</div>";
    html += '<div class="cw-memo-cue">' + esc(t.cue_zh) + "</div>";
    html += '<textarea id="memo-in" class="cw-text cw-memo-in" placeholder="写出对应的英文（不要求标点完全一致）">' +
      esc(MEMO.checked ? MEMO.checked.user : (MEMO.draft || "")) + "</textarea>";

    /* 偷看：答案单独一块显示，不覆盖输入框，松手（再点）就收 */
    if (MEMO.peekOn) {
      html += '<div class="cw-peek"><i>答案（看过的位置等下会进专练，只补这几处）</i>' +
        esc(MEMO.cur.english) + "</div>";
    }

    if (MEMO.checked) {
      html += memoCheckedHtml(t, MEMO.checked, pass, need);
    } else {
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="memo-check">提交校对</button>' +
        '<button class="mini" data-c="memo-peek">' + (MEMO.peekOn ? "收起答案" : "偷看答案") + "</button>" +
        '<button class="mini" data-c="memo-show">直接看答案</button></div>' +
        '<div class="cw-hint cw-memo-tip">快捷键：<code>' + esc(kLab("memo.submit")) + "</code> 校对 · <code>" +
          esc(kLab("memo.retry")) + "</code> 再默 · <code>" + esc(kLab("memo.clear")) + "</code> 清空 · <code>" +
          esc(kLab("memo.peek")) + "</code> 偷看 · <code>" + esc(kLab("memo.next")) + "</code> 下一句</div>";
    }
    html += "</div></div>";
    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
    var ta = $("#memo-in");
    if (ta) {
      /* 判分后不再抢焦点：Enter 才能直接落到「下一句」，也不至于让你接着往答案后面打字 */
      if (!MEMO.checked) ta.focus();
      /* 偷看会重绘，草稿必须留在 MEMO 里，否则重绘就把你写的清空了 */
      ta.addEventListener("input", function () { if (MEMO) MEMO.draft = ta.value; });
    }
  }

  /* ---------------- R11：校对屏只留三块 ----------------
   * ① 一句话结论 ② 我的原句（波浪线）+ 标准句（紧贴下方）③ 词条（正确词 / 原因 / 例句）
   * 要点：原句必须按「用户原文的字符偏移」插标记，绝不能拿 parts 拼回去——
   * 一拼就把拼写错误"纠正"成正确的，划线也就没有对象了。
   */
  var DLAB = { morphology_error: "词形", spelling_error: "拼写", missing: "漏写", extra: "多写", unknown_diff: "待确认" };

  function errList(r) {
    return (r && r.parts || []).filter(function (p) {
      return p.kind !== "correct" && (p.std || p.user);
    });
  }
  /* 例句：真题库（只覆盖一部分词）→ 没有就不显示，不留空占位 */
  function lexOf(word) {
    var S = root.KY && root.KY.sent;
    if (!S || !word) return [];
    try { return S.pick({ w: word }, 3) || []; } catch (e) { return []; }
  }
  function aiNoteFor(p) {
    var list = MEMO.aiNotes || [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (String(x.std || "") === String(p.std || "") && String(x.user || "") === String(p.user || "")) {
        return x.note || "";
      }
    }
    return "";
  }
  function reasonOf(p) {
    if (p.note) return { t: p.note, src: p.src || "规则" };
    var a = aiNoteFor(p);
    if (a) return { t: a, src: "AI" };
    if (p.kind === "unknown_diff") return { t: "规则判不了这一处，需要你自己确认是不是换了说法", src: "" };
    return { t: "", src: "" };
  }
  function markMine(user, parts, errs) {
    var s = String(user == null ? "" : user);
    var re = /[0-9A-Za-z][0-9A-Za-z'\-]*/g, m, tk = [];
    while ((m = re.exec(s))) tk.push({ a: m.index, b: re.lastIndex });
    var out = "", cur = 0, k = 0;
    (parts || []).forEach(function (p) {
      var ei = errs.indexOf(p);
      if (p.user) {
        var pos = tk[k]; k++;
        if (!pos) return;
        out += esc(s.slice(cur, pos.a));
        var cls = p.kind === "correct" ? ""
          : p.kind === "extra" ? "memo-del"
          : p.kind === "unknown_diff" ? "memo-pend" : "memo-bad";
        if (cls) out += '<mark class="' + cls + '" data-c="memo-hl" data-hl="' + ei + '">' +
          esc(s.slice(pos.a, pos.b)) + "</mark>";
        else out += esc(s.slice(pos.a, pos.b));
        cur = pos.b;
      } else if (p.kind === "missing") {
        var at = k < tk.length ? tk[k].a : s.length;
        out += esc(s.slice(cur, at)) +
          '<span class="memo-miss" data-c="memo-hl" data-hl="' + ei + '" title="这里漏了 ' + esc(p.std || "") + '">⌄</span>';
        cur = at;
      }
    });
    return out + esc(s.slice(cur));
  }

  function memoCheckedHtml(t, r, pass, need) {
    var st = r.stats || {}, h = "", errs = errList(r), i;
    /* 「直接看答案」：没有你的原文，也不该伪造一堆"漏写"词条 */
    if (!String(r.user || "").trim() && !r.bad) {
      return '<div class="cw-cmp"><div class="cw-memo-line cw-std" title="标准答案">' + esc(t.english) +
        '</div></div><div class="cw-memo-a">' +
        '<button class="mini primary" data-c="memo-retry">我来默写</button>' +
        '<button class="mini" data-c="memo-skip">跳过这句</button></div>';
    }
    var detail = [];
    if (st.morphology) detail.push("词形 " + st.morphology);
    if (st.spelling) detail.push("拼写 " + st.spelling);
    if (st.missing) detail.push("少写 " + st.missing);
    if (st.extra) detail.push("多写 " + st.extra);
    if (st.pending) detail.push("待确认 " + st.pending);

    /* ① 结论：一行说完 */
    if (MEMO.phase === "passed") {
      h += '<div class="cw-memo-res ok"><b>✓ 连续 ' + need + " 次全对，这句过了</b></div>";
    } else if (r.ok) {
      h += '<div class="cw-memo-res ok">✓ 对（' + pass + "/" + need +
        (r.punctOnly ? '）<span class="cw-hint">标点/大小写不同，不计错</span>' : "）") + "</div>";
    } else if (!r.bad && st.pending) {
      h += '<div class="cw-memo-res soft">△ ' + st.pending + ' 处待确认<span class="cw-hint">规则判不了，不是判你错</span></div>';
    } else {
      h += '<div class="cw-memo-res bad">✗ ' + (r.bad || 0) + " 处要改" +
        (detail.length ? '<span class="cw-hint">' + detail.join(" · ") + "</span>" : "") + "</div>";
    }

    /* ② 我的原句（划线）+ 标准句（紧贴下方） */
    var mine = String(r.user || "");
    if (mine || r.bad) {
      h += '<div class="cw-cmp">';
      if (mine) h += '<div class="cw-memo-line cw-mine" title="你默写的原文（拼写、大小写一个字都没改）">' +
        markMine(mine, r.parts, errs) + "</div>";
      h += '<div class="cw-memo-line cw-std" title="标准答案">' + esc(t.english) +
        (mine ? '<span class="cw-line-tag">标准</span>' : "") + "</div>";
      h += "</div>";
    }

    /* ③ 词条：正确词 / 原因 / 例句 */
    if (errs.length) {
      var noReason = true;
      h += '<div class="cw-lexi">';
      errs.forEach(function (p, idx) {
        var rs = reasonOf(p), ex = lexOf(p.std);
        var all = !!(MEMO.exMore && MEMO.exMore[idx]);
        if (rs.t) noReason = false;
        h += '<div class="cw-lex' + (p.kind === "unknown_diff" ? " pend" : "") + '" data-c="memo-hl" data-hl="' + idx + '">' +
          '<div class="cw-lex-h"><b>' + esc(p.std || "（多写）") + "</b>" +
            (p.user ? '<span class="cw-lex-w"><s>' + esc(p.user) + "</s> → " + esc(p.std || "") + "</span>"
                    : '<span class="cw-lex-w">漏写</span>') +
            '<em class="cw-lex-t">' + (DLAB[p.kind] || "") + "</em></div>" +
          (rs.t ? '<div class="cw-lex-r">' + (rs.src ? "<i>[" + esc(rs.src) + "]</i>" : "") + esc(rs.t) + "</div>" : "") +
          (ex.length ? '<div class="cw-lex-ex">' +
            ex.slice(0, all ? 3 : 1).map(function (e) {
              return "<div><span class=\"en\">" + esc(e.en) + "</span>" +
                (e.zh ? '<span class="zh">' + esc(e.zh) + "</span>" : "") +
                (e.src ? "<i>" + esc(e.src) + "</i>" : "") + "</div>";
            }).join("") +
            (ex.length > 1 ? '<button class="cw-lex-more" data-c="memo-ex" data-i="' + idx + '">' +
              (all ? "收起例句" : "更多例句（" + (ex.length - 1) + "）") + "</button>" : "") +
            "</div>" : "") +
          "</div>";
      });
      h += "</div>";
      /* 一句原因都没有时，如实说清楚下一步，而不是让你猜 */
      if (noReason && !r.ok) {
        h += '<div class="cw-lexi-ai">' +
          (aiSettings().key ? "正在补原因…" : "这几处规则库没覆盖到；配好 DeepSeek Key 后会补上「为什么错」") +
          "</div>";
      }
    }

    /* AI：状态薄薄一行，原因都并进词条里 */
    if (MEMO.aiNotesBusy) h += '<div class="cw-lexi-ai">AI 正在看这几处…</div>';
    if (MEMO.ai) {
      if (MEMO.ai.running) h += '<div class="cw-lexi-ai">AI 复核中…</div>';
      else if (MEMO.ai.err) h += '<div class="cw-lexi-ai">AI 复核失败：' + esc(MEMO.ai.err) + "</div>";
      else {
        h += '<div class="cw-lexi-ai">AI 复核：' + (MEMO.ai.ok ? "算对" : "仍然算错") +
          (MEMO.ai.reason ? " · " + esc(MEMO.ai.reason) : "") + "</div>";
      }
    }

    /* 以前错过：压成一行，点开才看 */
    var mis = (t.ref && t.ref.mistakes) || t.mistakes || [];
    var ms = mis.slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 8);
    if (ms.length) {
      h += '<button class="cw-quiet" data-c="memo-mis">以前错过 ' + ms.length + " 次 · " +
        (MEMO.misOpen ? "收起" : "查看") + "</button>";
      if (MEMO.misOpen) {
        h += '<div class="cw-memo-mis">' + ms.map(function (m) {
          var lb = DLAB[m.kind] || "";
          return '<div class="cw-mis-i">' + (lb ? "<em>" + lb + "</em>" : "") +
            "<code>" + esc(m.std || "∅") + "</code>" +
            (m.user ? '<span class="w">你写过 <s>' + esc(m.user) + "</s></span>" : "") +
            (m.n > 1 ? '<b class="n">×' + m.n + "</b>" : "") + "</div>";
        }).join("") + "</div>";
      }
    }

    /* 练这几处：先一个按钮，点开才出勾选清单 */
    if (!r.ok && MEMO.drill && MEMO.drill.items.length) {
      var pn = drillPicked().length;
      if (MEMO.drillOpen) {
        h += '<div class="cw-mdl"><div class="cw-mdl-h">练哪几处<span class="cw-hint">默认勾好；大小写、标点这类小错可以不练</span></div>' +
          MEMO.drill.items.map(function (it) {
            var k = drillKey(it);
            return '<button class="cw-mdl-i' + (MEMO.drill.pick[k] ? " on" : "") + '" data-c="drill-tog" data-k="' + esc(k) + '">' +
              '<span class="cw-mdl-box">' + (MEMO.drill.pick[k] ? "☑" : "☐") + "</span>" +
              "<code>" + esc(it.std) + "</code>" +
              '<em class="' + (it.kind === "peek" ? "peek" : "") + '">' +
                (it.kind === "peek" ? "偷看时看的" : (DIFF_LABEL[it.kind] || "差异")) + "</em>" +
              (it.user ? '<span class="cw-mdl-u">你写 <s>' + esc(it.user) + "</s></span>" : "") +
              "</button>";
          }).join("") + "</div>";
      }
    }

    /* 动作：一屏内一定看得到 */
    h += '<div class="cw-memo-a">';
    if (MEMO.phase === "passed") {
      h += '<button class="mini primary" data-c="memo-next">下一句</button>';
    } else if (r.ok) {
      h += '<button class="mini primary" data-c="memo-retry">再默一遍（' + pass + "/" + need + "）</button>";
    } else {
      if (MEMO.drill && MEMO.drill.items.length) {
        if (MEMO.drillOpen) {
          h += '<button class="mini primary" data-c="memo-drill"' + (drillPicked().length ? "" : " disabled") +
            ">开始练 " + drillPicked().length + " 处</button>" +
            '<button class="mini" data-c="memo-drill-open">收起勾选</button>';
        } else {
          h += '<button class="mini primary" data-c="memo-drill-open">练这 ' +
            MEMO.drill.items.length + " 处</button>";
        }
      }
      h += '<button class="mini" data-c="memo-retry">整句重默</button>' +
        '<button class="mini" data-c="memo-skip">跳过这句</button>';
      if (!MEMO.ai || !MEMO.ai.done) h += '<button class="mini" data-c="memo-ai">AI 看一遍</button>';
      h += '<button class="mini" data-c="memo-override">我写对了</button>';
    }
    h += "</div>";
    return h;
  }

  /* ---- 专练：一次只考一个词/词组（只判这一处，其它位置不判错） ---- */
  function renderMemoDrill() {
    var d = MEMO && MEMO.drill;
    var list = drillPicked();
    if (!d || !list.length) { MEMO.phase = "write"; return renderMemo(); }
    var it = list[d.at];
    if (!it) {
      MEMO.phase = "write"; MEMO.checked = null;
      return renderMemo();
    }
    var word = String(it.std || "");
    var masked = word ? word.charAt(0) + new Array(word.length).join("_") : "____";
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="memo-retry">← 回整句</button>' +
      '<div class="cw-title">专练这几个词<small>只判这一处，整句不用重写</small></div>' +
      '<div class="cw-prog">' + (d.at + 1) + " / " + list.length + "</div>" +
      '<button class="mini" data-c="memo-end">结束</button>' +
      "</div>";
    html += '<div class="cw-memo-wrap"><div class="cw-memo">';
    html += '<div class="cw-memo-cat">第 ' + (d.at + 1) + " 处 · " + (it.kind === "peek" ? "刚才偷看过的地方" : (DIFF_LABEL[it.kind] || "差异")) + "</div>";
    html += '<div class="cw-memo-cue">' + esc(it.cue_zh || MEMO.cur.cue_zh) + "</div>";
    html += '<div class="cw-drill-word">' + esc(masked) + '<span class="cw-hint">' + word.length + " 个字母" +
      (it.user ? " · 你写的是「" + esc(it.user) + "」" : "") + "</span></div>";
    html += '<textarea id="drill-in" class="cw-text cw-drill-in" placeholder="只写这一处">' +
      (d.next ? esc(word) : "") + "</textarea>";
    if (d.next) {
      html += '<div class="cw-memo-res ' + (d.err ? "bad" : "ok") + '">' +
        (d.err ? "✗ 正确答案：<b>" + esc(word) + "</b>" : "✓ 对了") + "</div>";
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="drill-next">' +
        (d.at + 1 >= list.length ? "这几处练完了" : "下一个") + "</button></div>";
    } else {
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="drill-check">对一下</button>' +
        '<button class="mini" data-c="drill-skip">跳过这处</button></div>';
    }
    html += "</div></div>";
    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
    var ta = $("#drill-in");
    if (ta) {
      ta.focus();
      ta.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (d.next) drillNext(); else drillCheck();
        }
      });
    }
  }

  /* 记错点：只留「我写成了什么 → 应该是哪个」这类能再练一遍的信息 */
  function noteMistake(ref, parts) {
    if (!ref || !parts) return;
    var list = ref.mistakes || (ref.mistakes = []);
    parts.forEach(function (p) {
      if (!p || p.kind === "correct" || p.kind === "punct_only") return;
      if (!p.std && !p.user) return;
      var k = (p.kind || "") + "|" + (p.std || "") + "|" + (p.user || "");
      var hit = null;
      for (var i = 0; i < list.length; i++) {
        if ((list[i].kind || "") + "|" + (list[i].std || "") + "|" + (list[i].user || "") === k) { hit = list[i]; break; }
      }
      if (hit) { hit.n = (hit.n || 1) + 1; hit.at = Date.now(); }
      else list.push({ kind: p.kind || "", std: p.std || "", user: p.user || "", n: 1, at: Date.now() });
    });
    /* 只留最近 30 条，别无限长 */
    if (list.length > 30) ref.mistakes = list.slice(list.length - 30);
  }

  /* 复习结果落库。允许改判（规则判错 → AI 判对），所以先撤销上一次的记分再记这一次 */
  function applyVerdict(card, v) {
    var t = card && card.ref;
    if (!t) return;
    var prev = card.prev || "";
    if (prev === "right") {
      t.right = Math.max(0, (t.right || 1) - 1);
      t.streak = Math.max(0, (t.streak || 1) - 1);
    } else if (prev === "wrong") {
      t.wrong = Math.max(0, (t.wrong || 1) - 1);
    }
    t.right = t.right || 0; t.wrong = t.wrong || 0;
    if (v === "right") {
      t.right++; t.streak = (t.streak || 0) + 1;
      var ivl = [1, 2, 4, 7, 15, 30][Math.min(t.streak - 1, 5)];
      t.nextReview = Date.now() + ivl * 86400000;
      if (t.streak >= 5 && (t.wrong || 0) <= 1) t.mastered = true;
    } else if (v === "wrong") {
      t.wrong++; t.streak = 0;
      t.nextReview = Date.now() + 86400000;
    } else {
      /* 待复核：不记对也不记错，明天再看一眼 */
      t.nextReview = Date.now() + 86400000;
    }
    card.prev = v;
    t.lastReview = Date.now();
    t.updatedAt = Date.now();
    t.rev = (t.rev || 1) + 1;
  }

  /* 把一次校对变成「下一步做什么」：
     全对 → pass+1，连续 2 次才过关；
     有错 → pass 归零，列出词级错点 + 偷看时看过的词，让你勾选后只练这几处（整句不用重写）。 */
  function memoCheck(override) {
    if (!MEMO || !MEMO.cur) return;
    var card = MEMO.cur, t = card.ref;
    var user = ($("#memo-in") && $("#memo-in").value) || "";
    if (!String(user).trim()) { toast("先写一句再校对（只想看答案就点「直接看答案」）"); return; }
    var r = checkAnswer(card.english, user);
    if (override) { r.ok = true; r.bad = 0; }
    MEMO.checked = { parts: r.parts, bad: r.bad, ok: r.ok, user: user, stats: r.stats, punctOnly: r.punctOnly };
    MEMO.ai = null;
    MEMO.peekOn = false;
    MEMO.misOpen = 0;
    MEMO.drillOpen = 0;
    MEMO.exMore = {};
    MEMO.aiNotes = null;
    MEMO.aiNotesBusy = false;

    if (r.ok) {
      MEMO.pass = (MEMO.pass || 0) + 1;
      MEMO.drill = null;
      if (MEMO.pass >= (MEMO.passNeed || 2)) {
        MEMO.phase = "passed";
        applyVerdict(card, "right");      // 过关才记「对」，中途全对不重复加分
      } else {
        MEMO.phase = "checked";
      }
    } else {
      MEMO.pass = 0;
      noteMistake(t, r.parts);
      if (r.bad) applyVerdict(card, "wrong");
      /* 可练清单：规则判出来的差异 + 偷看时看过的词（去重） */
      var items = [];
      r.parts.forEach(function (p) {
        if (!p || p.kind === "correct" || p.kind === "punct_only" || !p.std) return;
        items.push({ std: p.std, user: p.user || "", kind: p.kind });
      });
      (MEMO.peeks || []).forEach(function (w) {
        if (!items.some(function (x) { return x.std === w; })) {
          items.push({ std: w, user: "", kind: "peek" });
        }
      });
      MEMO.drill = { items: items, pick: {}, at: 0, done: 0, err: false };
      items.forEach(function (it) {
        /* 大小写/纯标点默认不勾；其余（含偷看项）默认勾上 */
        MEMO.drill.pick[it.std + "|" + it.kind] = (it.kind === "case" || it.kind === "punct_only") ? 0 : 1;
      });
      MEMO.phase = "checked";
    }
    save();
    renderMemo();
    /* R2：只对「这次确实有错」的句子自动补原因，带缓存；失败也不打扰你 */
    if (!r.ok) memoAutoExplain();
  }

  /* 偷看：显示标准答案（不覆盖输入框），记次数；同时记下「答案里我还没写出来的词」，
     校对后这些词自动进专练——代价就是把这几个词自己再写一遍，不用整句重来。 */
  function memoPeek() {
    if (!MEMO || !MEMO.cur) return;
    MEMO.peekOn = !MEMO.peekOn;
    if (MEMO.peekOn) {
      MEMO.peekN = (MEMO.peekN || 0) + 1;
      var t = MEMO.cur.ref;
      if (t) t.drill = { peek: ((t.drill && t.drill.peek) || 0) + 1 };
      var user = (($("#memo-in") || {}).value || "").trim();
      if (user) {
        var r = checkAnswer(MEMO.cur.english, user);
        var seen = [];
        r.parts.forEach(function (p) {
          if (!p || p.kind === "correct" || !p.std) return;
          if (seen.indexOf(p.std) < 0) seen.push(p.std);
        });
        MEMO.peeks = seen.slice(0, 12);
      }
      save();
    }
    renderMemo();
  }

  function drillKey(it) { return it.std + "|" + it.kind; }
  function drillPicked() {
    var d = MEMO && MEMO.drill;
    if (!d) return [];
    return d.items.filter(function (it) { return d.pick[drillKey(it)]; });
  }
  function drillCur() {
    var d = MEMO && MEMO.drill;
    if (!d) return null;
    return drillPicked()[d.at] || null;
  }
  function drillStart() {
    if (!MEMO || !MEMO.drill) return;
    if (!drillPicked().length) { toast("先勾一个要练的词"); return; }
    MEMO.drill.at = 0;
    MEMO.drill.done = 0;
    MEMO.drill.err = false;
    MEMO.phase = "drill";
    renderMemo();
  }
  function drillCheck() {
    var d = MEMO && MEMO.drill, it = drillCur();
    if (!d || !it) return;
    var u = (($("#drill-in") || {}).value || "").trim();
    if (!u) { toast("先写一下这个词"); return; }
    if (normWord(u) === normWord(it.std)) {
      d.done = (d.done || 0) + 1;
      d.err = false;
      d.next = true;
    } else {
      d.err = true;
      d.next = true;
    }
    renderMemo();
  }
  function drillNext() {
    var d = MEMO && MEMO.drill;
    if (!d) return;
    d.at++;
    d.err = false;
    d.next = false;
    if (d.at >= drillPicked().length) {
      /* 这几个词都对了 → 整句再默一遍（巩固一遍整句，但不要求整句全重写一遍再判） */
      MEMO.phase = "write";
      MEMO.checked = null;
      MEMO.peekOn = false;
      toast("这几个词都对了，整句再默一遍");
    }
    renderMemo();
  }
  function memoRetry() {
    if (!MEMO) return;
    MEMO.checked = null;
    MEMO.phase = "write";
    MEMO.peekOn = false;
    renderMemo();
  }
  /* R1：清空书写板 —— 只清输入框和本次判定，历史错点 / 对错次数 / 偷看次数都不动 */
  function memoClear() {
    if (!MEMO || !MEMO.cur) return;
    MEMO.checked = null;
    MEMO.phase = "write";
    MEMO.peekOn = false;
    MEMO.ai = null;
    MEMO.draft = "";
    renderMemo();
  }
  /* ---- R2：把「为什么错」补到每一处；同一句同一错第二次不再请求 ---- */
  function explainSig(parts) {
    return (parts || []).filter(function (p) { return p.kind !== "correct"; })
      .map(function (p) { return p.kind + ":" + (p.std || "") + ":" + (p.user || ""); }).join("|");
  }
  function hashStr(x) {
    var h = 5381, i;
    for (i = 0; i < x.length; i++) h = ((h << 5) + h + x.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + "_" + x.length;
  }
  async function memoAutoExplain() {
    if (!MEMO || !MEMO.cur || !MEMO.checked) return;
    var r = MEMO.checked, errs = errList(r), t = MEMO.cur.ref;
    if (r.ok || !errs.length || !t) return;
    var key = hashStr(String(MEMO.cur.english || "") + "#" + explainSig(errs));
    t.explain = t.explain || {};
    if (t.explain[key]) {
      MEMO.aiNotes = t.explain[key].items || [];
      MEMO.aiOk = !!t.explain[key].ok;
      renderMemo();
      return;
    }
    if (!aiSettings().key) return;
    MEMO.aiNotesBusy = true;
    renderMemo();
    try {
      var payload = "# 标准句\n" + MEMO.cur.english +
        "\n# 中文\n" + (MEMO.cur.cue_zh || "") +
        "\n# 我的默写\n" + (r.user || "") +
        "\n# 规则比对（只看这几处）\n" + JSON.stringify(errs.map(function (p) {
          return { user: p.user, std: p.std, kind: p.kind };
        })) +
        "\n# 要求\ndiffs 里每一处给一句中文 note 说明为什么错，不要整句重讲；不确定就留空。";
      var res = await dsCall(promptOf("memochk"), payload, "memochk");
      var o = parseJSON(res.text);
      var items = (o.diffs || []).map(function (x) {
        return { std: x.std || "", user: x.user || "", note: x.note || x.why || "" };
      });
      t.explain[key] = { at: Date.now(), items: items, ok: !!o.ok, reason: o.reason || "" };
      if (MEMO && MEMO.checked === r) {
        MEMO.aiNotes = items;
        MEMO.aiOk = !!o.ok;
      }
      save();
    } catch (e) {
      /* 断网/没 Key：本地规则已经给了原因，这里静默 */
    }
    MEMO.aiNotesBusy = false;
    if (MEMO && MEMO.checked === r) renderMemo();
  }

  function normWord(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9']/g, "");
  }

  /* 可选：规则判不了 / 判错但你觉得对时，让模型看一遍。判对就改判，并说明理由 */
  async function memoAiCheck() {
    if (!MEMO || !MEMO.cur) return;
    var card = MEMO.cur;
    if (!aiSettings().key) { toast("先配置 DeepSeek API Key（右上角 ⚙）"); return; }
    var user = (MEMO.checked && MEMO.checked.user) || (($("#memo-in") || {}).value || "");
    if (!user.trim()) { toast("先写一句再让 AI 看"); return; }
    MEMO.ai = { running: true };
    renderMemo();
    try {
      var payload = "# 标准句\n" + card.english +
        "\n# 中文\n" + (card.cue_zh || "") +
        "\n# 我的默写\n" + user +
        "\n# 规则比对\n" + JSON.stringify((MEMO.checked && MEMO.checked.parts || []).filter(function (p) {
          return p.kind !== "correct";
        }).map(function (p) { return { user: p.user, std: p.std, kind: p.kind }; }));
      var res = await dsCall(promptOf("memochk"), payload, "memochk");
      var o = parseJSON(res.text);
      var ok = !!o.ok;
      MEMO.ai = { done: true, ok: ok, reason: o.reason || "", diffs: o.diffs || [] };
      MEMO.aiNotes = (o.diffs || []).map(function (x) {
        return { std: x.std || "", user: x.user || "", note: x.note || x.why || "" };
      });
      MEMO.aiOk = ok;
      if (ok && !(MEMO.checked && MEMO.checked.ok)) {
        MEMO.checked.ok = true;
        MEMO.checked.bad = 0;
        MEMO.checked.soft = true;
        applyVerdict(card, "right");
        save();
      }
    } catch (e) {
      MEMO.ai = { done: true, err: String((e && e.message) || e) };
    }
    renderMemo();
  }
  function memoNext() {
    if (!MEMO) return;
    MEMO.i++;
    MEMO.phase = "write";
    MEMO.pass = 0;
    MEMO.peekN = 0;
    MEMO.peeks = [];
    MEMO.peekOn = false;
    MEMO.drill = null;
    MEMO.draft = "";
    nextMemo();
    renderMemo();
  }

  /* ---------------- 模式 E：全文默写（§11.5） ----------------
   * 提示只给中文译文（题库自带 essay_ref_zh）+ 题目要求，绝不给英文首字母。
   * 提交后按句配对 → 句级覆盖率 / 缺几句 / 顺序是否错位 / 逐句 token diff。
   */
  function sentencesOf(t) {
    var s = String(t || "").replace(/\s+/g, " ").trim();
    if (!s) return [];
    return (s.match(/[^.!?]+[.!?]*/g) || []).map(function (x) { return x.trim(); })
      .filter(function (x) { return x.length > 1; });
  }
  function jaccard(a, b) {
    if (!a.length || !b.length) return 0;
    var set = {}, hit = 0, i;
    for (i = 0; i < a.length; i++) set[a[i]] = 1;
    for (i = 0; i < b.length; i++) if (set[b[i]]) hit++;
    var union = Object.keys(set).length + b.length - hit;
    return union ? hit / union : 0;
  }
  /* 逐句贪心配对：按词重合度挑最像的一句，宁可判"没写"也不硬凑 */
  function pairSentences(refS, ansS) {
    var used = ansS.map(function () { return false; });
    var out = [];
    refS.forEach(function (rs) {
      var rt = toks(rs), best = -1, bestSc = 0;
      for (var i = 0; i < ansS.length; i++) {
        if (used[i]) continue;
        var sc = jaccard(rt, toks(ansS[i]));
        if (sc > bestSc) { bestSc = sc; best = i; }
      }
      if (best >= 0 && bestSc >= 0.34) {
        used[best] = true;
        out.push({ ref: rs, ans: ansS[best], at: best });
      } else {
        out.push({ ref: rs, ans: "", at: -1 });
      }
    });
    var extra = [];
    ansS.forEach(function (a, i) { if (!used[i]) extra.push(a); });
    return { pairs: out, extra: extra };
  }
  /* ---------------- R9：范文按「非空行」分段（题库 34 篇都是单换行分隔） ---------------- */
  function parasOf(text) {
    return String(text == null ? "" : text).split(/\r?\n/)
      .map(function (x) { return x.trim(); }).filter(Boolean);
  }
  /* 覆盖层：读的时候优先用你改过的版本，没改过就回落题库原文 */
  function essays() {
    var c = load();
    if (!c.essays || typeof c.essays !== "object") c.essays = {};
    return c.essays;
  }
  function essayOf(q) {
    var e = q && essays()[q.id];
    var baseZh = String((q && q.essay_ref_zh) || "").replace(/^【参考译文】\s*/, "");
    if (e && String(e.ref || "").trim()) {
      return { ref: e.ref, zh: e.zh || "", mine: true, at: e.at || 0 };
    }
    return { ref: String((q && q.essay_ref) || ""), zh: baseZh, mine: false };
  }
  function saveEssay(qid, ref, zh) {
    var es = essays(), old = es[qid] || {};
    es[qid] = { ref: ref, zh: zh || "", at: Date.now(), rev: (old.rev || 0) + 1 };
    save();
    return es[qid];
  }
  function restoreEssay(qid) {
    var es = essays();
    if (es[qid]) { delete es[qid]; save(); }
  }

  /* R9：参考范文弹层 —— 看全文 / 分段编辑 / 恢复题库原文 / 开始默写 */
  var ESS = null;      /* { qid, en:[], zh:[], edit:bool } */
  function essaySheet(qid) {
    var q = qById(qid);
    if (!q || !q.essay_ref) { toast("这道题没有参考范文"); return; }
    var cur = essayOf(q);
    ESS = { qid: qid, en: parasOf(cur.ref), zh: parasOf(cur.zh), edit: false };
    if (!ESS.en.length) ESS.en = [""];
    paintEssaySheet(cur);
  }
  function paintEssaySheet(cur) {
    var q = qById(ESS.qid);
    var mine = cur && cur.mine;
    var html = '<div class="cw-sheet cw-essay"><div class="cw-sheet-t">参考范文' +
      (mine ? '<span class="cw-sev">你的版本</span>' : "") + "</div>" +
      '<div class="cw-sheet-b">';
    if (!ESS.edit) {
      html += ESS.en.map(function (x, i) {
        return '<div class="cw-essay-p"><b>' + (i + 1) + "</b>" +
          '<div class="cw-essay-en">' + esc(x) + "</div>" +
          (ESS.zh[i] ? '<div class="cw-essay-zh">' + esc(ESS.zh[i]) + "</div>" : "") + "</div>";
      }).join("");
      html += '<div class="cw-hint">英文 ' + ESS.en.length + " 段 · 译文 " + ESS.zh.length + " 段" +
        (ESS.zh.length && ESS.zh.length !== ESS.en.length ? ' <b class="bad">（段数对不上，默写时会提示）</b>' : "") + "</div>";
    } else {
      html += ESS.en.map(function (x, i) {
        return '<div class="cw-essay-e">' +
          '<div class="cw-essay-eh"><b>第 ' + (i + 1) + " 段</b>" +
            '<button class="mini" data-c="esheet-up" data-i="' + i + '" title="上移">↑</button>' +
            '<button class="mini" data-c="esheet-dn" data-i="' + i + '" title="下移">↓</button>' +
            '<button class="mini" data-c="esheet-del" data-i="' + i + '">删这一段</button></div>' +
          '<textarea class="cw-essay-in" data-i="' + i + '" rows="3">' + esc(x) + "</textarea>" +
          '<input class="cw-essay-zhin" data-i="' + i + '" value="' + esc(ESS.zh[i] || "") + '" placeholder="这一段的中文译文（可空）">' +
          "</div>";
      }).join("");
      html += '<div class="cw-hint">按段编辑；英文段数应和译文段数一致（现在是 ' + ESS.en.length + " / " + ESS.zh.length + "）。" +
        '改完点保存，默写和判分都用你的版本。</div>';
    }
    html += '</div><div class="cw-sheet-f">';
    if (ESS.edit) {
      html += '<button class="mini" data-c="esheet-add">＋ 加一段</button>' +
        '<button class="mini" data-c="esheet-cancel">取消编辑</button>' +
        '<button class="mini primary" data-c="esheet-save">保存</button>';
    } else {
      html += '<button class="mini" data-c="esheet-edit">编辑</button>' +
        (mine ? '<button class="mini" data-c="esheet-restore">恢复题库原文</button>' : "") +
        '<button class="mini" data-c="esheet-memo" data-qid="' + esc(ESS.qid) + '">默写这篇</button>' +
        '<button class="mini primary" data-c="sheet-close">关闭</button>';
    }
    html += "</div></div>";
    sheet(html);
  }
  function essayCollect() {
    ESS.en = $$(".cw-essay-in").map(function (x) { return String(x.value || "").trim(); });
    ESS.zh = $$(".cw-essay-zhin").map(function (x) { return String(x.value || "").trim(); });
  }
  /* 段落内容存在 ESS.en/zh 里，改完覆盖层必须重读一遍，否则弹层还显示旧编辑 */
  function essayReload() {
    var cur = essayOf(qById(ESS.qid));
    ESS.en = parasOf(cur.ref);
    ESS.zh = parasOf(cur.zh);
    if (!ESS.en.length) ESS.en = [""];
    ESS.edit = false;
    paintEssaySheet(cur);
  }
  function essayEdit() {
    ESS.edit = true;
    ESS.zh = ESS.zh.slice();
    paintEssaySheet({ mine: true });
    setTimeout(function () {
      var a = $$(".cw-essay-in")[0];
      if (a) a.focus();
    }, 30);
  }
  function essaySave() {
    essayCollect();
    var en = ESS.en.filter(Boolean);
    if (!en.length) { toast("至少要有一段英文"); return; }
    saveEssay(ESS.qid, en.join("\n"), ESS.zh.filter(Boolean).join("\n"));
    essayReload();
    SHEET_DIRTY = 1;
    toast("已保存你的版本");
  }
  /* R10 入口：整篇 / 按段 / 按句 */
  function fullChooser(qid) {
    var q = qById(qid);
    if (!q || !q.essay_ref) { toast("这道题没有参考范文"); return; }
    var e = essayOf(q), ps = parasOf(e.ref), last = C.ui.fullGran || "para";
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">默写参考范文</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-hint">' + ps.length + " 段 · " + sentencesOf(e.ref).length + " 句" +
          (e.mine ? " · 用的是你改过的版本" : "") + "</div>" +
        '<div class="cw-cat-ops">' +
          [["para", "按段默写", "一段一屏，写完只判这一段（推荐）"],
           ["sent", "按句默写", "一句一屏，适合刚开始背"],
           ["whole", "整篇默写", "一次写完整篇，最接近考场"]].map(function (x) {
            return '<button class="cw-cat-op' + (last === x[0] ? " on" : "") + '" data-c="full-gran" data-v="' + x[0] + '" data-qid="' + esc(qid) + '">' +
              "<b>" + x[1] + "</b><i>" + x[2] + "</i></button>";
          }).join("") +
        "</div>" +
      '</div><div class="cw-sheet-f"><button class="mini" data-c="sheet-close">取消</button></div></div>';
    sheet(html);
  }

  function startFull(qid, gran) {
    var q = qById(qid);
    if (!q || !q.essay_ref) { toast("这道题没有参考范文，换一道再试"); return; }
    var e = essayOf(q);
    gran = gran || C.ui.fullGran || "para";
    MEMO = {
      mode: "full", gran: gran, from: SHOW ? "attempt" : "list", qid: qid,
      full: {
        q: q, ref: e.ref, zh: e.zh, mine: !!e.mine,
        paras: parasOf(e.ref), zhs: parasOf(e.zh)
      },
      fs: { i: 0, res: {}, drafts: {}, sum: false, peek: {}, mine: {}, pool: {} },
      wd: null,
      fullRes: null, queue: [], i: 0, cur: null, checked: null
    };
    VIEW = "memo";
    render();
  }
  /* 当前粒度下的「一小块」：按段 = 段落，按句 = 句子；译文按同一序号对齐 */
  function memoSegItems() {
    var F = MEMO && MEMO.full;
    if (!F) return [];
    var en = MEMO.gran === "sent" ? sentencesOf(F.ref) : F.paras;
    var zh = MEMO.gran === "sent" ? sentencesOf(F.zh) : F.zhs;
    var aligned = zh.length === en.length;
    return en.map(function (x, i) {
      return { ref: x, zh: aligned ? (zh[i] || "") : "", at: i };
    });
  }
  function memoSegEval(item, user) {
    var refS = sentencesOf(item.ref), ansS = sentencesOf(user);
    var pr = pairSentences(refS, ansS);
    var rows = pr.pairs.map(function (p) {
      return { ref: p.ref, ans: p.ans, at: p.at, chk: p.ans ? checkAnswer(p.ref, p.ans, p.ref) : null };
    });
    var matched = rows.filter(function (x) { return x.ans; }).length;
    var wrong = rows.filter(function (x) { return x.chk && !x.chk.ok; }).length;
    return {
      user: user, rows: rows, total: refS.length, matched: matched,
      wrong: wrong, ok: matched === refS.length && wrong === 0 && refS.length > 0
    };
  }
  function memoSegCheck() {
    if (!MEMO || MEMO.mode !== "full" || MEMO.gran === "whole") return;
    var items = memoSegItems(), it = items[MEMO.fs.i];
    if (!it) return;
    var ta = $("#memo-seg-in");
    var user = (ta && ta.value) || "";
    if (!String(user).trim()) { toast("先写这一" + (MEMO.gran === "sent" ? "句" : "段")); return; }
    var r = memoSegEval(it, user);
    MEMO.fs.res[MEMO.fs.i] = r;
    MEMO.fs.drafts[MEMO.fs.i] = user;
    if (MEMO.fs.pool) delete MEMO.fs.pool[MEMO.fs.i];   /* 重判了，词单要跟着重算 */
    if (r.ok && MEMO.fs.i < items.length - 1) {
      MEMO.fs.i++;
      renderMemo();
      toast("这一" + (MEMO.gran === "sent" ? "句" : "段") + "对了，进下一" + (MEMO.gran === "sent" ? "句" : "段"));
      return;
    }
    if (r.ok) MEMO.fs.sum = true;
    renderMemo();
  }
  function memoSegMove(d) {
    if (!MEMO || MEMO.mode !== "full") return;
    var items = memoSegItems();
    var i = MEMO.fs.i + d;
    if (i < 0 || i >= items.length) { toast(d < 0 ? "已经是第一段" : "已经是最后一段"); return; }
    MEMO.fs.i = i;
    renderMemo();
  }
  function memoSegRetry() {
    if (!MEMO || !MEMO.fs) return;
    delete MEMO.fs.res[MEMO.fs.i];
    delete MEMO.fs.drafts[MEMO.fs.i];
    if (MEMO.fs.pool) delete MEMO.fs.pool[MEMO.fs.i];
    MEMO.fs.sum = false;
    MEMO.wd = null;
    renderMemo();
  }
  function renderMemoSeg() {
    var F = MEMO.full, fs = MEMO.fs;
    var items = memoSegItems();
    var unit = MEMO.gran === "sent" ? "句" : "段";
    var i = Math.min(fs.i, items.length - 1);
    var it = items[i];
    if (!it) return renderMemoFull();
    var res = fs.res[i];
    var doneN = Object.keys(fs.res).filter(function (k) { return fs.res[k].ok; }).length;
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">范文默写<small>' + esc(F.q.title || "") + " · " + (MEMO.gran === "sent" ? "按句" : "按段") +
        (F.mine ? " · 你的版本" : "") + "</small></div>" +
      '<div class="cw-prog">' + (i + 1) + " / " + items.length + "</div>" +
      '<button class="mini" data-c="memo-end">结束</button></div>';
    html += '<div class="cw-memo-wrap cw-full"><div class="cw-memo">';
    html += '<div class="cw-memo-cat">第 ' + (i + 1) + " / " + items.length + " " + unit +
      " · " + sentencesOf(it.ref).length + " 句" +
      '<span class="cw-memo-pass">已完成 ' + doneN + "</span>" +
      '<button class="mini cw-memo-clear" data-c="full-zh" title="藏起译文，纯凭记忆更难">' +
        (C.ui.hideZh ? "显示译文" : "藏译文") + "</button>" +
      '<button class="mini cw-memo-clear" data-c="memo-seg-peek">偷看这' + unit + "</button></div>";
    if (!C.ui.hideZh) {
      if (it.zh) html += '<div class="cw-full-zh cw-seg-zh">' + esc(it.zh) + "</div>";
      else if (F.zh) html += '<div class="cw-full-zh cw-seg-zh bad">这段没对上译文，先按整篇看：' + esc(F.zh) + "</div>";
      else html += '<div class="cw-hint">这道题没有译文，只能凭题目要求写。</div>';
    } else {
      html += '<div class="cw-hint">译文已藏起来（点右上「显示译文」再展开）</div>';
    }
    if (MEMO.segPeek) {
      /* R10c：先按句列出来（序号 + 句首两词），点哪句才展开哪句；「整段都看」= 一次全展开 */
      var pk = peekOf(i), sl = sentencesOf(it.ref);
      html += '<div class="cw-peek">' +
        '<div class="cw-peek-h"><i>答案 · 偷看过的位置之后会进「练这几个词」</i>' +
        '<button class="mini" data-c="seg-peek-all">' + (pk.all ? "收起整段" : "整段都看") + "</button></div>" +
        sl.map(function (s, k) {
          var open = pk.all || pk.s[k];
          var head = s.split(/\s+/).slice(0, 2).join(" ");
          return '<button class="cw-peek-s' + (open ? " on" : "") + '" data-c="seg-peek-s" data-s="' + k + '">' +
            "<b>" + (k + 1) + "</b>" +
            (open ? "<span>" + esc(s) + "</span>" : '<span class="cw-peek-m">' + esc(head) + " …</span>") +
            "</button>";
        }).join("") + "</div>";
    }
    html += '<textarea id="memo-seg-in" class="cw-text cw-memo-in" placeholder="凭译文写出这' + unit +
      '的英文（不要求标点完全一致）">' + esc(res ? res.user : (fs.drafts[i] || "")) + "</textarea>";
    if (res) {
      if (res.ok) html += '<div class="cw-memo-res ok">✓ 这' + unit + "全对</div>";
      else html += '<div class="cw-memo-res bad">✗ ' + (res.total - res.matched) + " 句没写上 · " + res.wrong + " 句有错</div>";
      html += '<div class="cw-full-rows">' + res.rows.map(function (row, ri) {
        var kind = !row.ans ? "miss" : (row.chk && row.chk.ok ? "ok" : "bad");
        var label = !row.ans ? "缺这句" : (row.chk && row.chk.ok ? "对" : "有错");
        return '<div class="cw-full-row ' + kind + '">' +
          '<div class="cw-full-h"><b>' + (ri + 1) + "</b><em>" + label + "</em></div>" +
          '<div class="cw-full-r"><i>标准句</i>' + wordSpans(row.ref) + "</div></div>";
      }).join("") + "</div>";
      /* R10d：校对后就能挑词单练，不必重默整段 */
      var pl = wordPool(i), pickN = pl.items.filter(function (x) { return x.pick; }).length;
      if (pl.items.length) {
        html += '<div class="cw-word-a">' +
          '<button class="mini primary" data-c="word-open" data-i="' + i + '">练这几个词（' + pl.items.length + "）</button>" +
          '<span class="cw-hint">点标准句里的词也能自己加；一个词连对 2 次算过</span></div>';
      }
    }
    html += '<div class="cw-memo-a">';
    if (!res) {
      html += '<button class="mini primary" data-c="memo-seg-check">校对这' + unit + "</button>";
    } else {
      html += '<button class="mini primary" data-c="memo-seg-check">再校一次</button>' +
        '<button class="mini" data-c="memo-seg-retry">重写这' + unit + "</button>";
    }
    html += '<button class="mini" data-c="memo-seg-prev">上一' + unit + "</button>" +
      '<button class="mini" data-c="memo-seg-next">下一' + unit + "</button>" +
      '<button class="mini" data-c="memo-seg-sum">看汇总</button></div>';
    html += "</div></div>";
    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
    var ta = $("#memo-seg-in");
    if (ta) {
      ta.addEventListener("input", function () { if (MEMO && MEMO.fs) MEMO.fs.drafts[fs.i] = ta.value; });
      if (!res) ta.focus();
    }
    if (fs.sum) html = ""; /* 汇总用弹层，见 memoSegSummary */
  }
  function memoSegSummary() {
    if (!MEMO || MEMO.mode !== "full") return;
    var items = memoSegItems(), fs = MEMO.fs;
    var rows = items.map(function (it, i) {
      var r = fs.res[i];
      var st = !r ? "还没写" : (r.ok ? "全对" : (r.total - r.matched) + " 缺 · " + r.wrong + " 错");
      return '<div class="cw-full-row ' + (!r ? "" : r.ok ? "ok" : "bad") + '">' +
        '<div class="cw-full-h"><b>' + (i + 1) + "</b><em>" + st + "</em></div></div>";
    }).join("");
    var doneN = items.filter(function (_, i) { return fs.res[i] && fs.res[i].ok; }).length;
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">这篇的汇总</div>' +
      '<div class="cw-sheet-b"><div class="cw-hint">' + items.length + " " + (MEMO.gran === "sent" ? "句" : "段") +
        " 里全对 " + doneN + ' 个。</div><div class="cw-full-rows">' + rows + "</div></div>" +
      '<div class="cw-sheet-f"><button class="mini primary" data-c="sheet-close">继续练</button></div></div>';
    sheet(html);
  }

  /* ================= R10c：偷看 ================= */
  /* 偷看分两层：all/s 只是「现在展开着哪些」，seen 才是「看过哪些」——收起后记录不清，
     校对时按 seen 把这些句子里的长词送进词单（偷看的代价 = 这几处自己再写一遍）。 */
  function peekOf(i) {
    var fs = MEMO && MEMO.fs;
    if (!fs) return { all: 0, s: {}, seen: {} };
    fs.peek = fs.peek || {};
    if (!fs.peek[i]) fs.peek[i] = { all: 0, s: {}, seen: {} };
    var p = fs.peek[i];
    p.s = p.s || {};
    p.seen = p.seen || {};
    return p;
  }
  function segPeekToggle(k) {
    if (!MEMO || !MEMO.fs) return;
    var p = peekOf(MEMO.fs.i);
    if (p.s[k]) delete p.s[k];
    else { p.s[k] = 1; p.seen[k] = 1; }
    delete poolCache()[MEMO.fs.i];
    renderMemo();
  }
  function segPeekAll() {
    if (!MEMO || !MEMO.fs) return;
    var p = peekOf(MEMO.fs.i);
    if (p.all) { p.all = 0; p.s = {}; }
    else {
      p.all = 1;
      sentencesOf(memoSegItems()[MEMO.fs.i].ref).forEach(function (_, k) { p.seen[k] = 1; });
    }
    delete poolCache()[MEMO.fs.i];
    renderMemo();
  }
  function poolCache() { MEMO.fs.pool = MEMO.fs.pool || {}; return MEMO.fs.pool; }

  /* ================= R10d：针对性单词 ================= */
  var HF_SET = null;
  function hfSet() {
    if (HF_SET) return HF_SET;
    HF_SET = {};
    (D.wordbank || []).forEach(function (r) {
      var k = normWord(r && r[0]);
      if (k) HF_SET[k] = 1;
    });
    return HF_SET;
  }
  /* 英文词（带位置）；' 和连字符留在词里，别把 don't 拆成两个 */
  function wordsIn(text) {
    var out = [], re = /[A-Za-z][A-Za-z'\-]*/g, m = null, s = String(text || "");
    while ((m = re.exec(s))) out.push({ w: m[0], a: m.index, b: m.index + m[0].length });
    return out;
  }
  /* 难词口径：≥7 个字母且不在高频 1199 —— 词表本来就内联着，不用新数据 */
  function isHard(w) {
    var k = normWord(w);
    return k.length >= 7 && !hfSet()[k];
  }
  /* 标准句里每个词都做成可点（R10d 第三类来源：自己点的词） */
  function wordSpans(text) {
    var s = String(text || ""), out = "", last = 0;
    wordsIn(s).forEach(function (x) {
      out += esc(s.slice(last, x.a)) +
        '<span class="cw-word" data-c="word-add" data-w="' + esc(x.w) + '">' + esc(x.w) + "</span>";
      last = x.b;
    });
    return out + esc(s.slice(last));
  }
  function wordPool(i) {
    var fs = MEMO.fs;
    var pool = poolCache();
    if (pool[i]) return pool[i];
    var items = [], seen = {};
    function add(w, src, cue) {
      var clean = String(w || "").replace(/^[^A-Za-z]+/, "").replace(/[^A-Za-z'\-]+$/, "");
      var k = normWord(clean);
      if (!k || k.length < 3) return null;
      if (seen[k]) return items[seen[k] - 1];
      seen[k] = items.length + 1;
      var it = { w: clean, src: src, cue: cue || "", pick: src === "hard" ? 0 : 1 };
      items.push(it);
      return it;
    }
    var res = fs.res[i], it = memoSegItems()[i];
    /* ① 你写错 / 漏的词：零配置，默认勾 */
    if (res) res.rows.forEach(function (row) {
      var parts = (row.chk && row.chk.parts) || [];
      parts.forEach(function (p) {
        if (p.kind === "correct") return;
        if (p.std) add(p.std, "wrong", p.user ? "你写的是「" + p.user + "」" : "漏了这一处");
      });
    });
    /* ② 偷看过的句子里的长词：偷看的代价就是这几处自己再写一遍 */
    var pk = (fs.peek || {})[i];
    if (pk && it) {
      sentencesOf(it.ref).forEach(function (s, k) {
        if (!(pk.seen && pk.seen[k])) return;
        wordsIn(s).forEach(function (x) { if (isHard(x.w)) add(x.w, "peek", "偷看时看过这句"); });
      });
    }
    /* ③ 自己点的词 */
    var mine = (fs.mine || {})[i] || {};
    Object.keys(mine).forEach(function (k) {
      var e = add(mine[k], "mine", "自己点的");
      if (e) e.pick = 1;
    });
    /* ④ 本段难词：只有前几类太少时才补，免得清单被长词灌满 */
    if (it && items.length < 4) {
      wordsIn(it.ref).forEach(function (x) { if (isHard(x.w)) add(x.w, "hard", "本段难词"); });
    }
    if (items.length > 12) items = items.slice(0, 12);
    pool[i] = { items: items };
    return pool[i];
  }
  function wordAdd(w) {
    if (!MEMO || !MEMO.fs) return;
    var i = MEMO.fs.i;
    var fs = MEMO.fs;
    fs.mine = fs.mine || {};
    fs.mine[i] = fs.mine[i] || {};
    var k = normWord(w);
    if (!k) return;
    if (fs.mine[i][k]) { delete fs.mine[i][k]; }
    else {
      fs.mine[i][k] = String(w);
      var pl = wordPool(i);
      var hit = pl.items.filter(function (x) { return normWord(x.w) === k; })[0];
      if (hit) hit.pick = 1;      /* 已经在清单里（别的原因是错的）→ 直接勾上 */
    }
    delete poolCache()[i];
    var off = !fs.mine[i][k];
    /* 移出「自己点的」之后，如果是写错/偷看来的词，它其实还在清单里——提示要说明白 */
    var keep = wordPool(i).items.filter(function (x) { return normWord(x.w) === k; })[0];
    renderMemo();
    toast(off ? (keep ? "从「自己点的」移出，但它是错词/偷看来的，仍在清单里" : "已从清单移出")
      : "已加进「练这几个词」");
  }
  function wordPoolSheet(i) {
    var pool = wordPool(i);
    var SRC = { wrong: "写错/漏", peek: "偷看过", hard: "难词", mine: "自己点的" };
    var pickN = pool.items.filter(function (x) { return x.pick; }).length;
    var html = '<div class="cw-sheet"><div class="cw-sheet-t">练这几个词</div><div class="cw-sheet-b">' +
      '<div class="cw-hint" style="margin-left:0">默认勾「写错/漏」和「偷看过」；难词想练自己勾。只判这几处，一个词连对 2 次算过。</div>' +
      '<div class="cw-mdl">' + pool.items.map(function (x, k) {
        return '<button class="cw-mdl-i' + (x.pick ? " on" : "") + '" data-c="word-tog" data-k="' + k + '">' +
          '<span class="cw-mdl-box">' + (x.pick ? "☑" : "☐") + "</span>" +
          "<code>" + esc(x.w) + "</code>" +
          '<em class="' + (x.src === "peek" ? "peek" : "") + '">' + (SRC[x.src] || "") + "</em>" +
          (x.cue ? '<span class="cw-mdl-u">' + esc(x.cue) + "</span>" : "") +
          "</button>";
      }).join("") + "</div></div>" +
      '<div class="cw-sheet-f"><button class="mini primary" data-c="word-start" data-i="' + i + '"' +
        (pickN ? "" : " disabled") + ">开始练 " + pickN + " 个</button>" +
        '<button class="mini" data-c="sheet-close">先不练</button></div></div>';
    sheet(html);
  }
  function wordTog(k) {
    var i = MEMO.fs.i, pl = wordPool(i);
    var it = pl.items[k];
    if (!it) return;
    it.pick = it.pick ? 0 : 1;
    wordPoolSheet(i);       /* 只重画弹层，不 renderMemo —— paint 会把弹层冲掉 */
  }
  function wordStart(i) {
    var pl = wordPool(i);
    var list = pl.items.filter(function (x) { return x.pick; });
    if (!list.length) { toast("至少勾一个词"); return; }
    closeSheet();
    MEMO.wd = { at: 0, items: list, hit: {}, next: false, err: false, seg: i };
    renderMemo();
  }
  function wdCur() {
    var d = MEMO && MEMO.wd;
    return d ? (d.items[d.at] || null) : null;
  }
  function wdHit(w) { return ((MEMO.wd && MEMO.wd.hit[poolKeyOf(w)]) || 0); }
  function poolKeyOf(w) { return normWord(w); }
  function wdCheck() {
    var d = MEMO && MEMO.wd, it = wdCur();
    if (!d || !it) return;
    var u = (($("#wd-in") || {}).value || "").trim();
    if (!u) { toast("先写一下这个词"); return; }
    var k = poolKeyOf(it.w);
    if (normWord(u) === k) { d.hit[k] = (d.hit[k] || 0) + 1; d.err = false; }
    else { d.hit[k] = 0; d.err = true; }
    d.next = true;
    renderMemo();
  }
  function wdNext() {
    var d = MEMO && MEMO.wd;
    if (!d) return;
    d.at++;
    d.next = false;
    d.err = false;
    if (d.at >= d.items.length) {
      if (wdLeft() > 0) { d.at = 0; toast("还有 " + wdLeft() + " 个没连对 2 次，再过一轮"); }
    }
    renderMemo();
  }
  function wdSkip() {
    var d = MEMO && MEMO.wd;
    if (!d) return;
    d.at++; d.next = false; d.err = false;
    if (d.at >= d.items.length && wdLeft() > 0) d.at = 0;
    renderMemo();
  }
  function wdLeft() {
    var d = MEMO && MEMO.wd;
    if (!d) return 0;
    return d.items.filter(function (x) { return (d.hit[poolKeyOf(x.w)] || 0) < 2; }).length;
  }
  function renderMemoWord() {
    var d = MEMO.wd;
    var SRC = { wrong: "写错/漏", peek: "偷看过", hard: "难词", mine: "自己点的" };
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="wd-back">← 回这一段</button>' +
      '<div class="cw-title">针对性单词<small>只判这个词 · 连对 2 次算过</small></div>' +
      '<div class="cw-prog">' + Math.min(d.at + 1, d.items.length) + " / " + d.items.length + "</div>" +
      '<button class="mini" data-c="memo-end">结束</button></div>';
    html += '<div class="cw-memo-wrap"><div class="cw-memo">';
    if (d.at >= d.items.length) {
      var left = wdLeft();
      html += '<div class="cw-memo-cat">这批词练完了</div>' +
        '<div class="cw-full-rows">' + d.items.map(function (x) {
          var n = d.hit[poolKeyOf(x.w)] || 0;
          return '<div class="cw-full-row ' + (n >= 2 ? "ok" : "bad") + '">' +
            '<div class="cw-full-h"><b>' + esc(x.w) + "</b><em>" + (n >= 2 ? "过了" : "连对 " + n + "/2") + "</em></div></div>";
        }).join("") + "</div>" +
        '<div class="cw-memo-a">' +
          (left ? '<button class="mini primary" data-c="wd-again">再打一轮（错 ' + left + "）</button>" : "") +
          '<button class="mini" data-c="wd-back">回这一段</button></div>';
      html += "</div></div>";
      paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
      return;
    }
    var it = d.items[d.at], word = String(it.w || "");
    var masked = word.charAt(0) + new Array(Math.max(2, word.length)).join("_");
    html += '<div class="cw-memo-cat">第 ' + (d.at + 1) + " 个 · " + (SRC[it.src] || "") +
      " · 已连对 " + wdHit(word) + "/2</div>";
    if (MEMO.full && MEMO.full.q) html += '<div class="cw-memo-cue">' + esc(MEMO.full.q.title || "") + "</div>";
    html += '<div class="cw-drill-word">' + esc(masked) +
      '<span class="cw-hint">' + word.length + " 个字母" + (it.cue ? " · " + esc(it.cue) : "") + "</span></div>";
    html += '<textarea id="wd-in" class="cw-text cw-drill-in" placeholder="只写这个词">' +
      (d.next ? esc(word) : "") + "</textarea>";
    if (d.next) {
      html += '<div class="cw-memo-res ' + (d.err ? "bad" : "ok") + '">' + (d.err
        ? "✗ 正确答案：<b>" + esc(word) + "</b> · 连对清零"
        : (wdHit(word) >= 2 ? "✓ 过了 · 连对 2 次" : "✓ 对了 · 再对一次就过")) + "</div>";
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="wd-next">' +
        (d.at + 1 >= d.items.length ? "看小结" : "下一个") + "</button></div>";
    } else {
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="wd-check">对一下</button>' +
        '<button class="mini" data-c="wd-skip">跳过这个</button></div>';
    }
    html += "</div></div>";
    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
    var ta = $("#wd-in");
    if (ta) {
      ta.focus();
      ta.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (d.next) wdNext(); else wdCheck();
        }
      });
    }
  }
  function renderMemoFull() {
    var F = MEMO.full, R = MEMO.fullRes, q = F.q;    var refS = sentencesOf(F.ref);
    var html = '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">全文默写<small>' + esc(q.title || "") + (F.mine ? " · 你的版本" : "") + " · 参考范文 " +
        wordCount(F.ref) + " 词 / " + refS.length + " 句</small></div>" +
      '<button class="mini" data-c="memo-end">结束</button>' +
      "</div>";
    html += '<div class="cw-memo-wrap cw-full">';
    html += '<div class="cw-full-p">' +
      '<div class="cw-memo-cat">中文提示（只有中文，按句给）</div>' +
      '<div class="cw-full-zh" id="cw-full-zh">' + esc(F.zh || "（这道题没抓到参考译文，只能凭题目要求写）") + "</div>" +
      (F.zh && F.zh.length > 220
        ? '<button class="mini cw-full-more" data-c="full-more">展开全文 / 收起</button>' : "") +
      (q.requirements && q.requirements.length
        ? '<div class="cw-hint" style="margin-top:8px">要求：' + q.requirements.map(esc).join("；") + "</div>" : "") +
      "</div>";
    html += '<textarea id="memo-full-in" class="cw-text cw-full-in" placeholder="凭中文提示写出整篇英文。允许少写一两句，会逐句标出来。">' +
      (R ? esc(R.user) : "") + "</textarea>";
    if (!R) {
      html += '<div class="cw-memo-a"><button class="mini primary" data-c="memo-full-check">提交校对</button>' +
        '<button class="mini" data-c="back">放弃</button></div>';
    } else {
      var pct = Math.round(R.coverage * 100);
      html += '<div class="cw-full-sum">' +
        '<div class="cw-kv"><span>句级覆盖</span><b>' + pct + "%</b></div>" +
        '<div class="cw-kv"><span>缺失</span><b>' + R.missing + " 句</b></div>" +
        '<div class="cw-kv"><span>有错</span><b>' + R.wrongSent + " 句</b></div>" +
        '<div class="cw-kv"><span>顺序</span><b>' + (R.inv ? "错位 " + R.inv + " 处" : "正常") + "</b></div>" +
        "</div>";
      html += '<div class="cw-full-rows">' + R.rows.map(function (row, i) {
        var kind = !row.ans ? "miss" : (row.chk && row.chk.ok ? "ok" : "bad");
        var label = !row.ans ? "缺这句" : (row.chk && row.chk.ok ? "对" : "有错");
        return '<div class="cw-full-row ' + kind + '">' +
          '<div class="cw-full-h"><b>' + (i + 1) + "</b><em>" + label + "</em>" +
            (row.at >= 0 ? '<span class="cw-hint">你写在第 ' + (row.at + 1) + " 句</span>" : "") + "</div>" +
          '<div class="cw-full-d">' + (row.ans
            ? row.chk.parts.map(function (p) {
                if (p.kind === "correct") return '<span class="same">' + esc(p.std) + "</span>";
                return '<span class="diff ' + p.kind + '"><s>' + esc(p.user || "∅") + "</s><b>" +
                  esc(p.std || "∅") + "</b></span>";
              }).join(" ")
            : '<span class="same">' + esc(row.ref) + "</span>") + "</div>" +
          '<div class="cw-full-r"><i>标准句</i>' + esc(row.ref) + "</div>" +
        "</div>";
      }).join("") + "</div>";
      if (R.extra) {
        html += '<div class="cw-hint">另外有 ' + R.extra + " 句没有对上范文里的任何一句（可能写偏或换了说法）。</div>";
      }
      html += '<div class="cw-memo-a"><button class="mini" data-c="memo-full-retry">再默一次</button>' +
        '<button class="mini" data-c="back">返回</button></div>';
    }
    html += "</div>";
    paint('<div class="cw-wrap cw-wrap-w">' + html + "</div>");
  }
  function evalFull(refText, userText) {
    var refS = sentencesOf(refText), ansS = sentencesOf(userText);
    var pr = pairSentences(refS, ansS);
    var rows = pr.pairs.map(function (p) {
      return { ref: p.ref, ans: p.ans, at: p.at, chk: p.ans ? checkAnswer(p.ref, p.ans, p.ref) : null };
    });
    var matched = rows.filter(function (x) { return x.ans; }).length;
    var wrongSent = rows.filter(function (x) { return x.chk && !x.chk.ok; }).length;
    /* 顺序错位：配上的句子序号不是递增，就算一处错位（§11.5 不因小范围调换判全错） */
    var seq = rows.filter(function (x) { return x.at >= 0; }).map(function (x) { return x.at; });
    var inv = 0;
    for (var i = 1; i < seq.length; i++) if (seq[i] < seq[i - 1]) inv++;
    return {
      user: userText, rows: rows, total: refS.length, matched: matched,
      coverage: refS.length ? matched / refS.length : 0,
      missing: refS.length - matched, wrongSent: wrongSent, inv: inv, extra: pr.extra.length
    };
  }
  function memoFullCheck() {
    if (!MEMO || MEMO.mode !== "full" || MEMO.gran !== "whole") return;
    var user = ($("#memo-full-in") || {}).value || "";
    MEMO.fullRes = evalFull(MEMO.full.ref, user);
    renderMemo();
  }

  /* ---- 历史 ---- */
  /* 摘要截断：按词边界截，末尾补省略号，别把单词切成半个 */
  function snip(t, n) {
    var s = String(t || "").replace(/\s+/g, " ").trim();
    if (s.length <= n) return s;
    var cut = s.slice(0, n);
    if (/[A-Za-z0-9]$/.test(cut)) {
      var sp = cut.lastIndexOf(" ");
      if (sp > n * 0.6) cut = cut.slice(0, sp);
    }
    return cut.replace(/[\s,;.:]+$/, "") + "…";
  }

  function renderHistory() {
    var all = load().attempts.filter(function (a) { return a.status === "submitted"; })
      .sort(function (x, y) { return (y.submittedAt || 0) - (x.submittedAt || 0); });
    var g = {};
    all.forEach(function (a) {
      var k = a.qid;
      (g[k] = g[k] || []).push(a);
    });
    var html = '';
    html += '<div class="cw-head">' +
      '<button class="mini" data-c="back">← 返回</button>' +
      '<div class="cw-title">历史作答<small>共 ' + all.length + " 次，同一题多次作答都会保留</small></div>" +
      '<button class="mini" data-c="back">去写新题</button>' +
      "</div>";
    if (!all.length) {
      html += '<div class="cw-wrap"><div class="empty">还没有交过卷。选一道真题开始写。</div></div>';
      paint(html);
      return;
    }
    html += '<div class="cw-wrap"><div class="cw-hist">';
    Object.keys(g).forEach(function (qid) {
      var q = qById(qid) || { title: qid };
      html += '<div class="cw-hist-g"><div class="cw-hist-h">' + esc(q.title) + ' <span class="dim">' + g[qid].length + " 次</span></div>";
      g[qid].forEach(function (a, i) {
        html += '<button class="cw-hist-i" data-c="view" data-id="' + esc(a.id) + '">' +
          '<span class="cw-hist-n">' + (g[qid].length - i) + "</span>" +
          '<span class="cw-hist-w">' + (a.wc || wordCount(a.text)) + " 词</span>" +
          '<span class="cw-hist-u">' + humanMs(a.elapsed || 0) + "</span>" +
          (a.over ? '<span class="cw-over">超时</span>' : "") +
          '<span class="cw-hist-t">' + fmtTime(a.submittedAt) + "</span>" +
          '<span class="cw-hist-x">' + esc(snip(a.text, 60)) + "</span>" +
          "</button>";
      });
      html += "</div>";
    });
    html += "</div></div>";
    paint(html);
  }

  /* ---- R7：提示词中心（弹层） ---- */
  var PV_KIND = "grade";
  function downloadText(name, text) {
    try {
      var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 600);
    } catch (e) { toast("导出失败：" + (e && e.message || e)); }
  }
  function promptView(kind) {
    if (kind) PV_KIND = kind;
    var name = (P_KINDS.filter(function (x) { return x[0] === PV_KIND; })[0] || [])[1] || PV_KIND;
    var own = povr()[PV_KIND];
    var text = promptOf(PV_KIND);
    var miss = promptCheck(PV_KIND, text);
    var html = '<div class="cw-sheet cw-pv">' +
      '<div class="cw-sheet-t">提示词中心<span class="cw-hint">改本机的；下一批批改立即生效</span></div>' +
      '<div class="cw-pv-tabs">' + P_KINDS.map(function (k) {
        return '<button class="cw-pv-tab' + (PV_KIND === k[0] ? " on" : "") + '" data-c="pv-tab" data-k="' + k[0] + '">' + k[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="cw-sheet-b">' +
        '<div class="cw-pv-meta">当前 <b>' + esc(name) + "</b> · 版本 <b>" + esc(promptVer(PV_KIND)) + "</b> · " +
          (own ? '<span class="cw-sev rev">你改过</span>' + (own.at ? " " + fmtTime(own.at) : "") : '<span class="cw-sev">内置</span>') +
          " · " + text.length + " 字符</div>" +
        '<textarea id="pv-text" class="cw-pv-in" spellcheck="false">' + esc(text) + "</textarea>" +
        (miss.length ? '<div class="cw-pv-bad">保存会被拦下：' + esc(miss.join("；")) + "</div>"
          : '<div class="cw-hint">可以直接改，也可以导出去让 ChatGPT 改完再粘回来。</div>') +
      "</div>" +
      '<div class="cw-sheet-f">' +
        '<button class="mini" data-c="pv-reset">恢复内置</button>' +
        '<button class="mini" data-c="pv-export">导出</button>' +
        '<button class="mini" data-c="pv-import">导入</button>' +
        '<button class="mini primary" data-c="pv-save">保存</button>' +
        '<button class="mini" data-c="sheet-close">关闭</button>' +
      "</div></div>";
    sheet(html, "cw-wide");
  }
  function pvImport() {
    var d = document.createElement("div");
    d.className = "cw-sheet";
    d.innerHTML = '<div class="cw-sheet-t">粘贴提示词</div>' +
      '<div class="cw-sheet-b"><div class="cw-hint">把 ChatGPT 改好的整份提示词粘进来，保存时会做同样的硬校验。</div>' +
      '<textarea id="pv-in-text" class="cw-pv-in" rows="12" placeholder="粘贴整份提示词…"></textarea></div>' +
      '<div class="cw-sheet-f"><button class="mini" data-c="pv-import-cancel">取消</button>' +
      '<button class="mini primary" data-c="pv-import-ok">校验并保存</button></div>';
    sheet(d.innerHTML);
  }
  function pvSave(fromImport) {
    var el2 = fromImport ? $("#pv-in-text") : $("#pv-text");
    var text = el2 ? el2.value : "";
    var miss = promptCheck(PV_KIND, text);
    if (miss.length) {
      toast("没保存：" + miss.join("；"));
      var bad = $("#pv-text") ? null : $(".cw-pv-bad");
      if (bad) bad.textContent = "保存会被拦下：" + miss.join("；");
      return;
    }
    promptSet(PV_KIND, text, "");
    if (VIEW === "tpl") renderTpl();
    promptView(PV_KIND);
    toast("已保存：" + promptVer(PV_KIND));
  }

  /* ---- 占位：积累 / 更多 ---- */
  function moreSheet() {
    ensureTemplates();
    var c = load();
    var errN = (c.errors || []).length, impN = (c.improvements || []).length, vocN = (c.vocab || []).length;
    var tplN = (c.templates || []).length;
    var pendN = (c.templates || []).filter(function (t) { return t.status === "pending"; }).length;
    var html = '<div class="cw-sheet">' +
      '<div class="cw-sheet-t">积累与复习</div>' +
      '<div class="cw-sheet-b">' +
        '<div class="cw-hint" style="margin-bottom:10px">四本账各收各的：错题本只收语法/拼写/搭配，表达偏好与同义替换不进；内容改进本收漏任务、偏题、凑字数；模板库收可复用的句段；词汇本收单词和固定搭配。</div>' +
        '<button class="cw-book-b" data-c="tpl"><b>模板库</b><i>' + tplN + " 条" + (pendN ? " · " + pendN + " 待校对" : "") + "</i></button>" +
        '<button class="cw-book-b" data-c="err"><b>错题本</b><i>' + (errN ? errN + " 条" : "空") + "</i></button>" +
        '<button class="cw-book-b" data-c="imp"><b>内容改进本</b><i>' + (impN ? impN + " 条" : "空") + "</i></button>" +
        '<button class="cw-book-b" data-c="vocab"><b>词汇短语本</b><i>' + (vocN ? vocN + " 条" : "空") + "</i></button>" +
        '<button class="cw-book-b" data-c="prompt-open"><b>提示词</b><i>批改 / 复核 / 校验 / 默写 · 可改可导出</i></button>' +
        '<div class="cw-todo" style="margin-top:12px">已存作答 ' + c.attempts.length + " 次。默写模式：模板（A）· 错题（B）· 单词短语（C）· 积累句（D）· 全文（E）都能用；批改不满意可以把 ChatGPT 的 JSON 粘回来导入。</div>" +
      "</div>" +
      '<div class="cw-sheet-f"><button class="mini" data-c="sheet-close">关闭</button></div>' +
    "</div>";
    sheet(html);
  }
  function sheet(inner, wrapCls) {
    var box = $(".cw-mask");
    if (!box) {
      box = document.createElement("div");
      box.className = "cw-mask";
      el().appendChild(box);
    }
    box.innerHTML = '<div class="cw-sheet-wrap' + (wrapCls ? " " + wrapCls : "") + '">' + inner + "</div>";
    box.hidden = false;
    box.onclick = function (e) { if (e.target === box) closeSheet(); };
  }
  function closeSheet() {
    var box = $(".cw-mask");
    if (box) { box.hidden = true; box.innerHTML = ""; }
    /* 弹层里改过模板（删/恢复候选）→ 关掉时把列表刷一遍，别留着旧候选 */
    if (SHEET_DIRTY) {
      SHEET_DIRTY = 0;
      if (VIEW === "tpl") { renderTpl(); return; }
    }
  }

  /* 可点一下的提示（误触回列表后「回到批改报告」用这个，比确认框轻） */
  function toastAction(msg, label, fn) {
    var t = $("#cw-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "cw-toast";
      document.body.appendChild(t);
    }
    clearTimeout(toastT);
    t.innerHTML = '<span>' + esc(msg) + '</span><button type="button">' + esc(label) + "</button>";
    t.classList.add("on", "act");
    t.onclick = function (e) {
      if (e.target && e.target.tagName === "BUTTON") {
        t.classList.remove("on");
        t.onclick = null;
        fn();
      }
    };
    toastT = setTimeout(function () {
      t.classList.remove("on");
      t.onclick = null;
    }, 4000);
  }

  function toast(msg) {
    var t = $("#cw-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "cw-toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.remove("act");
    t.onclick = null;
    t.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }

  function renderHeaderBadge() {
    var b = $("#comp-badge");
    if (!b) return;
    var n = load().attempts.filter(function (a) { return a.status === "draft" && (a.text || "").trim(); }).length;
    b.textContent = n ? n : "";
    b.style.display = n ? "" : "none";
  }

  /* ---------------- 事件 ---------------- */
  /* 取一个词所在的那句话当语境，词卡里会显示在释义下面 */
  function sentCtx(text, word) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    var i = t.toLowerCase().indexOf(String(word || "").toLowerCase());
    if (i < 0) return t.slice(0, 150);
    var a = t.lastIndexOf(".", i);
    a = a < 0 ? 0 : a + 1;
    var b = t.indexOf(".", i + word.length);
    if (b < 0) b = Math.min(t.length, i + 130);
    return t.slice(a, b + 1).trim().slice(0, 200);
  }

  /* 作文订正时查单词：双击英文词 → 复用阅读模块的全词库（5528 考研词）+ AI 兜底。
     作文里的红笔标记会打断文字，用选区取词最稳。 */
  document.addEventListener("dblclick", function (e) {
    var box = el();
    if (!box || box.hidden) return;
    if (e.target.closest && e.target.closest("input,textarea,select,#cw-cat,.cw-cat")) return;
    var word = "";
    try {
      var s = window.getSelection();
      word = s ? String(s.toString() || "").trim() : "";
    } catch (err) {}
    if (!/^[A-Za-z][A-Za-z'\-]{1,}$/.test(word)) return;
    var host = e.target.closest ? e.target.closest(".cw-essay,.cw-dir,.cw-tpl-en,.cw-memo-std,.cw-memo-cue,.cw-full-d,.cw-full-zh,.cw-obi,.cw-bi-t") : null;
    if (!host) return;
    if (!window.KY || !KY.dict) { toast("查词模块没加载"); return; }
    e.preventDefault();
    KY.dict.pop({ text: word, ctx: sentCtx(host.textContent, word) }, e.clientX, e.clientY, host, { top: true });
  });

  /* 点对齐键/题目开关时别让输入框失焦：桌面丢光标、手机收键盘 */
  document.addEventListener("mousedown", function (e) {
    var b = e.target.closest ? e.target.closest(".cw-aln-b,.cw-fold") : null;
    if (b && el() && !el().hidden) e.preventDefault();
  });

  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-c]") : null;
    if (!t || !el() || el().hidden) return;
    var c = t.dataset.c, v = t.dataset.v;
    if (c === "close") { close(); return; }
    if (c === "back") {
      stopTick();
      var wasMemo = VIEW === "memo";
      var memoFrom = (MEMO && MEMO.from) || "tpl";
      var prev = popNav();
      for (var guard = 0; prev && prev.v === VIEW && guard < 3; guard++) prev = popNav();
      if (wasMemo) MEMO = null;
      if (prev && prev.v) {
        if (prev.v === "attempt") {
          var pa = prev.aid ? load().attempts.filter(function (a) { return a.id === prev.aid; })[0] : SHOW;
          if (pa) { SHOW = pa; VIEW = "attempt"; C.ui.lastView = "attempt"; C.ui.lastAttemptId = pa.id; save(); render(); return; }
        } else if (prev.v === "write") {
          var pw = prev.aid ? load().attempts.filter(function (a) { return a.id === prev.aid; })[0] : null;
          if (pw) { CUR = pw; VIEW = "write"; C.ui.lastView = "write"; save(); render(); return; }
        } else {
          VIEW = prev.v; C.ui.lastView = VIEW; save(); render(); return;
        }
      }
      /* 栈空：沿用原来的兜底语义 */
      if (wasMemo) {
        VIEW = memoFrom === "attempt" ? "list" : memoFrom;
        C.ui.lastView = VIEW; save(); render(); return;
      }
      if (VIEW === "attempt" && SHOW) {
        var backId = SHOW.id;
        C.ui.lastAttemptId = backId;
        VIEW = "list"; C.ui.lastView = "list"; save(); render();
        toastAction("已回到列表", "回到批改报告", function () {
          var a = load().attempts.filter(function (x) { return x.id === backId; })[0];
          if (a) { SHOW = a; VIEW = "attempt"; C.ui.lastView = "attempt"; render(); }
        });
        return;
      }
      VIEW = "list"; C.ui.lastView = "list"; save(); render(); return;
    }
    if (c === "type") { FIL.type = v; render(); return; }
    if (c === "year") { FIL.year = v; render(); return; }
    if (c === "done") { FIL.done = v; render(); return; }
    if (c === "pick") { pickQuestion(t.dataset.qid); return; }
    if (c === "history") { navTo("history"); render(); return; }
    if (c === "resume") {
      var ra = load().attempts.filter(function (a) { return a.id === t.dataset.id; })[0];
      if (!ra) { toast("这次作答找不到了"); return; }
      SHOW = ra; navTo("attempt"); C.ui.lastAttemptId = ra.id; save(); render(); return;
    }
    if (c === "view") { SHOW = load().attempts.filter(function (a) { return a.id === t.dataset.id; })[0] || null; navTo("attempt"); render(); return; }
    if (c === "again") { pickQuestion(t.dataset.qid); return; }
    if (c === "del") {
      if (!confirm("删除这次作答？删了就找不回来。")) return;
      C.attempts = C.attempts.filter(function (a) { return a.id !== t.dataset.id; });
      save();
      VIEW = "history";
      render();
      return;
    }
    if (c === "startpause") { toggleTimer(); return; }
    if (c === "reset") { resetTimer(); return; }
    if (c === "es-ok") { editApply(); return; }
    if (c === "err-edit") {
      var ea = attemptById(t.dataset.id);
      var ce = ea && ea.grade && (ea.grade.corrections || []).filter(function (x) { return x.id === t.dataset.eid; })[0];
      if (!ce) { toast("这条找不到了"); return; }
      editSheet("改这条错误", [
        { label: "错在哪（类型）", value: ce.error_type || "grammar",
          sel: Object.keys(ERR_TYPES).map(function (k) { return [k, TY_LABEL[k] || k]; }) },
        { label: "原句（你写的片段）", value: ce.original || "", rows: 2 },
        { label: "改法（英文，留空表示删除）", value: ce.corrected, rows: 2 },
        { label: "中文解释", value: ce.explanation_zh || "", rows: 3 }
      ], function (vv) {
        ce.editedFrom = ce.editedFrom || {
          error_type: ce.error_type, original: ce.original,
          corrected: ce.corrected, explanation_zh: ce.explanation_zh || ""
        };
        if (ERR_TYPES[vv[0]]) ce.error_type = vv[0];
        ce.original = String(vv[1] || "").trim();
        ce.corrected = String(vv[2] || "").trim();
        ce.explanation_zh = String(vv[3] || "").trim();
        ce.editedAt = Date.now();
        ea.updatedAt = Date.now();
        ea.rev = (ea.rev || 1) + 1;
        save();
        renderAttempt();
        toast("已保存，这条标为「人工改」");
      });
      return;
    }
    if (c === "essay-edit") {
      var aa = attemptById(t.dataset.id);
      var res = aa && aa.grade && aa.grade.result;
      var ek = t.dataset.k;
      if (!res) return;
      var cur = res[ek + "_user"] != null ? res[ek + "_user"] : (res[ek] || "");
      editSheet("编辑范文（保留分段）", [{ label: "正文", value: cur, rows: 14 }], function (vv) {
        res[ek + "_user"] = String(vv[0] || "");
        res[ek + "_editedAt"] = Date.now();
        aa.updatedAt = Date.now();
        aa.rev = (aa.rev || 1) + 1;
        save();
        renderAttempt();
        toast("已保存你的版本（AI 原文还在）");
      });
      return;
    }
    if (c === "essay-reset") {
      var ab = attemptById(t.dataset.id);
      if (ab && ab.grade && ab.grade.result) {
        delete ab.grade.result[t.dataset.k + "_user"];
        delete ab.grade.result[t.dataset.k + "_editedAt"];
        ab.rev = (ab.rev || 1) + 1;
        save();
        renderAttempt();
        toast("已恢复 AI 原文");
      }
      return;
    }
    if (c === "clock-cfg") { clockCfg(); return; }
    if (c === "calib") { calibClock(); return; }
    if (c === "cal-ok") { calibApply(); return; }
    if (c === "indent") { indentParagraphs(); return; }
    if (c === "save") { save(); toast("已保存"); return; }
    if (c === "fold") { setFold(!el().classList.contains("w-fold")); return; }
    if (c === "fig-note") { C.ui.figNote = C.ui.figNote ? 0 : 1; save(); renderWrite(); return; }
    if (c === "aln-l") { if (!alignLine("left")) toast("光标先放到要摆的那一行"); return; }
    if (c === "aln-c") { if (!alignLine("center")) toast("光标先放到要摆的那一行"); return; }
    if (c === "aln-r") { if (!alignLine("right")) toast("光标先放到要摆的那一行"); return; }
    if (c === "submit") { submit(); return; }
    if (c === "more") { moreSheet(); return; }
    if (c === "tpl") { navTo("tpl"); render(); return; }
    if (c === "tpl-scope") { TFIL.scope = v; renderTpl(); return; }
    if (c === "tpl-old") { C.ui.hideOld = showOld() ? 1 : 0; save(); renderTpl(); return; }
    if (c === "tpl-old-peek") { oldPeek(t.dataset.id); return; }
    if (c === "tpl-crumb") {
      var gEl = t.closest(".cw-tpl-g");
      if (gEl) gEl.classList.toggle("show-full");
      return;
    }
    if (c === "tpl-cat") { TFIL.cat = v || ""; renderTpl(); return; }
    if (c === "tpl-new") {
      var preCat = t.dataset.cat;
      tplEdit(null, preCat ? { category_path: preCat.split(" / ") } : null);
      return;
    }
    if (c === "tpl-up") { tplMove(t.dataset.id, -1); return; }
    if (c === "tpl-dn") { tplMove(t.dataset.id, 1); return; }
    if (c === "var-open") { varSheet(t.dataset.id); return; }
    if (c === "var-pick") { tplPickVar(t.dataset.id, +t.dataset.i, "user"); return; }
    if (c === "var-del") { varDel(t.dataset.id, t.dataset.i); return; }
    if (c === "var-undo") { varUndo(t.dataset.id); return; }
    if (c === "var-reset") { varReset(t.dataset.id); return; }
    if (c === "var-add") { varAdd(t.dataset.id); return; }
    if (c === "var-ds") { varDs(t.dataset.id); return; }
    if (c === "prompt-open") { promptView(t.dataset.k || "grade"); return; }
    if (c === "pv-tab") { promptView(t.dataset.k); return; }
    if (c === "pv-save") { pvSave(false); return; }
    if (c === "pv-reset") {
      promptReset(PV_KIND);
      promptView(PV_KIND);
      toast("已恢复内置");
      return;
    }
    if (c === "pv-export") {
      var kk = PV_KIND;
      var nm = (P_KINDS.filter(function (x) { return x[0] === kk; })[0] || [])[1] || kk;
      downloadText("作文提示词_" + nm + "_" + promptVer(kk) + ".txt", promptOf(kk));
      return;
    }
    if (c === "pv-import") { pvImport(); return; }
    if (c === "pv-import-cancel") { promptView(PV_KIND); return; }
    if (c === "pv-import-ok") { pvSave(true); return; }
    if (c === "tree-open") { C.ui.tplTreeOpen = true; save(); renderTpl(); return; }
    if (c === "tree-close") { C.ui.tplTreeOpen = false; save(); renderTpl(); return; }
    if (c === "tree-fold") {
      var fk = t.dataset.path;
      C.ui.tplOpen = C.ui.tplOpen || {};
      C.ui.tplOpen[fk] = C.ui.tplOpen[fk] ? 0 : 1;
      save();
      renderTpl();
      return;
    }
    if (c === "tree-sel") { toggleCat(t.dataset.path); renderTpl(); return; }
    if (c === "tree-sel-all") {
      var leaves = catAllPaths(tplTree()).filter(function (x) { return x.leaf; })
        .map(function (x) { return x.path.join(" / "); });
      setCats(leaves);
      renderTpl();
      return;
    }
    if (c === "tree-sel-none") { setCats([]); renderTpl(); return; }
    if (c === "tree-menu") { treeMenu(t.dataset.path); return; }
    if (c === "cat-op") { catOpSheet(t.dataset.path, t.dataset.op); return; }
    if (c === "cat-op-do") { catOpDo(t.dataset.path, t.dataset.op); return; }
    if (c === "memo-limit") { C.ui.memoLimit = +t.dataset.v; save(); renderTpl(); return; }
    if (c === "memo-sel-clear") { setCats([]); renderTpl(); return; }
    if (c === "memo-sel-start") { startMemo("all", "", catsSel()); return; }
    if (c === "tree-go") {
      var gk = t.dataset.path;
      C.ui.tplCur = gk;
      renderTpl();
      var hitOk = tplScrollTo(gk);
      if (!hitOk) console.warn("tree-go: 没有找到分组 " + gk);
      return;
    }
    if (c === "tpl-edit") { tplEdit(t.dataset.id); return; }
    if (c === "tpl-save") { tplSave(t.dataset.id || ""); return; }
    if (c === "tpl-ok" || c === "tpl-unok") {
      var tt = tplOf(t.dataset.id);
      if (tt) {
        tt.status = c === "tpl-ok" ? "verified" : "pending";
        if (c === "tpl-ok") { tt.verify = { by: "user", at: Date.now(), reason: "手动确认" }; }
        tt.updatedAt = Date.now(); tt.rev = (tt.rev || 1) + 1;
        save(); renderTpl();
        toast(tt.status === "verified" ? "已确认，可用于默写" : "已退回待校对");
      }
      return;
    }
    if (c === "tpl-rollback") {
      var tr = tplOf(t.dataset.id);
      if (tr && tr.englishBeforeFix && tr.englishBeforeFix.length) {
        var last = tr.englishBeforeFix.pop();
        tr.english = last.en;
        tr.updatedAt = Date.now(); tr.rev = (tr.rev || 1) + 1;
        save(); renderTpl(); toast("已用回原句");
      }
      return;
    }
    if (c === "cat-open") { openCatPicker(); return; }
    if (c === "cat-close") { closeCatPicker(); return; }
    if (c === "cat-into") { PICK.path.push(t.dataset.name); PICK.q = ""; paintCat(); return; }
    if (c === "cat-go") { PICK.path = PICK.path.slice(0, parseInt(t.dataset.i, 10) || 0); PICK.q = ""; paintCat(); return; }
    if (c === "cat-set") { PICK.path = String(t.dataset.path || "").split("/").filter(Boolean); catApply(); return; }
    if (c === "cat-ok") { catApply(); return; }
    if (c === "cat-new") { PICK.newMode = true; paintCat(); var ni = $("#cat-new-in"); if (ni) ni.focus(); return; }
    if (c === "cat-new-cancel") { PICK.newMode = false; paintCat(); return; }
    if (c === "cat-new-ok") {
      var nm = (($("#cat-new-in") && $("#cat-new-in").value) || "").trim();
      if (!nm) { toast("先写个分类名"); return; }
      if (nm.indexOf("/") >= 0) { toast("分类名里不要带 /"); return; }
      PICK.path.push(nm); PICK.newMode = false; catApply(); return;
    }
    if (c === "verify-open") { verifySheet(); return; }
    if (c === "tpl-export") { exportPendingMd("pending"); return; }
    if (c === "tpl-pack") { packTemplatesMd(); return; }
    if (c === "tpl-verify") { closeSheet(); runVerify(t.dataset.v || "pending"); return; }
    if (c === "tpl-verify-stop") {
      if (TPL_VER && TPL_VER.running) { TPL_VER.running = false; toast("已停止，已判的已保存"); }
      else closeSheet();
      return;
    }
    if (c === "tpl-del") {
      if (!confirm("删除这条模板？")) return;
      var cc = load();
      var delId = t.dataset.id;
      cc.templates = cc.templates.filter(function (x) { return x.id !== delId; });
      /* 导入的条目记住被删，题库升级时不再补回来 */
      if (/^t_\d+$/.test(delId)) {
        cc.tplDropped = cc.tplDropped || [];
        if (cc.tplDropped.indexOf(delId) < 0) cc.tplDropped.push(delId);
      }
      save(); renderTpl(); return;
    }
    if (c === "memo-start") { startMemo("all"); return; }
    if (c === "memo-mine") { startMemo("mine"); return; }
    if (c === "memo-cat") { startMemo("all", "", t.dataset.cat || ""); return; }
    if (c === "memo-full") { fullChooser(t.dataset.qid); return; }
    if (c === "full-gran") { C.ui.fullGran = v; save(); closeSheet(); startFull(t.dataset.qid, v); return; }
    if (c === "essay-open") { essaySheet(t.dataset.qid); return; }
    /* R9 弹层（名字统一带 esheet-，别和批改报告里的 essay-edit/essay-reset 撞） */
    if (c === "esheet-edit") { essayEdit(); return; }
    if (c === "esheet-add") {
      essayCollect(); ESS.en.push(""); ESS.zh.push(""); paintEssaySheet({ mine: true }); return;
    }
    if (c === "esheet-del") {
      essayCollect();
      var edi = +t.dataset.i;
      if (ESS.en.length <= 1) { toast("至少留一段"); return; }
      ESS.en.splice(edi, 1); if (ESS.zh.length > edi) ESS.zh.splice(edi, 1);
      paintEssaySheet({ mine: true }); return;
    }
    if (c === "esheet-up" || c === "esheet-dn") {
      essayCollect();
      var ei = +t.dataset.i, ej = ei + (c === "esheet-up" ? -1 : 1);
      if (ej < 0 || ej >= ESS.en.length) return;
      var tmpEn = ESS.en[ei]; ESS.en[ei] = ESS.en[ej]; ESS.en[ej] = tmpEn;
      var tz1 = ESS.zh[ei], tz2 = ESS.zh[ej];
      ESS.zh[ei] = tz2; ESS.zh[ej] = tz1;
      paintEssaySheet({ mine: true }); return;
    }
    if (c === "esheet-save") { essaySave(); return; }
    if (c === "esheet-cancel") { essayReload(); return; }
    if (c === "esheet-restore") {
      restoreEssay(ESS.qid);
      essayReload();
      SHEET_DIRTY = 1;
      toast("已恢复题库原文");
      return;
    }
    if (c === "esheet-memo") { var eq = ESS.qid; closeSheet(); setTimeout(function () { fullChooser(eq); }, 30); return; }
    if (c === "memo-seg-check") { memoSegCheck(); return; }
    if (c === "memo-seg-prev") { memoSegMove(-1); return; }
    if (c === "memo-seg-next") { memoSegMove(1); return; }
    if (c === "memo-seg-retry") { memoSegRetry(); return; }
    if (c === "memo-seg-sum") { memoSegSummary(); return; }
    if (c === "memo-seg-peek") {
      if (MEMO) { MEMO.segPeek = MEMO.segPeek ? 0 : 1; renderMemo(); }
      return;
    }
    if (c === "seg-peek-s") { segPeekToggle(+t.dataset.s); return; }
    if (c === "seg-peek-all") { segPeekAll(); return; }
    if (c === "word-add") { wordAdd(t.dataset.w); return; }
    if (c === "word-open") { wordPoolSheet(+t.dataset.i); return; }
    if (c === "word-tog") { wordTog(+t.dataset.k); return; }
    if (c === "word-start") { wordStart(+t.dataset.i); return; }
    if (c === "wd-check") { wdCheck(); return; }
    if (c === "wd-next") { wdNext(); return; }
    if (c === "wd-skip") { wdSkip(); return; }
    if (c === "wd-again") {
      if (MEMO && MEMO.wd) {
        MEMO.wd.items = MEMO.wd.items.filter(function (x) { return (MEMO.wd.hit[poolKeyOf(x.w)] || 0) < 2; });
        MEMO.wd.at = 0; MEMO.wd.next = false; MEMO.wd.err = false;
        renderMemo();
      }
      return;
    }
    if (c === "wd-back") { if (MEMO) { MEMO.wd = null; renderMemo(); } return; }
    if (c === "full-zh") { C.ui.hideZh = C.ui.hideZh ? 0 : 1; save(); renderMemo(); return; }
    if (c === "memo-full-check") { memoFullCheck(); return; }
    if (c === "memo-full-retry") { MEMO.fullRes = null; renderMemo(); return; }
    if (c === "memo-one") { startMemo("all", t.dataset.id); return; }
    if (c === "memo-mode") { startMemo(v); return; }
    if (c === "memo-check") { memoCheck(false); return; }
    if (c === "memo-clear") { memoClear(); return; }
    if (c === "memo-mis") { if (MEMO) { MEMO.misOpen = MEMO.misOpen ? 0 : 1; renderMemo(); } return; }
    if (c === "memo-drill-open") { if (MEMO) { MEMO.drillOpen = MEMO.drillOpen ? 0 : 1; renderMemo(); } return; }
    if (c === "memo-ex") {
      if (!MEMO) return;
      MEMO.exMore = MEMO.exMore || {};
      var exi = t.dataset.i;
      MEMO.exMore[exi] = MEMO.exMore[exi] ? 0 : 1;
      renderMemo();
      return;
    }
    if (c === "memo-hl") {
      var hi = t.dataset.hl;
      $$('#comp .cw-memo [data-hl="' + hi + '"]').forEach(function (x) { x.classList.toggle("hl"); });
      return;
    }
    if (c === "memo-peek") { memoPeek(); return; }
    if (c === "memo-retry") { memoRetry(); return; }
    if (c === "memo-drill") { drillStart(); return; }
    if (c === "drill-tog") {
      var dk = t.dataset.k;
      if (MEMO && MEMO.drill) {
        MEMO.drill.pick[dk] = MEMO.drill.pick[dk] ? 0 : 1;
        renderMemo();
      }
      return;
    }
    if (c === "drill-check") { drillCheck(); return; }
    if (c === "drill-next") { drillNext(); return; }
    if (c === "drill-skip") {
      if (MEMO && MEMO.drill) { MEMO.drill.err = true; MEMO.drill.next = true; renderMemo(); }
      return;
    }
    if (c === "memo-ai") { memoAiCheck(); return; }
    if (c === "memo-override") { memoCheck(true); return; }
    if (c === "memo-show") {
      if (MEMO && MEMO.cur) { MEMO.checked = { parts: cmpTokens(MEMO.cur.english, "").parts, bad: 0, ok: false, user: "" }; renderMemo(); }
      return;
    }
    if (c === "memo-next") { memoNext(); return; }
    if (c === "memo-skip") { memoNext(); return; }
    if (c === "memo-end") {
      var back2 = (MEMO && MEMO.from) || "tpl";
      if (back2 === "attempt" && !SHOW) back2 = "list";
      MEMO = null; VIEW = back2; render(); return;
    }
    if (c === "memo-again") { startMemo(MEMO ? MEMO.mode : "all"); return; }
    if (c === "sheet-close") { closeSheet(); return; }
    if (c === "gpt-open") {
      var ga = load().attempts.filter(function (x) { return x.id === t.dataset.id; })[0];
      if (ga) gptSheet(ga);
      return;
    }
    if (c === "gpt-parse") {
      var gp = load().attempts.filter(function (x) { return x.id === t.dataset.id; })[0];
      if (gp) gptParse(gp);
      return;
    }
    if (c === "gpt-back") { if (GPT && GPT.a) gptSheet(GPT.a); return; }
    if (c === "gpt-apply") { gptApply(); return; }
    if (c === "full-more") {
      var zh = $("#cw-full-zh");
      if (zh) zh.classList.toggle("open");
      return;
    }
    /* 四本账 */
    if (c === "err") { navTo("err"); render(); return; }
    if (c === "imp") { navTo("imp"); render(); return; }
    if (c === "vocab") { navTo("vocab"); render(); return; }
    if (c === "eb-type") { EB_FIL.type = v; renderErr(); return; }
    if (c === "ib-kind") { IB_FIL.kind = v; renderImp(); return; }
    if (c === "eb-del" || c === "ib-del" || c === "vb-del") {
      dropFrom(c === "eb-del" ? "errors" : c === "ib-del" ? "improvements" : "vocab", t.dataset.id);
      render();
      return;
    }
    if (c === "imp-add") {
      var GA = SHOW && SHOW.grade, RA = (GA && GA.result) || {};
      var CR = RA.content_review || {};
      var kind = t.dataset.kind;
      var x = null;
      if (kind === "requirement") {
        var reqI = +t.dataset.i || 0;
        x = (CR.requirements || [])[reqI - 1] || null;
        if (x) {
          addImprovement({
            kind: "requirement", text: x.problem || x.requirement,
            suggestion: x.suggestion || "", reqIndex: reqI,
            source: SHOW.qid, attemptId: SHOW.id
          });
        }
      } else {
        var arr = CR[kind === "missing" ? "missing_points" : kind === "off_topic" ? "off_topic_points" : "redundant_points"] || [];
        x = arr[+t.dataset.i];
        if (x != null) {
          addImprovement({
            kind: kind, text: typeof x === "string" ? x : (x.text || JSON.stringify(x)),
            source: SHOW.qid, attemptId: SHOW.id
          });
        }
      }
      if (x) { toast("已收进内容改进本"); renderAttempt(); }
      return;
    }
    if (c === "vocab-add") {
      var V = (((SHOW || {}).grade || {}).result || {}).vocabulary_candidates || [];
      var vv = V[+t.dataset.i];
      if (vv) {
        addVocab({ english: vv.english, chinese: vv.chinese, example: vv.example, tags: vv.tags,
          source: SHOW.qid, attemptId: SHOW.id });
        toast("已收进词汇本");
        renderAttempt();
      }
      return;
    }
    if (c === "cand-to-tpl") {
      var CAND = (((SHOW || {}).grade || {}).result || {}).template_candidates || [];
      var cd = CAND[+t.dataset.i];
      if (cd) tplEdit(null, {
        english: cd.english, cue_zh: cd.cue_zh || cd.translation_zh || "",
        category_path: cd.category_path || [], usage_notes: cd.usage_notes || "",
        needCat: true, from: "报告里的可积累句子"
      });
      return;
    }
    if (c === "err-to-tpl") {
      var E = ((SHOW || {}).grade || {}).corrections || [];
      var ee = E.filter(function (x) { return x.id === t.dataset.eid; })[0];
      if (ee) tplEdit(null, {
        english: ee.corrected, cue_zh: ee.original + " → 更地道的写法",
        category_path: ["大作文", "表达升级"], needCat: true, from: "报告里的表达优化"
      });
      return;
    }
    if (c === "sel-to-tpl") { selToTpl(); return; }
    if (c === "grade") {
      var target = load().attempts.filter(function (x) { return x.id === t.dataset.id; })[0];
      if (target) gradeAttempt(target, t.dataset.force === "1");
      return;
    }
    if (c === "err-take") { takeError(SHOW, t.dataset.eid); return; }
    if (c === "err-skip") { skipError(SHOW, t.dataset.eid); return; }
    if (c === "copy-gpt") {
      var at2 = load().attempts.filter(function (x) { return x.id === t.dataset.id; })[0];
      if (at2) copyText(gptMaterial(at2));
      return;
    }
    if (c === "err") {
      /* 点正文里的红标 → 滚到对应条目并闪一下；点条目本身则展开/收起 */
      var box = t.closest(".cw-err");
      if (box) { box.classList.toggle("open"); return; }
      var item = $('.cw-err[data-id="' + t.dataset.id + '"]');
      if (item) {
        item.classList.add("open", "flash");
        item.scrollIntoView({ block: "center", behavior: "smooth" });
        setTimeout(function () { item.classList.remove("flash"); }, 1200);
      }
      return;
    }
  });

  /* R3：默写页的键盘分发（只在默写视图生效，且不抢打字）
   * 输入框聚焦时：单键 / Enter 一律当字符，只有带 Ctrl/Alt 的组合和 "?" 才算快捷键。 */
  document.addEventListener("keydown", function (e) {
    if (!MEMO || VIEW !== "memo") return;
    var box = el();
    if (!box || box.hidden) return;
    var tag = e.target && e.target.tagName;
    var typing = tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT";
    var act = memoKeyAct(e);
    /* 老习惯兜底：Alt+P 也能偷看（默认键位改掉了也照样能用） */
    if (!act && e.altKey && String(e.key || "").toLowerCase() === "p") act = "memo.peek";
    if (!act) return;
    if (MEMO.wd) {
      /* 单词专练：Enter 提交/下一个（输入框里自己也会处理，这里兜没聚焦时） */
      if (act === "memo.submit" || act === "memo.next") {
        e.preventDefault();
        if (MEMO.wd.next) wdNext(); else wdCheck();
      }
      return;
    }
    if (MEMO.mode === "full") {
      if (MEMO.gran !== "whole") {
        if (act === "memo.submit") { e.preventDefault(); memoSegCheck(); return; }
        if (act === "memo.retry") { e.preventDefault(); memoSegRetry(); return; }
        if (act === "memo.clear") {
          e.preventDefault();
          var si = $("#memo-seg-in");
          if (si) si.value = "";
          if (MEMO && MEMO.fs) MEMO.fs.drafts[MEMO.fs.i] = "";
          return;
        }
        if (act === "memo.peek") { e.preventDefault(); MEMO.segPeek = MEMO.segPeek ? 0 : 1; renderMemo(); return; }
        return;
      }
      if (act === "memo.submit" && !MEMO.fullRes) { e.preventDefault(); memoFullCheck(); return; }
      if (act === "memo.retry" && MEMO.fullRes) { e.preventDefault(); MEMO.fullRes = null; renderMemo(); return; }
      if (act === "memo.clear") {
        e.preventDefault();
        var fi = $("#memo-full-in");
        if (fi) fi.value = "";
        return;
      }
      return;
    }
    if (MEMO.phase === "drill" && act !== "memo.clear") return;   /* 专练页只留清空，避免误触跳句 */
    var combo = /^(Ctrl|Alt)\+/.test(root.KY.keys.norm(root.KY.keys.fromEvent(e) || ""));
    if (typing && !combo && act !== "memo.peek") return;
    if (act === "memo.peek" && typing && String(e.key) !== "?") return;

    if (act === "memo.submit") {
      if (MEMO.checked) return;
      e.preventDefault(); memoCheck(false); return;
    }
    if (act === "memo.next") {
      if (!MEMO.checked) return;
      if (MEMO.phase !== "passed" && !MEMO.checked.ok) return;
      e.preventDefault(); memoNext(); return;
    }
    if (act === "memo.retry") {
      if (!MEMO.checked) return;
      e.preventDefault(); memoRetry(); return;
    }
    if (act === "memo.clear") {
      e.preventDefault(); memoClear(); return;
    }
    if (act === "memo.peek") {
      if (MEMO.checked) return;
      e.preventDefault(); memoPeek(); return;
    }
  });

  /* Esc 只收起弹层，不退出写作（防止误触丢草稿） */
  document.addEventListener("keydown", function (e) {
    if (!el() || el().hidden) return;
    if (e.key === "Escape") {
      var cbox = $("#cw-cat");
      if (cbox && !cbox.hidden) { closeCatPicker(); e.stopPropagation(); e.preventDefault(); return; }
      var pbox = $("#pop");
      if (pbox && !pbox.hidden && window.KY && KY.dict) { KY.dict.close(); e.stopPropagation(); e.preventDefault(); return; }
      var box = $(".cw-mask");
      if (box && !box.hidden) { closeSheet(); e.stopPropagation(); e.preventDefault(); }
      return;
    }
    /* Ctrl/Cmd+S 保存草稿 */
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
      toast("已保存");
    }
  }, true);

  /* 离开页面：记一次离开、把计时累起来（时间继续走，不清零） */
  document.addEventListener("visibilitychange", function () {
    if (!CUR || !CUR.t || !CUR.t.running) return;
    if (document.hidden) {
      CUR.t.leaves = (CUR.t.leaves || 0) + 1;
      save();
    } else {
      updateClock();
    }
  });
  root.addEventListener("pagehide", function () {
    if (CUR) { CUR.updatedAt = Date.now(); save(); }
  });

  /* 计时器恢复：开机时若有 running 的草稿，进入写作页自动继续 */
  function resumeIfRunning() {
    var c = load();
    for (var i = 0; i < c.attempts.length; i++) {
      var a = c.attempts[i];
      if (a.status === "draft" && a.t && a.t.running) return a;
    }
    return null;
  }

  root.KY = root.KY || {};
  root.KY.comp = {
    open: open, close: close, isOpen: isOpen,
    bank: function () { return BANK; },
    state: function () { return load(); },
    resume: resumeIfRunning,
    _render: render,
    _gpt: function (id) {
      var a = load().attempts.filter(function (x) { return x.id === id; })[0];
      return a ? gptMaterial(a) : "";
    },
    _memo: function () {
      return MEMO ? {
        i: MEMO.i, total: MEMO.queue.length, mode: MEMO.mode, from: MEMO.from,
        cur: MEMO.cur && MEMO.cur.id, cue: MEMO.cur && MEMO.cur.cue_zh,
        checked: !!MEMO.checked, prev: MEMO.cur && MEMO.cur.prev,
        ai: MEMO.ai || null,
        phase: MEMO.phase, pass: MEMO.pass || 0, passNeed: MEMO.passNeed || 2,
        peekN: MEMO.peekN || 0, peeks: (MEMO.peeks || []).slice(), peekOn: !!MEMO.peekOn,
        drill: MEMO.drill ? {
          items: MEMO.drill.items.map(function (x) { return { std: x.std, user: x.user, kind: x.kind }; }),
          picked: drillPicked().length, at: MEMO.drill.at, next: !!MEMO.drill.next, err: !!MEMO.drill.err
        } : null,
        mistakes: (MEMO.cur && MEMO.cur.ref && MEMO.cur.ref.mistakes) || []
      } : null;
    },
    _pick: function () {
      return { path: PICK.path.slice(), q: PICK.q, newMode: PICK.newMode };
    },
    /* R1：目录树 / 主区分组，给测试直接看结构 */
    _tree: function () {
      var out = [];
      (function walk(n, lv) {
        (n.kids || []).forEach(function (k) {
          out.push({ path: k.path.join(" / "), n: subCount(k), lv: lv });
          walk(k, lv + 1);
        });
      })(tplTree(), 1);
      return out;
    },
    _groups: function () {
      var gs = document.querySelectorAll("#comp .cw-tpl-g");
      return Array.prototype.map.call(gs, function (g) {
        return {
          path: g.dataset.path,
          lv: +g.style.getPropertyValue("--lv") || 0,
          ids: Array.prototype.map.call(g.querySelectorAll('[data-c="tpl-edit"]'), function (b) { return b.dataset.id; })
        };
      });
    },
    _tplScroll: function (path) { return tplScrollTo(path); },
    _prompt: function (kind) {
      return { text: promptOf(kind), ver: promptVer(kind), miss: promptCheck(kind, promptOf(kind)), own: !!povr()[kind] };
    },
    _varOf: function (id) {
      var t = tplOf(id), v = tplVars(t);
      return v ? { alts: v.alts.slice(), pick: v.pick, english: t.english, status: t.status } : null;
    },
    _stubGrade: function (id) {
      var a = load().attempts.filter(function (x) { return x.id === id; })[0];
      if (!a) return false;
      a.grade = {
        v: 1, ver: "stub", model: "stub", at: Date.now(),
        corrections: [
          { id: "c1", original: "recieve", corrected: "receive", error_type: "spelling", explanation_zh: "拼写错误", status: "pending" },
          { id: "c2", original: "make progress", corrected: "achieve progress", error_type: "collocation", explanation_zh: "搭配不当", status: "pending" }
        ],
        unlocated: 0,
        result: {
          estimated_score: { min: 7, max: 8, max_score: 10, note: "测试" },
          dimensions: {}, content_review: {},
          minimal_corrected_essay: "A minimal essay.\nSecond line.",
          polished_reference_essay: "A polished essay.",
          template_candidates: [], vocabulary_candidates: [], summary: "测试报告"
        },
        review: null
      };
      a.gradeStatus = "done";
      a.rev = (a.rev || 1) + 1;
      save();
      SHOW = a; VIEW = "attempt";
      return true;
    },
    _tplExpand: function (path) {
      var parts = String(path || "").split(" / ");
      C.ui.tplOpen = C.ui.tplOpen || {};
      for (var i = 1; i < parts.length; i++) C.ui.tplOpen[parts.slice(0, i).join(" / ")] = 1;
      save();
      if (VIEW === "tpl") renderTpl();
      return parts.join(" / ");
    },
    _seq: function (id) {
      var t = tplOf(id);
      return t ? tplSeqOf(t) : null;
    },
    _stack: function () { return { view: VIEW, stack: (C.ui.stack || []).slice(), lastView: C.ui.lastView, lastAttemptId: C.ui.lastAttemptId || "" }; },
    _openAgain: function () { close(); open(); return VIEW; },
    _timeOf: function () {
      var a = CUR;
      if (!a) return null;
      return { accum: a.t.accum, running: !!a.t.running, left: a.t.limit - elapsedOf(a), calibs: a.t.calibs || 0, used: elapsedOf(a) };
    },
    /* 行对齐：给测试/控制台直接用 */
    _align: function (mode) {
      var ta = $("#cw-text");
      if (!ta) return null;
      var before = ta.value;
      alignLine(mode || "right");
      return { changed: ta.value !== before, text: ta.value, sel: [ta.selectionStart, ta.selectionEnd] };
    },
    _fold: function (on) { setFold(on); return el() ? el().classList.contains("w-fold") : null; },
    /* 同一句再交一次（界面上没有「重做这一句」按钮，测试直接走这条路径） */
    _memoCheck: function (txt) {
      var ta = $("#memo-in");
      if (!ta) return null;
      ta.value = txt || "";
      memoCheck(false);
      return MEMO && MEMO.checked ? { ok: MEMO.checked.ok, bad: MEMO.checked.bad } : null;
    },
    /* 校对算法的对外入口：单测直接喂标准答案与用户答案 */
    _check: function (std, user) {
      var r = checkAnswer(std, user);
      return {
        ok: r.ok, bad: r.bad, stats: r.stats, pending: r.pending, punctOnly: r.punctOnly,
        parts: r.parts.map(function (p) { return { std: p.std, user: p.user, kind: p.kind, note: p.note }; })
      };
    },
    _full: function () {
      if (!MEMO || MEMO.mode !== "full") return null;
      var R = MEMO.fullRes;
      var items = MEMO.gran === "whole" ? [] : memoSegItems();
      var base = {
        ref: MEMO.full.ref, zh: MEMO.full.zh || "", mine: !!MEMO.full.mine, gran: MEMO.gran,
        seg: items.length, at: MEMO.fs ? MEMO.fs.i : 0,
        done: MEMO.fs ? Object.keys(MEMO.fs.res).filter(function (k) { return MEMO.fs.res[k].ok; }).length : 0
      };
      if (MEMO.gran !== "whole") { base.total = items.length; return base; }
      base.total = R ? R.total : sentencesOf(MEMO.full.ref).length;
      if (R) {
        base.matched = R.matched; base.coverage = R.coverage; base.missing = R.missing;
        base.wrongSent = R.wrongSent; base.inv = R.inv; base.extra = R.extra;
      }
      return base;
    },
    /* 批5：针对性单词的会话状态（测试与自检用） */
    _wd: function () {
      if (!MEMO || !MEMO.wd) return null;
      var d = MEMO.wd, it = d.items[d.at] || null;
      var pk = (MEMO.fs && MEMO.fs.peek && MEMO.fs.peek[d.seg]) || null;
      pk = pk ? { all: pk.all, s: pk.seen || {} } : null;
      return {
        at: d.at, n: d.items.length, left: wdLeft(),
        w: it ? it.w : "", src: it ? it.src : "",
        hit: it ? (d.hit[normWord(it.w)] || 0) : 0,
        next: !!d.next, err: !!d.err,
        peeked: pk ? Object.keys(pk.s).length : 0
      };
    },
    /* 当前段的词单（含来源与勾选），给测试核对来源分类 */
    _wordPool: function () {
      if (!MEMO || MEMO.mode !== "full" || MEMO.gran === "whole") return [];
      return wordPool(MEMO.fs.i).items.map(function (x) {
        return { w: x.w, src: x.src, pick: x.pick };
      });
    },
    _import: function (raw, id) {
      var a = load().attempts.filter(function (x) { return x.id === id; })[0];
      if (!a) return { ok: false, err: "attempt 不存在" };
      var rep = validateImport(raw, a);
      if (!rep.ok) return { ok: false, err: rep.err, warns: rep.warns };
      var done = applyImport(a, rep);
      return { ok: done, err: rep.err, counts: rep.counts, drops: rep.drops, warns: rep.warns, dups: rep.dups };
    },
    _key: function (raw) { return hashStr(canon(JSON.parse(stripJSON(raw)))); },
    _exportMd: function (scope) {
      ensureTemplates();
      var list = load().templates.filter(function (t) { return scope === "all" || t.status !== "verified"; });
      return mdOfTemplates(list) + "\n" + mdOfExtras();
    },
    /* 一键打包：整库整理稿（与模板库头部「打包 md」同一份内容） */
    _packMd: function () {
      return packMdOf(ensureTemplates().templates);
    },
    _verify: function (raw, scope) {
      /* 离线喂一段裁决 JSON，走和联网完全相同的落库路径（测试用） */
      var c = ensureTemplates();
      var pool = c.templates.filter(function (t) { return scope === "all" || t.status !== "verified"; });
      var obj = typeof raw === "string" ? parseJSON(raw) : raw;
      var st = applyVerdicts(pool, obj);
      save();
      return st;
    },
    _pair: function (refText, userText) {
      var R = evalFull(refText, userText);
      return { total: R.total, matched: R.matched, coverage: R.coverage, missing: R.missing,
        wrongSent: R.wrongSent, inv: R.inv, extra: R.extra };
    },
    _grade: function (id) {
      var a = load().attempts.filter(function (x) { return x.id === id; })[0];
      if (!a) return Promise.reject(new Error("not found"));
      return gradeAttempt(a, true);
    }
  };

  /* 题库已经进来了就先算一次角标 */
  try { if (document.readyState !== "loading") renderHeaderBadge(); } catch (e) {}
})(typeof window !== "undefined" ? window : globalThis);
