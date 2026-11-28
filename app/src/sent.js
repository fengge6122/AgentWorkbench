/* sent.js —— 卡片例句：取词、选句、去重、高亮（纯逻辑，无 DOM）
 *
 * 输入：window.__KY__.examSentences（构建时内联，词 -> [义项例句]）
 *      卡片 { w, ex, exZh, exSrc }
 * 规则：
 *   1) 第一格永远是「我收藏它时的那一句」（有就放，没有就跳过）
 *   2) 后面每格是一个不同义项的最新年份例句（构建时已按义项簇挑好）
 *   3) 与收藏句完全同句的，不重复展示，只把中文翻译补给收藏句
 *   4) 一屏 3 条，剩下一页用快捷键翻（分页交给 UI）
 */
(function (root) {
  "use strict";

  var D = root.__KY__ || {};
  var BANK = D.examSentences || {};
  var PAGE = 3;

  var IRREG = {
    has: "have", was: "be", were: "be", is: "be", are: "be", been: "be", went: "go", gone: "go",
    made: "make", took: "take", taken: "take", gave: "give", given: "give", found: "find",
    thought: "think", brought: "bring", held: "hold", kept: "keep", left: "leave", lost: "lose",
    paid: "pay", said: "say", saw: "see", seen: "see", sold: "sell", sent: "send", spent: "spend",
    stood: "stand", told: "tell", wrote: "write", written: "write", children: "child",
    people: "person", men: "man", women: "woman", better: "good", best: "good", worse: "bad"
  };

  function base(w) {
    var k = String(w || "").toLowerCase().trim();
    if (IRREG[k]) return IRREG[k];
    if (k.length <= 3) return k;
    if (/ies$/.test(k)) return k.slice(0, -3) + "y";
    if (/(ches|shes|sses|xes|zes)$/.test(k)) return k.slice(0, -2);
    if (/[^s]s$/.test(k)) return k.slice(0, -1);
    if (/ied$/.test(k)) return k.slice(0, -3) + "y";
    if (/ed$/.test(k)) {
      var a = k.slice(0, -2);
      if (/([b-df-hj-np-tv-z])\1$/.test(a)) return a.slice(0, -1);
      return a;
    }
    if (/ing$/.test(k)) {
      var b = k.slice(0, -3);
      if (/([b-df-hj-np-tv-z])\1$/.test(b)) return b.slice(0, -1);
      return b;
    }
    if (/ly$/.test(k)) return k.slice(0, -2);
    return k;
  }

  function lookup(word) {
    var k = String(word || "").toLowerCase().trim();
    if (!k) return null;
    if (BANK[k]) return { key: k, list: BANK[k], via: "" };
    var b = base(k);
    if (b && b !== k && BANK[b]) return { key: b, list: BANK[b], via: b };
    return null;
  }

  function normKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  var MOD = [
    [/阅读/, "阅读"], [/完形/, "完形"], [/划线句子/, "翻译"], [/段落翻译/, "翻译"],
    [/多项对应|信息匹配/, "匹配"], [/选句填空|7选5/, "7选5"], [/小标题/, "小标题"], [/排序/, "排序"],
    [/写作/, "写作"]
  ];
  function shortModule(m) {
    m = String(m || "");
    for (var i = 0; i < MOD.length; i++) if (MOD[i][0].test(m)) return MOD[i][1];
    return m.replace(/（.*?）/g, "").slice(0, 6);
  }

  function srcLabel(x) {
    var p = x.p === "英语（未分卷）" ? "未分卷" : (x.p || "");
    return [x.y, p, shortModule(x.m)].filter(Boolean).join(" ");
  }

  /* 把句子里的目标词标出来（含 -s/-ed/-ing 屈折）
   * 旧版只拼 "stem + (s|es|ed|d|ing|ly)"，authority→authorities、cite→citing
   * 这类词形变化根本匹配不到，例句里就等于「这个词没出现」。现在按词形规则列候选。 */
  function forms(w) {
    var k = String(w || "").toLowerCase().trim().replace(/[^a-z'\-]/g, "");
    if (!k) return [];
    var out = [k], st;
    if (/y$/.test(k)) {                       /* study -> studies / studied / studying */
      st = k.slice(0, -1);
      out.push(st + "ies", st + "ied", st + "ying", st + "ily");
    } else if (/e$/.test(k)) {                /* cite -> cites / cited / citing */
      st = k.slice(0, -1);
      out.push(k + "s", k + "d", st + "ing", k + "ly");
    } else if (/(s|x|z|ch|sh)$/.test(k)) {    /* watch -> watches / watched */
      out.push(k + "es", k + "ed", k + "ing");
    } else {                                  /* stop -> stops / stopped / stopping */
      out.push(k + "s", k + "ed", k + "ing", k + "ly");
      if (/[b-df-hj-np-tv-z]$/.test(k)) out.push(k + k.slice(-1) + "ed", k + k.slice(-1) + "ing");
    }
    return out;
  }

  function headRe(w) {
    var list = forms(w).concat(forms(base(w)));
    var seen = {}, parts = [];
    list.forEach(function (x) {
      if (!x || seen[x]) return;
      seen[x] = 1;
      parts.push(x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    });
    if (!parts.length) return null;
    parts.sort(function (a, b) { return b.length - a.length; });
    return new RegExp("\\b(?:" + parts.join("|") + ")\\b", "gi");
  }

  /* 这句里到底有没有这个词（例句回填时用来判断句子取对没） */
  function hasWord(text, w) {
    var re = headRe(w);
    if (!re) return false;
    return re.test(String(text || ""));
  }

  function mark(en, word) {
    var t = String(en || "");
    var re = headRe(word);
    if (!re) return escHTML(t);
    var out = "", last = 0, m;
    while ((m = re.exec(t))) {
      out += escHTML(t.slice(last, m.index)) + "<mark>" + escHTML(m[0]) + "</mark>";
      last = m.index + m[0].length;
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    return out + escHTML(t.slice(last));
  }

  function escHTML(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* 返回 [{mine, en, zh, tag, src, y, p}]，第一条是收藏句（若有） */
  function pick(card, limit) {
    card = card || {};
    var out = [];
    var mine = String(card.ex || "").trim();
    if (mine) {
      out.push({
        mine: true, en: mine, zh: card.exZh || "", allZh: !!card.exZhAll,
        tag: "我收藏它时的那一句", src: card.exSrc || ""
      });
    }
    var hit = lookup(card.w);
    if (hit) {
      var nk = normKey(mine);
      for (var i = 0; i < hit.list.length; i++) {
        var x = hit.list[i] || {};
        if (!x.en) continue;
        /* 例句里连这个词都没有（有些标题句 / 词形没对上）就别拿来当例句 */
        if (!hasWord(x.en, card.w)) continue;
        if (nk && normKey(x.en) === nk) {
          if (out[0]) {
            if (!out[0].zh && x.zh) out[0].zh = x.zh;
            if (x.s) out[0].tag = "我收藏它时的那一句 · " + x.s;
            if (!out[0].src && x.y) out[0].src = srcLabel(x);
          }
          continue;
        }
        out.push({ en: x.en, zh: x.zh || "", tag: x.s || "", src: srcLabel(x), y: x.y, p: x.p });
        if (limit && out.length >= limit) break;
      }
    }
    return out;
  }

  function pages(n) { return Math.max(1, Math.ceil(n / PAGE)); }

  root.KY = root.KY || {};
  root.KY.sent = {
    PAGE: PAGE,
    base: base,
    forms: forms,
    headRe: headRe,
    hasWord: hasWord,
    lookup: lookup,
    pick: pick,
    pages: pages,
    mark: mark,
    srcLabel: srcLabel,
    normKey: normKey,
    hasBank: function () { return Object.keys(BANK).length > 0; },
    size: function () { return Object.keys(BANK).length; }
  };
})(typeof window !== "undefined" ? window : globalThis);
