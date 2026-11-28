/* search.js —— 全源检索（纯逻辑，无 DOM，可在 node 里测）
 *
 * 五个数据源（都已在 index.html 里内联，不额外请求）：
 *   lex   考研词库     __KY__.lex       5528 词 + 简要释义 + 考频 + 四类词族关系
 *   srs   生词本       由 app 传入（卡片数组）
 *   syn   同义替换     __KY__.syn.pairs 693 对（真题 / 八哥 / 词典）
 *   ex    真题例句     __KY__.examSentences  816 句（英语二）
 *   lazy  真题原文     __KY__.lazy       11 套卷的段落英文 + 段译
 *
 * 匹配口径：英文按 精确 > 前缀 > 包含 > 模糊（Levenshtein）；中文命中释义/同义中文/段译。
 */
(function (root) {
  "use strict";

  var D = root.__KY__ || {};
  var CJK = /[\u4e00-\u9fff]/;
  var IDX = null;

  function low(s) { return String(s == null ? "" : s).toLowerCase().trim(); }

  function build() {
    if (IDX) return IDX;
    var L = D.lex || { w: [], b: [], r: {}, f: {} };
    var words = [], byW = {};
    for (var i = 0; i < L.w.length; i++) {
      var rec = { w: L.w[i], b: L.b[i] || "", f: (L.f && L.f[L.w[i]]) || 0 };
      words.push(rec);
      byW[rec.w] = rec;
    }

    /* 高频词库（1199 词，带完整中文释义）：考研词库的 brief 只有两三个字，
       「高温」这种常见说法搜不到 heat，必须把这份释义也算进来。 */
    var wbByW = {};
    (D.wordbank || []).forEach(function (r) {
      if (!r || !r[0]) return;
      var k = low(r[0]);
      wbByW[k] = { w: k, gloss: String(r[2] || ""), cefr: r[1] || "", freq: r[3] || 0 };
    });

    var pairs = (D.syn && D.syn.pairs) || [];
    var synBy = {};
    pairs.forEach(function (p) {
      if (!p || !p.a || !p.b) return;
      (synBy[low(p.a)] = synBy[low(p.a)] || []).push(p);
      (synBy[low(p.b)] = synBy[low(p.b)] || []).push(p);
    });

    var paras = [];
    var lazy = D.lazy || {};
    Object.keys(lazy).forEach(function (pid) {
      var secs = (lazy[pid] || {}).secs || {};
      Object.keys(secs).forEach(function (slug) {
        var s = secs[slug] || {};
        (s.p || []).forEach(function (pr, k) {
          if (!pr || !pr[0]) return;
          paras.push({ pid: pid, slug: slug, k: k, title: s.t || slug, en: pr[0], zh: pr[1] || "" });
        });
      });
    });

    IDX = {
      words: words, byW: byW, pairs: pairs, synBy: synBy, paras: paras,
      wb: D.wordbank || [], wbByW: wbByW,
      ex: D.examSentences || {},
      sentKeys: Object.keys(D.examSentences || {})
    };
    return IDX;
  }

  /* 无记忆的编辑距离，超过 cap 直接返回 cap+1（省时间） */
  function lev(a, b, cap) {
    a = String(a); b = String(b);
    cap = cap == null ? 2 : cap;
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  function tier(w, q) {
    if (w === q) return 100;
    if (w.indexOf(q) === 0) return 82 - Math.min(20, w.length - q.length);
    var i = w.indexOf(q);
    if (i > 0) return 55 - Math.min(20, i);
    return 0;
  }

  function snippet(txt, q, width) {
    var t = String(txt || "");
    var i = low(t).indexOf(low(q));
    if (i < 0) return t.slice(0, width);
    var a = Math.max(0, i - Math.floor(width / 3));
    var b = Math.min(t.length, a + width);
    return (a > 0 ? "…" : "") + t.slice(a, b) + (b < t.length ? "…" : "");
  }

  /* opts: { src: {lex,srs,syn,ex,lazy}, srs: [], limit } */
  function query(q, opts) {
    build();
    opts = opts || {};
    var raw = String(q || "").trim();
    var out = { q: raw, words: [], pairs: [], sents: [], paras: [], counts: { words: 0, pairs: 0, sents: 0, paras: 0 } };
    if (!raw) return out;

    var src = opts.src || { lex: 1, srs: 1, syn: 1, ex: 1, lazy: 1 };
    var lim = opts.limit || {};
    var nW = lim.words || 30, nP = lim.pairs || 24, nS = lim.sents || 12, nG = lim.paras || 8;
    var qq = low(raw), cjk = CJK.test(raw);

    /* ---- 1) 词库 / 生词本：都按「词」这一层聚合 ---- */
    var bag = {}, i;
    function zhScore(hay, q) {
      var s = String(hay || ""), k = s.indexOf(q);
      if (k < 0) return 0;
      if (k === 0) return 60;
      /* 释义用 ；，/ 空格 分词，命中在词首比命中在半个词里更可信 */
      return /[；;，,、|\s（(]/.test(s.charAt(k - 1)) ? 54 : 44;
    }
    if (src.lex) {
      for (i = 0; i < IDX.words.length; i++) {
        var w = IDX.words[i];
        var sc = 0, why = "";
        if (!cjk) {
          sc = tier(w.w, qq);
          if (!sc && qq.length >= 4) {
            var d = lev(w.w, qq, qq.length >= 8 ? 2 : 1);
            if (d <= (qq.length >= 8 ? 2 : 1)) { sc = 34 - d * 8; why = "形近"; }
          }
        }
        if (!sc && cjk) { var z1 = zhScore(w.b, raw); if (z1) { sc = z1; why = "释义"; } }
        if (!sc) continue;
        var wb = IDX.wbByW[w.w];
        bag[w.w] = { w: w.w, zh: (wb && wb.gloss) || w.b, freq: w.f, srcs: ["词库"], score: sc, why: why };
      }
    }
    /* 高频词库补齐：中文释义更全（考研词库的 brief 往往只有两三个字） */
    if (src.lex && cjk) {
      Object.keys(IDX.wbByW).forEach(function (k) {
        var r = IDX.wbByW[k], z = zhScore(r.gloss, raw);
        if (!z) return;
        var cur = bag[k];
        if (cur) { cur.score = Math.max(cur.score, z); cur.zh = r.gloss || cur.zh; cur.srcs.push("高频词库"); return; }
        bag[k] = { w: k, zh: r.gloss, freq: r.freq, srcs: ["高频词库"], score: z - 4, why: "释义", cefr: r.cefr };
      });
    }
    if (src.srs && opts.srs) {
      opts.srs.forEach(function (c) {
        var sc = 0, why = "";
        if (!cjk) {
          sc = tier(low(c.w), qq);
          if (!sc && qq.length >= 4 && lev(low(c.w), qq, 1) <= 1) { sc = 34; why = "形近"; }
        }
        if (!sc && c.g && raw && String(c.g).indexOf(raw) >= 0) { sc = zhScore(c.g, raw) + 4; why = "释义"; }
        if (!sc && c.note && raw && String(c.note).indexOf(raw) >= 0) { sc = 44; why = "笔记"; }
        if (!sc) return;
        var cur = bag[c.w];
        if (cur) { cur.srcs.push("生词本"); cur.score += 6; cur.inBook = 1; return; }
        bag[c.w] = { w: c.w, zh: c.g || "", freq: c.freq || 0, srcs: ["生词本"], score: sc + 6, why: why, inBook: 1 };
      });
    }
    var ws = Object.keys(bag).map(function (k) { return bag[k]; });
    ws.sort(function (a, b) { return b.score - a.score || (a.w.length - b.w.length) || (a.w < b.w ? -1 : 1); });
    out.words = ws.slice(0, nW);
    out.counts.words = ws.length;

    /* ---- 2) 同义替换（词对） ---- */
    if (src.syn) {
      var ps = [];
      IDX.pairs.forEach(function (p) {
        var hit = 0;
        if (!cjk) {
          hit = Math.max(tier(low(p.a), qq), tier(low(p.b), qq));
          if (!hit && (low(p.a).indexOf(qq) >= 0 || low(p.b).indexOf(qq) >= 0)) hit = 30;
        } else {
          if ((p.a_zh || "").indexOf(raw) >= 0 || (p.b_zh || "").indexOf(raw) >= 0) hit = 40;
        }
        if (!hit) return;
        ps.push({ p: p, score: hit + (p.k ? 8 : 0) });
      });
      ps.sort(function (x, y) { return y.score - x.score; });
      out.pairs = ps.slice(0, nP).map(function (x) { return x.p; });
      out.counts.pairs = ps.length;
    }

    /* ---- 3) 真题例句 ---- */
    if (src.ex) {
      var ss = [], seenSent = {};
      var push = function (rec, w) {
        var nk = String(rec.en || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 120);
        if (!nk || seenSent[nk]) return;
        seenSent[nk] = 1;
        ss.push({ en: rec.en, zh: rec.zh || "", src: srcLabel(rec), word: w, score: 100 });
      };
      (IDX.ex[qq] || []).forEach(function (s) { push(s, qq); });
      if (ss.length < nS) {
        /* 中文查询：命中例句译文；英文查询：命中英文句子 */
        IDX.sentKeys.forEach(function (k) {
          if (k === qq || ss.length >= nS * 3) return;
          var list = IDX.ex[k] || [];
          for (var j = 0; j < list.length; j++) {
            var hay = cjk ? String(list[j].zh || "") : low(list[j].en || "");
            if (hay.indexOf(raw) >= 0 || (!cjk && hay.indexOf(qq) >= 0)) { push(list[j], k); break; }
          }
        });
      }
      out.sents = ss.slice(0, nS);
      out.counts.sents = ss.length;
    }

    /* ---- 4) 真题原文段落 ---- */
    if (src.lazy) {
      var gg = [];
      IDX.paras.forEach(function (p) {
        var hay = p.en + " " + (p.zh || "");
        var idx = low(hay).indexOf(qq);
        if (idx < 0) return;
        gg.push({ pid: p.pid, title: p.title, k: p.k, en: snippet(p.en, qq, 150), zh: snippet(p.zh || "", raw, 90), score: 50 });
      });
      out.paras = gg.slice(0, nG);
      out.counts.paras = gg.length;
    }

    return out;
  }

  function srcLabel(s) {
    s = s || {};
    var p = s.p === "英语（未分卷）" ? "" : (s.p || "");
    var m = String(s.m || "");
    var short = /阅读/.test(m) ? "阅读" : /完形/.test(m) ? "完形" : /翻译/.test(m) ? "翻译" : /匹配/.test(m) ? "匹配" : m.replace(/（.*?）/g, "").slice(0, 6);
    return [s.y, p, short].filter(Boolean).join(" ");
  }

  /* 单个词的完整档案（查详情弹窗用） */
  function word(w) {
    build();
    var k = low(w);
    var rec = IDX.byW[k] || null;
    var wb = IDX.wbByW[k] || null;
    var L = D.lex || {};
    var r = (L.r && L.r[k]) || null;
    var sents = (IDX.ex[k] || []).slice(0, 8).map(function (s) {
      return { en: s.en, zh: s.zh || "", src: srcLabel(s) };
    });
    /* 高频词库的释义比考研词库的 brief 完整，优先用它 */
    var briefTxt = (wb && wb.gloss) ? String(wb.gloss).replace(/…$/, "") : (rec ? rec.b : "");
    return {
      w: w, key: k, known: !!(rec || wb),
      brief: briefTxt,
      cefr: wb ? wb.cefr : "",
      freq: rec ? rec.f : (wb ? wb.freq : 0),
      fam: r ? (r[0] || []) : [], der: r ? (r[1] || []) : [],
      syn: r ? (r[2] || []) : [], ali: r ? (r[3] || []) : [],
      pairs: (IDX.synBy[k] || []).slice(0, 30),
      sents: sents
    };
  }

  /* 判断一个词在不在考研词库 / 高频词库（生词本外也能给出释义） */
  function brief(w) {
    build();
    var k = low(w);
    var wb = IDX.wbByW[k];
    if (wb && wb.gloss) return String(wb.gloss).replace(/…$/, "");
    var rec = IDX.byW[k];
    return rec ? rec.b : "";
  }

  root.KY = root.KY || {};
  root.KY.find = {
    query: query, word: word, brief: brief,
    size: function () { build(); return IDX.words.length; },
    _reset: function () { IDX = null; }
  };
})(typeof window !== "undefined" ? window : globalThis);
