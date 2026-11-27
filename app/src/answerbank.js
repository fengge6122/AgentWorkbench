/* answerbank.js —— 把解析 PDF 的纯文本洗成答案库（浏览器/Node 通用，纯函数）
 *
 * 规则来自 _build/build_data.py（已验证过的 2026 卷管线），这里做 JS 移植：
 *  - 按水印 URL 里的 section 定位属于哪个大题（section1 / section2-part-a / section2-part-b）
 *  - 以【答案】开头切块，按 section 顺序编号（s1 从 1，s2a 从 21，s2b 从 41）
 *  - 【判型】/【线索】/【定位】/【选项】… 拆成 fields；选项行 A) xxx ✗/✓ 做归因
 *
 * 输入：pdf 文本（含换行）。输出：{ paperId, questions:[{no, section, answer, type, fields, optionNotes}] , report:[] }
 */
(function (root) {
  "use strict";

  var WATERMARK = /^懒笔记\s*·\s*https?:\/\//;
  var PAGEMARK = /^<!--\s*Page\s+\d+\s*-->/;
  var SEC_IN_URL = /\/section(\d|2-part-[ab])(?:-\d+)?(?:\/|\b)/;
  var FIELD = /【([^】]{1,6})】/g;
  var OPT = /^([A-G])\)\s*(.*)$/;

  var SECTIONS = {
    "1": { id: "s1", name: "完形填空", from: 1 },
    "2-part-a": { id: "s2a", name: "阅读理解 Part A", from: 21 },
    "2-part-b": { id: "s2b", name: "阅读理解 Part B", from: 41 },
    "3": { id: "s3", name: "英译汉", from: 46 },
    "4": { id: "s4", name: "写作", from: 47 }
  };

  /* 大题线索（解析 PDF 里比水印更可靠）：
   *   完形："…完形填空（四选一） · 1–20 空" 或 "Section I"
   *   阅读 A："第 N 篇 · 21–25 题"
   *   阅读 B："段落小标题" / "Part B … 7选5"
   */
  function secOfLine(s) {
    if (/^Section\s*I(?!I)\b/i.test(s)) return "1";
    if (/完形填空（四选一）\s*·|完形填空题和解析/.test(s)) return "1";
    if (/第\s*\d+\s*篇/.test(s)) return "2-part-a";
    if (/段落小标题|Part\s*B[^\n]{0,20}7\s*选\s*5/i.test(s)) return "2-part-b";
    if (/^Section\s*II\s*Part\s*A/i.test(s)) return "2-part-a";
    if (/^Section\s*II\s*Part\s*B/i.test(s)) return "2-part-b";
    return null;
  }

  function cleanLines(text) {
    var out = [], cur = null;
    String(text).split(/\r?\n/).forEach(function (raw) {
      var s = raw.trim();
      if (!s || PAGEMARK.test(s)) return;
      if (WATERMARK.test(s)) return;   // 水印里的 section 编号不可靠（阅读页会写成 section2），只用标题线索
      var hit = secOfLine(s);
      if (hit) cur = hit;
      out.push({ s: s, sec: cur });
    });
    return out;
  }

  function splitFields(block) {
    var hits = [], m;
    FIELD.lastIndex = 0;
    while ((m = FIELD.exec(block))) hits.push({ name: m[1], start: m.index, end: FIELD.lastIndex });
    var fields = {}, head = hits.length ? block.slice(0, hits[0].start).trim() : block.trim();
    hits.forEach(function (h, i) {
      var end = i + 1 < hits.length ? hits[i + 1].start : block.length;
      fields[h.name] = block.slice(h.end, end).trim();
    });
    return { head: head, fields: fields };
  }

  function stripNoise(t) {
    ["下列真题句各有独立", "O V E R V I E W", "本页 ", "懒笔记"].forEach(function (stop) {
      var p = t.indexOf(stop);
      if (p > 40) t = t.slice(0, p);
    });
    return t.trim();
  }

  function parseOptions(text) {
    var opts = {}, cur = null;
    String(text || "").split(/\n/).forEach(function (ln) {
      var t = ln.trim(), m = OPT.exec(t);
      if (m) {
        if (opts[m[1]] != null) return;     // 又回到 A → 后面是下一题的选项，停
        cur = m[1]; opts[cur] = m[2].trim();
      } else if (cur) {
        opts[cur] += " " + t;
      }
    });
    Object.keys(opts).forEach(function (k) { opts[k] = stripNoise(opts[k]); });
    return opts;
  }

  function detectType(label, fields) {
    var tm = /[（(]([^）)]{1,10}题)[）)]/.exec(label || "");
    if (tm) return { type: tm[1], word: null };
    var pm = /^([A-Za-z][A-Za-z' \-]{0,24}?)\s*(词义辨析|固定搭配|逻辑关系|语法形态)/.exec(label || "");
    if (pm) return { type: pm[2], word: pm[1].trim() };
    var qm = /(词义辨析|固定搭配|逻辑关系|语法形态|细节题|推断题|主旨题|态度题|词义题|例证题)/.exec(label || "");
    if (qm) return { type: qm[1], word: null };
    return { type: (label || "").split(/\s+/)[0].slice(0, 12) || null, word: null };
  }

  function build(text, paperId) {
    var lines = cleanLines(text);
    var starts = [];
    lines.forEach(function (ln, i) { if (/^【答案】/.test(ln.s)) starts.push(i); });

    var counters = { s1: 1, s2a: 21, s2b: 41 };
    var questions = [], report = [];

    starts.forEach(function (i, n) {
      var end = n + 1 < starts.length ? starts[n + 1] : lines.length;
      var secKey = lines[i].sec;
      if (!secKey) {
        for (var j = i; j >= 0; j--) if (lines[j].sec) { secKey = lines[j].sec; break; }
      }
      var meta = SECTIONS[secKey];
      var block = lines.slice(i, end).map(function (x) { return x.s; }).join("\n");
      ["\nO V E R V I E W", "\nSection ", "英译汉真题、参考译文"].forEach(function (stop) {
        var p = block.indexOf(stop);
        if (p > 100) block = block.slice(0, p);
      });
      if (!meta) {                       // 没线索：按顺序兜底（1-20 完形 / 21-40 阅读 A / 41-45 阅读 B）
        var guess = questions.length < 20 ? "s1" : (questions.length < 40 ? "s2a" : "s2b");
        meta = { id: guess, name: guess };
        report.push("第 " + (questions.length + 1) + " 块没识别到大题，按顺序判为 " + guess);
      }

      var no = counters[meta.id]++;
      var split = splitFields(block);
      var ansField = split.fields["答案"] || "";
      var answer = null, label = ansField.trim();
      var m1 = /^\\?\[\s*([A-G])\s*\\?\]\s*([\s\S]*)$/.exec(ansField);
      if (m1) { answer = m1[1]; label = m1[2].trim(); }
      if (!answer) {
        var m2 = /^([A-G])(?=\s|（|\(|$)\s*([\s\S]*)$/.exec(ansField);
        if (m2) { answer = m2[1]; label = m2[2].trim(); }
      }
      var ty = detectType(label, split.fields);

      var opts = {};
      if (split.fields["选项"]) opts = parseOptions(split.fields["选项"]);
      var fields = {};
      Object.keys(split.fields).forEach(function (k) {
        if (k === "选项" || k === "答案") return;
        var v = stripNoise(split.fields[k]);
        if (v) fields[k] = v;
      });

      if (!answer) report.push("第 " + no + " 题没解析出答案");
      questions.push({
        no: no, section: meta.id, answer: answer, type: ty.type,
        answerWord: ty.word, fields: fields, optionNotes: opts
      });
    });

    // 缺题检查
    var expect = {};
    for (var i = 1; i <= 20; i++) expect[i] = "s1";
    for (var i2 = 21; i2 <= 40; i2++) expect[i2] = "s2a";
    for (var i3 = 41; i3 <= 45; i3++) expect[i3] = "s2b";
    var got = {};
    questions.forEach(function (q) { got[q.no] = q.section; });
    Object.keys(expect).forEach(function (k) {
      if (!got[k]) report.push("缺第 " + k + " 题");
      else if (got[k] !== expect[k]) report.push("第 " + k + " 题大题应为 " + expect[k] + "，实际 " + got[k]);
    });

    return { paperId: paperId || "", questions: questions, report: report };
  }

  root.KY = root.KY || {};
  root.KY.answerbank = { build: build, _cleanLines: cleanLines, _parseOptions: parseOptions };
})(typeof window !== "undefined" ? window : globalThis);
