/* paper.js —— 纯函数：把「段落数组」分类成试卷结构（不碰 DOM，方便 node 单测）
   输入 paragraphs: [{ text, bold?, img? }]，输出 paper 对象。
   约定（计划文档第 4 章）：Section 标题 / Text n / Part A|B / "21. " / "[ A ] "。 */
(function (root) {
  "use strict";

  var SEC = {
    I: { id: "s1", name: "完形填空", kind: "cloze" },
    II: { id: "s2a", name: "阅读理解 Part A", kind: "reading" },
    III: { id: "s3", name: "英译汉", kind: "translate" },
    IV: { id: "s4", name: "写作", kind: "writing" }
  };
  var RE_SEC = /^section\s+(I{1,3}|IV|V)\b\s*(.*)$/i;
  var RE_PART = /^part\s+([AB])\b\s*(.*)$/i;
  var RE_TEXT = /^text\s+(\d{1,2})\b\s*(.*)$/i;
  var RE_Q = /^(?:(\d{1,2})\s*[.、．]\s*(.*)|[（(]\s*(\d{1,2})\s*[）)]\s*_{2,}\s*)$/;   // "21. xxx" 或匹配题 "(41)______"
  var RE_OPT = /^\[\s*([A-G])\s*\]\s*(.+)$/;
  var RE_DIR = /^directions?\s*[:：]?\s*(.*)$/i;

  function clean(s) { return String(s == null ? "" : s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim(); }

  function buildPaper(paragraphs, meta) {
    meta = meta || {};
    var paper = {
      id: meta.id || "untitled", title: meta.title || "未命名试卷",
      sections: [], unassigned: [], builtAt: new Date().toISOString()
    };
    var sec = null, host = null, curQ = null, seq = 0, skipNext = false;
    var imgs = (meta.images || []).slice();

    function pushSec(base, name) {
      sec = { id: base.id, name: name || base.name, kind: base.kind, texts: [] };
      paper.sections.push(sec);
      host = null; curQ = null;
      return sec;
    }
    function newText(title) {
      host = { type: "text", id: "t" + (++seq), title: title, paragraphs: [], images: [], questions: [], directions: "" };
      sec.texts.push(host); curQ = null;
      return host;
    }
    function newTask(no, dirText) {
      host = { type: "task", id: "k" + (++seq), no: no, title: "第 " + no + " 题",
               directions: dirText || "", prompt: [], images: [], questions: [] };
      sec.texts.push(host); curQ = null;
      return host;
    }

    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i] || {};
      var t = clean(p.text);
      if (!t && !p.img) continue;

      var m = t.match(RE_SEC);
      if (m) {
        var key = m[1].toUpperCase();
        pushSec(SEC[key] || { id: "s" + key, name: t, kind: "other" },
                (m[2] || "").trim() || (SEC[key] ? SEC[key].name : t));
        continue;
      }
      if (!sec) { paper.unassigned.push({ i: i, text: t }); continue; }

      m = t.match(RE_PART);
      if (m && t.length < 40) {
        if (sec.kind === "reading" && m[1].toUpperCase() === "B") {
          // Part B 是另一大题（匹配），不能把整篇阅读改成匹配
          pushSec({ id: "s2b", name: "阅读理解 Part B（匹配）", kind: "matching" });
        }
        host = null; curQ = null;
        continue;
      }

      m = t.match(RE_TEXT);
      if (m) { newText("Text " + m[1]); continue; }

      m = t.match(RE_Q);
      if (m && +((m[1] != null ? m[1] : m[3])) >= 1 && +((m[1] != null ? m[1] : m[3])) <= 48) {
        var no = +(m[1] != null ? m[1] : m[3]), rest = clean(m[2] || "");
        if (RE_DIR.test(rest)) {                     // 46/47/48. Directions:
          newTask(no, rest); skipNext = true; continue;
        }
        if (!host) {
          if (sec.kind === "writing") newTask(no, "");
          else newText(sec.kind === "cloze" ? "完形填空" : "Text");
        }
        curQ = { no: no, stem: rest, options: [], kind: sec.kind };
        host.questions.push(curQ);
        continue;
      }

      m = t.match(RE_OPT);
      if (m) {
        var o = { key: m[1].toUpperCase(), text: m[2].trim() };
        if (sec.kind === "matching") { (sec.pool = sec.pool || []).push(o); }
        else if (curQ) curQ.options.push(o);
        else paper.unassigned.push({ i: i, text: t });
        continue;
      }

      if (RE_DIR.test(t)) {
        if (host) host.directions = t;
        skipNext = true;
        continue;
      }

      if (p.img) {
        var one = (p.imgIndex != null) ? imgs[p.imgIndex] : imgs.shift();
        if (host && one) host.images.push(one);
        continue;
      }
      if (skipNext) {                                 // Directions 的说明正文
        skipNext = false;
        if (host) host.directions = clean(host.directions + " " + t);
        continue;
      }
      if (host && host.type === "task") { host.prompt.push(t); continue; }
      if (!host && (sec.kind === "cloze" || sec.kind === "reading" || sec.kind === "matching")) {
        newText(sec.kind === "cloze" ? "完形填空" : (sec.kind === "matching" ? "Part B 匹配" : "Text"));
      }
      /* 匹配题（7选5）正文与空位题干（(41)____）交替出现：正文段即使排在
         空位题干之后也要保留，否则后半段原文会被丢弃到 unassigned */
      if (host && (host.questions.length === 0 || sec.kind === "matching")) {
        host.paragraphs.push({ id: host.id + "p" + (host.paragraphs.length + 1), en: t });
        continue;
      }
      paper.unassigned.push({ i: i, text: t });
    }

    paper.sections.forEach(function (s) {
      if (s.kind === "matching") {
        var pl = s.pool || [];
        s.texts.forEach(function (h) {
          h.questions.forEach(function (q) { if (!q.options.length) q.options = pl; });
        });
      }
      s.texts = s.texts.filter(function (h) {
        return (h.paragraphs && h.paragraphs.length) || (h.questions && h.questions.length)
            || (h.prompt && h.prompt.length) || (h.images && h.images.length) || (h.type === "task");
      });
    });
    paper.sections = paper.sections.filter(function (s) { return s.texts.length; });
    paper.unassigned = paper.unassigned.slice(0, 60);
    return paper;
  }

  root.KY = root.KY || {};
  root.KY.buildPaper = buildPaper;
  if (typeof module !== "undefined" && module.exports) module.exports = { buildPaper: buildPaper };
})(typeof window !== "undefined" ? window : globalThis);
