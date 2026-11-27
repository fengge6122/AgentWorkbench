/* text.js —— 纯文本小工具（可在 node 里测） */
(function (root) {
  "use strict";
  var WORD = /[A-Za-z'\u2019\-]/;

  /* 给定段落文本和字符位置，扩成一个单词的区间；命中标点/空白则返回 null */
  function wordBounds(text, pos, opt) {
    opt = opt || {};
    var maxLen = opt.maxLen || 40;
    if (!text) return null;
    pos = Math.max(0, Math.min(text.length, pos));
    var a = pos, b = pos;
    if (!WORD.test(text[pos] || "") && pos > 0 && WORD.test(text[pos - 1])) {
      a = b = pos;                       // 点在词尾右侧，向左贴
    }
    while (a > 0 && WORD.test(text[a - 1])) a--;
    while (b < text.length && WORD.test(text[b])) b++;
    while (b > a && !WORD.test(text[b - 1])) b--;     // 去掉尾部空白/标点
    while (a < b && !WORD.test(text[a])) a++;
    var w = text.slice(a, b);
    if (!w || w.length > maxLen) return null;
    if (!/[A-Za-z]{2}/.test(w)) return null;
    return { start: a, end: b, text: w };
  }

  root.KY = root.KY || {};
  root.KY.text = { wordBounds: wordBounds };
})(typeof window !== "undefined" ? window : globalThis);
