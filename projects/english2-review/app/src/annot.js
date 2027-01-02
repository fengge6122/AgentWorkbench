/* annot.js —— 从 Word docx 里抽"我自己的标注"（纯逻辑，可在 node 里测）
 *
 * 输入：word/document.xml 的文本
 * 输出：
 *   words:  黄色高亮的词条（英文词 + 紧跟的中文释义）
 *   blocks: 长难句切块卡（英文意群行 + [中文]【成分】行 + 可选整句翻译）
 *   pairs:  英文原句 + 中文（本次不导入，仅统计）
 *   stats:  统计与丢弃原因，供校对界面显示
 *
 * 识别规则都来自对这份 docx 的实测，见 docs/计划-v0.4-标注导入与持久化.md
 */
(function (root) {
  "use strict";

  var CJK = /[\u4e00-\u9fff]/;
  var RE_P = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  var RE_R = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
  var RE_T = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  var RE_HL = /<w:highlight\s+w:val="([^"]+)"\s*\/?>/;
  var RE_ANALYSIS = /\[[^\]]{1,80}\]【[^】]{1,24}】/;
  var RE_CHUNK = /\[([^\]]{1,80})\]【([^】]{1,24})】/g;
  var RE_OPTION = /^[A-D][\)）]|^\[\s*[A-D]\s*\]/;
  var RE_HEAD = /^(Text\s*\d|Part\s|Section\s|Passage\s)/i;
  var NOISE = /【(定位|选项|答案|解析|译文|主旨)】|一词多义|形近辨析|词义辨析|真题例句/;

  var POS = /^(adj|adv|n|v|vt|vi|prep|conj|pron|num|art|phr|abbr)\.?$/i;
  var STOP = { a: 1, an: 1, the: 1, of: 1, to: 1, in: 1, on: 1, at: 1, for: 1, and: 1, or: 1, but: 1, is: 1, are: 1, was: 1, were: 1, be: 1, it: 1, this: 1, that: 1, as: 1, by: 1, with: 1, from: 1 };

  /* 内置补译：Text 4 开头那句你只写了成分没写译文（原句正好是你第一次给的例子） */
  var BUILTIN_TR = [{
    key: "neighborhoodgatheringblossomedintoamassiveculturalevent",
    tr: "这场活动最初只是一场小型邻里聚会，后来发展成一项大型文化盛事，近二十年间每年吸引数万人参与，直到突然停办。"
  }];

  function unesc(s) {
    return String(s)
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); })
      .replace(/&amp;/g, "&");
  }

  /* 把 document.xml 拆成段落：text + 每个 run 的高亮色 */
  function parseParagraphs(xml) {
    var out = [], m;
    RE_P.lastIndex = 0;
    while ((m = RE_P.exec(xml))) {
      var inner = m[1], text = "", hlMap = [], r;
      RE_R.lastIndex = 0;
      while ((r = RE_R.exec(inner))) {
        var run = r[1];
        var h = RE_HL.exec(run);
        var color = h ? h[1] : "";
        var t = "", tm;
        RE_T.lastIndex = 0;
        while ((tm = RE_T.exec(run))) t += unesc(tm[1]);
        if (!t) continue;
        text += t;
        hlMap.push({ s: text.length - t.length, e: text.length, hl: color });
      }
      out.push({ text: text.trim(), spans: mergeSpans(hlMap.filter(function (x) { return x.hl === "yellow"; }), text) });
    }
    return out;
  }

  /* 相邻的黄色 run 合并成一个 span（Word 会把一个词拆成多个 run） */
  function mergeSpans(list, text) {
    var out = [];
    list.sort(function (a, b) { return a.s - b.s; });
    list.forEach(function (x) {
      var last = out[out.length - 1];
      if (last && x.s <= last.e + 1) last.e = Math.max(last.e, x.e);
      else out.push({ s: x.s, e: x.e });
    });
    return out;
  }

  /* 截取 Section II Part A（Text 1–4） */
  function slicePartA(paras) {
    var a = -1, b = paras.length;
    for (var i = 0; i < paras.length; i++) {
      var t = paras[i].text;
      if (a < 0 && /^Section\s*II\b/i.test(t)) { a = i; continue; }
      if (a >= 0 && /^Part\s*B\b/i.test(t)) { b = i; break; }
    }
    if (a < 0) return paras.slice();
    return paras.slice(a, b);
  }

  function cleanTerm(s) {
    s = String(s).replace(/[\u00a0\u3000]/g, " ").replace(/[‘’]/g, "'");
    s = s.replace(/^[^A-Za-z]+/, "").replace(/[^A-Za-z'\- ]+$/, "");
    return s.replace(/\s+/g, " ").trim();
  }
  /* 释义清理：去掉混进来的英文（"惊人地 different" → "惊人地"）、首尾标点 */
  function cleanZh(s) {
    s = String(s).replace(/[\u00a0\u3000]/g, " ")
      .replace(/[A-Za-z][A-Za-z'\-]*/g, " ")
      .replace(/\s+/g, " ").trim();
    return s.replace(/^[；;、,，。.）)]+/, "").replace(/[；;、,，。.]+$/, "").trim();
  }

  function isStopPhrase(s) {
    var w = s.toLowerCase().split(/\s+/);
    return w.every(function (x) { return STOP[x]; });
  }

  function extract(xml, opt) {
    opt = opt || {};
    var all = parseParagraphs(xml);
    var paras = slicePartA(all);

    var words = [], dropped = [], pairs = [];
    var lastEn = null;          // {term, paraIdx} 用于挂中文释义
    var enTexts = [];           // 段落级英文，供 app 定位

    paras.forEach(function (p, pi) {
      var text = p.text;
      if (!text) return;
      var isOpt = RE_OPTION.test(text) || RE_HEAD.test(text);
      p.spans.forEach(function (sp) {
        var raw = text.slice(sp.s, sp.e);
        if (!raw.trim()) return;
        var hasCJK = CJK.test(raw), hasEn = /[A-Za-z]{2}/.test(raw);
        if (!hasCJK && !hasEn) return;

        /* 纯中文：当前一个英文词的释义 */
        if (hasCJK && !hasEn) {
          var zh = cleanZh(raw);
          if (lastEn && lastEn.pi === pi && zh && zh.length <= 30) {
            var w = lastEn.ref;
            if (!w.zh) w.zh = zh;
          }
          return;
        }

        /* 英中粘连：首个中文字符处切开 */
        var zh2 = "", en = raw;
        if (hasCJK) {
          var idx = raw.search(CJK);
          en = raw.slice(0, idx);
          zh2 = cleanZh(raw.slice(idx));
        }
        var term = cleanTerm(en);
        if (!term) return;
        var nWords = term.split(" ").length;
        if (term.replace(/[^A-Za-z]/g, "").length < 2) return;
        if (POS.test(term)) { dropped.push({ term: term, why: "词性缩写" }); return; }
        if (nWords > 3 || term.length > 40 || isStopPhrase(term)) {
          dropped.push({ term: term, why: nWords > 3 ? "超过 3 个词（像切块残片）" : "停用词/太短" });
          return;
        }
        var rec = { term: term, zh: zh2, pi: pi, mixed: !!hasCJK };
        words.push(rec);
        lastEn = { pi: pi, ref: rec };
      });
      if (!isOpt && !CJK.test(text)) enTexts.push({ i: pi, text: text });
    });

    /* 去重：同词保留第一次出现的释义（后来补的中文更可信则覆盖） */
    var byKey = {}, list = [];
    words.forEach(function (w) {
      var k = w.term.toLowerCase();
      if (!byKey[k]) { byKey[k] = w; list.push(w); }
      else if (!byKey[k].zh && w.zh) byKey[k].zh = w.zh;
    });

    /* 长难句：连续 ≥2 行 [中文]【成分】，前面紧跟英文意群行 */
    var lines = paras.map(function (p) { return p.text; }).filter(function (t) { return t; });
    var blocks = [], used = {};
    for (var i = 0; i < lines.length; i++) {
      if (!RE_ANALYSIS.test(lines[i]) || NOISE.test(lines[i]) || RE_OPTION.test(lines[i])) continue;
      var run = [i];
      while (i + 1 < lines.length && RE_ANALYSIS.test(lines[i + 1]) && !NOISE.test(lines[i + 1]) && !RE_OPTION.test(lines[i + 1])) {
        run.push(++i);
      }
      if (run.length < 2) continue;
      /* 向前收集英文意群行 */
      var sea = [];
      for (var j = run[0] - 1; j >= Math.max(0, run[0] - 12); j--) {
        var t = lines[j];
        if (used[j]) break;
        if (!t || CJK.test(t) || RE_OPTION.test(t) || RE_HEAD.test(t)) break;
        if (t.length > 170 || t.replace(/[^A-Za-z]/g, "").length < 3) break;
        sea.unshift(j);
      }
      var chunks = [];
      run.forEach(function (li) {
        RE_CHUNK.lastIndex = 0;
        var m;
        while ((m = RE_CHUNK.exec(lines[li]))) chunks.push({ zh: m[1].trim(), role: m[2].trim(), en: "" });
      });
      if (chunks.length < 2) continue;
      var enLines = sea.map(function (j) { return lines[j]; });
      if (enLines.length === chunks.length) chunks.forEach(function (c, k) { c.en = enLines[k]; });
      /* 翻译：紧邻的纯中文段（跳过选项译文与笔记） */
      var tr = "";
      var nxt = lines[run[run.length - 1] + 1] || "";
      if (isTranslation(nxt)) tr = nxt;
      var en = enLines.join("\n");
      var key = norm(en || chunks.map(function (c) { return c.zh; }).join(""));
      if (!tr) tr = builtinTr(en);
      blocks.push({ en: en, chunks: chunks, translation: tr, key: key, lineFrom: sea.length ? sea[0] : run[0], lineTo: run[run.length - 1] });
      sea.concat(run).forEach(function (j) { used[j] = 1; });
    }

    /* 英文长句 + 中文（本次不导入，仅给统计） */
    for (var k = 0; k < lines.length - 1; k++) {
      var a = lines[k], b = lines[k + 1];
      if (!a || !b || CJK.test(a) || a.length < 80 || !/[a-z]{3}/.test(a)) continue;
      if (!CJK.test(b) || b.length < 15 || RE_OPTION.test(b) || RE_ANALYSIS.test(b)) continue;
      pairs.push({ en: a, zh: b });
    }

    return {
      words: list,
      blocks: blocks,
      pairs: pairs,
      enTexts: enTexts,
      stats: {
        paragraphs: paras.length,
        wordSpans: words.length,
        words: list.length,
        blocks: blocks.length,
        pairs: pairs.length,
        dropped: dropped.slice(0, 40)
      }
    };
  }

  /* 整句翻译 vs 单词笔记：看中文占比，并排除「word 释义」式开头 */
  function isTranslation(t) {
    if (!t || t.length < 10) return false;
    if (RE_ANALYSIS.test(t) || RE_OPTION.test(t) || NOISE.test(t)) return false;
    if (/^[A-Za-z][A-Za-z'\-]*(\s|\s*[：:])/.test(t) && /[\u4e00-\u9fff]/.test(t) && !/^[A-Z][a-z]+\s*[\u4e00-\u9fff]/.test(t)) {
      if (/^[a-z]/.test(t)) return false;                 // blossom 本义开花…
    }
    var cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    var lat = (t.match(/[A-Za-z]/g) || []).length;
    if (cjk < 10) return false;
    return cjk / (cjk + lat) >= 0.6;
  }

  function norm(s) {
    return String(s).toLowerCase().replace(/[^a-z]/g, "");
  }
  function builtinTr(en) {
    var n = norm(en);
    for (var i = 0; i < BUILTIN_TR.length; i++) {
      if (n.indexOf(BUILTIN_TR[i].key) >= 0) return BUILTIN_TR[i].tr;
    }
    return "";
  }

  root.KY = root.KY || {};
  root.KY.annot = { extract: extract, parseParagraphs: parseParagraphs, norm: norm };
})(typeof window !== "undefined" ? window : globalThis);
