/* docx.js —— 纯前端解析 .docx（ZIP + 原生 DecompressionStream），零依赖
   产出 paragraphs:[{text, bold, underline, img}] 与 images:[dataURL] */
(function (root) {
  "use strict";
  var W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  var A = "http://schemas.openxmlformats.org/drawingml/2006/main";
  var R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function str(b, o, n) { return new TextDecoder("utf-8").decode(b.subarray(o, o + n)); }

  function findEOCD(b) {
    for (var i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) return i;
    }
    return -1;
  }

  function readDirectory(b) {
    var eo = findEOCD(b);
    if (eo < 0) throw new Error("不是有效的 zip/docx 文件");
    var count = u16(b, eo + 10), off = u32(b, eo + 16), entries = {};
    for (var i = 0; i < count; i++) {
      if (u32(b, off) !== 0x02014b50) break;
      var method = u16(b, off + 10);
      var csize = u32(b, off + 20), usize = u32(b, off + 24);
      var nl = u16(b, off + 28), el = u16(b, off + 30), cl = u16(b, off + 32);
      var lho = u32(b, off + 42);
      var name = str(b, off + 46, nl);
      entries[name] = { method: method, csize: csize, usize: usize, lho: lho };
      off += 46 + nl + el + cl;
    }
    return entries;
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined")
      throw new Error("当前浏览器不支持 DecompressionStream，请用 Chrome / Edge 打开本页");
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function entryData(b, e) {
    var nl = u16(b, e.lho + 26), el = u16(b, e.lho + 28);
    var start = e.lho + 30 + nl + el;
    var raw = b.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8) return await inflateRaw(raw);
    throw new Error("不支持的压缩方式 " + e.method);
  }

  function b64(bytes) {
    var s = "", chunk = 8192;
    for (var i = 0; i < bytes.length; i += chunk)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }

  function mime(name) {
    if (/\.png$/i.test(name)) return "image/png";
    if (/\.gif$/i.test(name)) return "image/gif";
    if (/\.svg$/i.test(name)) return "image/svg+xml";
    return "image/jpeg";
  }

  async function parse(file) {
    var b = new Uint8Array(await file.arrayBuffer());
    return await parseBytes(b);
  }

  async function parseBytes(b) {
    var dir = readDirectory(b);
    var docEntry = dir["word/document.xml"];
    if (!docEntry) throw new Error("docx 里找不到 word/document.xml");
    var xml = new TextDecoder("utf-8").decode(await entryData(b, docEntry));

    // 关系表：rId -> word/media/xxx
    var rels = {};
    if (dir["word/_rels/document.xml.rels"]) {
      var rxml = new TextDecoder("utf-8").decode(await entryData(b, dir["word/_rels/document.xml.rels"]));
      var rdoc = new DOMParser().parseFromString(rxml, "application/xml");
      Array.prototype.forEach.call(rdoc.getElementsByTagNameNS("*", "Relationship"), function (r) {
        rels[r.getAttribute("Id")] = r.getAttribute("Target").replace(/^\/?word\//, "").replace(/^\.\.\//, "");
      });
    }

    var doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("document.xml 解析失败");
    var body = doc.getElementsByTagNameNS(W, "body")[0];
    var paragraphs = [], images = [], imgUsed = {};

    Array.prototype.forEach.call(body.childNodes, function (node) {
      if (node.nodeType !== 1) return;
      var tag = node.localName;
      if (tag !== "p") return;
      var text = "", bold = false, underline = false, imgs = [];
      Array.prototype.forEach.call(node.getElementsByTagNameNS(W, "r"), function (r) {
        var rPr = r.getElementsByTagNameNS(W, "rPr")[0];
        if (rPr) {
          var bEl = rPr.getElementsByTagNameNS(W, "b")[0];
          if (bEl && bEl.getAttributeNS(W, "val") !== "0" && bEl.getAttributeNS(W, "val") !== "false") bold = true;
          var uEl = rPr.getElementsByTagNameNS(W, "u")[0];
          if (uEl && uEl.getAttributeNS(W, "val") !== "none") underline = true;
        }
        Array.prototype.forEach.call(r.getElementsByTagNameNS(W, "t"), function (t) { text += t.textContent; });
        Array.prototype.forEach.call(r.getElementsByTagNameNS(A, "blip"), function (bl) {
          var id = bl.getAttributeNS(R, "embed");
          if (id && rels[id] && !imgUsed[id]) { imgUsed[id] = 1; imgs.push(rels[id]); }
        });
      });
      if (!text.trim() && !imgs.length) return;
      paragraphs.push({ text: text, bold: bold, underline: underline, img: imgs.length > 0, _imgs: imgs });
    });

    // 真正取图片字节（按段落顺序编号，供分类器按 imgIndex 取）
    var realImages = [];
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i];
      if (!p._imgs || !p._imgs.length) continue;
      for (var j = 0; j < p._imgs.length; j++) {
        var nm = "word/" + p._imgs[j], ent2 = dir[nm];
        if (!ent2) { realImages.push(""); continue; }
        var bytes = await entryData(b, ent2);
        realImages.push("data:" + mime(nm) + ";base64," + b64(bytes));
      }
      p.imgIndex = realImages.length - p._imgs.length;
      delete p._imgs;
    }
    return { paragraphs: paragraphs, images: realImages };
  }

  root.KY = root.KY || {};
  root.KY.docx = { parse: parse, parseBytes: parseBytes, _zip: { readDirectory: readDirectory, entryData: entryData } };
})(window);
