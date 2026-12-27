/* pdftext.js —— 用 pdf.js 提取 PDF 文本（内嵌，离线可用）
 * 输入：Uint8Array；输出：{pages:[lines], text}
 * 行重建：同一 y 的 item 按 x 排，间距大于字高 22% 且两侧是字母数字时补空格。
 */
(function (root) {
  "use strict";

  function initWorker() {
    if (root.pdfjsLib && root.__PDF_WORKER_SRC__ && !root.pdfjsLib.__workerReady) {
      try {
        var blob = new Blob([root.__PDF_WORKER_SRC__], { type: "text/javascript" });
        root.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
        root.pdfjsLib.__workerReady = true;
      } catch (e) {}
    }
  }

  function linesOf(items) {
    var rows = {};
    items.forEach(function (it) {
      if (!it.str) return;
      var y = Math.round(it.transform[5]);
      (rows[y] = rows[y] || []).push({
        x: it.transform[4], s: it.str,
        w: it.width || 0, h: Math.abs(it.transform[3]) || 10
      });
    });
    return Object.keys(rows).map(Number).sort(function (a, b) { return b - a; }).map(function (k) {
      var arr = rows[k].sort(function (a, b) { return a.x - b.x; });
      var out = "";
      for (var i = 0; i < arr.length; i++) {
        var cur = arr[i];
        if (i > 0) {
          var prev = arr[i - 1];
          var gap = cur.x - (prev.x + prev.w);
          if (gap > Math.max(1.2, prev.h * 0.22) && /[A-Za-z0-9]$/.test(out) && /^[A-Za-z0-9]/.test(cur.s)) out += " ";
        }
        out += cur.s;
      }
      return out.trim();
    }).filter(Boolean);
  }

  async function extract(bytes, onProgress) {
    initWorker();
    if (!root.pdfjsLib) throw new Error("PDF 解析库没加载");
    var doc = await root.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    var pages = [], text = "";
    for (var p = 1; p <= doc.numPages; p++) {
      var page = await doc.getPage(p);
      var tc = await page.getTextContent();
      var lines = linesOf(tc.items);
      pages.push(lines);
      text += lines.join("\n") + "\n\n";
      if (onProgress && p % 5 === 0) onProgress(p, doc.numPages);
      page.cleanup();
    }
    return { pages: pages, text: text, numPages: doc.numPages };
  }

  root.KY = root.KY || {};
  root.KY.pdftext = { extract: extract };
})(typeof window !== "undefined" ? window : globalThis);
