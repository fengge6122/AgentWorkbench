/* store.js —— 本地持久化（目录句柄 + study.json）
 *
 * 设计要点：
 *  1) localStorage 仍是"同步镜像"，老代码一行不用改；文件是"真落盘"的那一份。
 *  2) 目录句柄存 IndexedDB，重开浏览器可静默恢复；权限掉了就提示一次"恢复写入"。
 *  3) 写文件：先写 study.json.bak（上一版）再写 study.json，避免半截文件。
 *  4) 只存用户数据（papers/srs/settings），题库从 docx 重建，所以文件小、可 diff。
 *  5) API Key 不写进文件。
 */
(function (root) {
  "use strict";

  var KB = "ky2:";
  var DB_NAME = "ky2db", STORE = "h", KEY = "dir";
  var doc = { schema: 2, updatedAt: 0, papers: {}, srs: null, bookSrs: null, rootSrs: null, senseSrs: null, settings: null, notes: {}, mypairs: [], meta: {}, comp: null };
  /* 词书：生词本走 srs（老字段，不动），另外两本各存一份，进度互不影响 */
  var BOOKS = ["hf", "ky"];
  var dirHandle = null, timer = null, writing = false, dirty = false;
  var status = { supported: false, mode: "none", name: "", lastSave: 0, error: "", needPermission: false };
  try { status.lastSave = +(localStorage.getItem(KB + "lastSave") || 0) || 0; } catch (e) {}
  var listeners = [];

  function ls(k, d) { try { var v = localStorage.getItem(KB + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function ss(k, v) { try { localStorage.setItem(KB + k, JSON.stringify(v)); } catch (e) {} }

  function emit() { listeners.forEach(function (f) { try { f(status); } catch (e) {} }); }

  /* ---- IndexedDB：只存目录句柄 ---- */
  function idb() {
    return new Promise(function (res, rej) {
      if (!root.indexedDB) { rej(new Error("no indexedDB")); return; }
      var r = root.indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbGet() {
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
        tx.onsuccess = function () { res(tx.result || null); };
        tx.onerror = function () { res(null); };
      });
    }).catch(function () { return null; });
  }
  function idbPut(v) {
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(STORE, "readwrite");
        if (v) tx.objectStore(STORE).put(v, KEY); else tx.objectStore(STORE).delete(KEY);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  /* ---- 从 localStorage 汇总成 doc ---- */
  function scanLocal() {
    doc.papers = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(KB + "p:") === 0) {
        try { doc.papers[k.slice((KB + "p:").length)] = JSON.parse(localStorage.getItem(k)); } catch (e) {}
      }
    }
    doc.srs = ls("srs", null);
    doc.bookSrs = {};
    BOOKS.forEach(function (b) {
      var v = ls("srs:" + b, null);
      if (v) doc.bookSrs[b] = v;
    });
    if (!Object.keys(doc.bookSrs).length) doc.bookSrs = null;
    doc.rootSrs = ls("roots", null);      /* 词根背诵进度（roots.js 独占写） */
    doc.senseSrs = ls("senses", null);    /* 义项背诵进度（senses.js 独占写） */
    doc.settings = stripSecret(ls("settings", {}));
    doc.notes = ls("wnotes", {});
    doc.mypairs = ls("mypairs", []) || [];
    doc.comp = ls("comp", null);          /* 作文训练（comp.js 独占写） */
    doc.updatedAt = (ls("meta", {}) || {}).updatedAt || 0;
  }
  function stripSecret(s) {
    if (!s) return s;
    var c = JSON.parse(JSON.stringify(s));
    delete c.apiKey;             // 不上传、不进文件
    return c;
  }
  /* 把 doc 写回 localStorage（文件更新后用它同步内存/旧代码） */
  function hydrate() {
    Object.keys(doc.papers || {}).forEach(function (id) { ss("p:" + id, doc.papers[id]); });
    if (doc.srs) ss("srs", doc.srs);
    if (doc.bookSrs) Object.keys(doc.bookSrs).forEach(function (b) { ss("srs:" + b, doc.bookSrs[b]); });
    if (doc.rootSrs) ss("roots", doc.rootSrs);
    if (doc.senseSrs) ss("senses", doc.senseSrs);
    if (doc.notes) ss("wnotes", doc.notes);
    if (doc.mypairs && doc.mypairs.length) ss("mypairs", doc.mypairs);
    if (doc.comp) ss("comp", doc.comp);
    if (doc.meta && doc.meta.imports) ss("imp", doc.meta.imports);
    if (doc.settings) {
      var keep = ls("settings", {});
      ss("settings", Object.assign({}, doc.settings, { apiKey: keep.apiKey || "" }));
    }
  }

  /* ---- 文件读写 ---- */
  function fileObj() {
    return { schema: 2, updatedAt: doc.updatedAt || Date.now(), papers: doc.papers, srs: doc.srs, bookSrs: doc.bookSrs,
             rootSrs: doc.rootSrs,
             senseSrs: doc.senseSrs,
             settings: stripSecret(doc.settings), notes: doc.notes || {}, mypairs: doc.mypairs || [],
             meta: doc.meta || {}, comp: doc.comp || null };
  }
  async function readText(name) {
    var fh = await dirHandle.getFileHandle(name).catch(function () { return null; });
    if (!fh) return null;
    return await (await fh.getFile()).text();
  }
  async function writeText(name, text) {
    var fh = await dirHandle.getFileHandle(name, { create: true });
    var w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }
  /* 写盘。失败一律显式报错（不再静默返回），并支持"写完后再补一次" */
  async function writeNow() {
    if (writing) { dirty = true; return false; }
    if (!dirHandle) { status.error = "还没设置数据目录"; emit(); return false; }
    if (status.mode !== "dir") { status.error = "no-permission"; emit(); return false; }
    writing = true; dirty = false;
    try {
      var prev = null;
      try { prev = await readText("study.json"); } catch (e) {}
      if (prev) { try { await writeText("study.json.bak", prev); } catch (e) {} }
      await writeText("study.json", JSON.stringify(fileObj(), null, 1));
      status.lastSave = Date.now();
      status.error = "";
      ss("lastSave", status.lastSave);
      snap(prev);                       // 逐小时留历史版本，可回滚
      emit();
      return true;
    } catch (e) {
      status.error = (e && e.name) || "写入失败";
      emit();
      return false;
    } finally {
      writing = false;
      if (dirty) setTimeout(function () { writeNow(); }, 60);
    }
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    dirty = true;
    timer = setTimeout(function () { timer = null; writeNow(); }, 800);
    /* 云端部署时把改动同步到 workers（cloud-sync.js 提供；本地单文件版为空） */
    if (root.KY && root.KY.cloud && root.KY.cloud.schedule) {
      try { root.KY.cloud.schedule(); } catch (e) {}
    }
  }

  /* ---- 历史快照：每小时最多一份，保留最近 40 份 ---- */
  async function snap(prevText) {
    if (!prevText) return;
    try {
      var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
      var name = "study-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
        "-" + p(d.getHours()) + ".json";
      var h = await dirHandle.getDirectoryHandle("history", { create: true });
      var exist = await h.getFileHandle(name, { create: false }).catch(function () { return null; });
      if (exist) return;                                  // 这个小时已存过
      var fh = await h.getFileHandle(name, { create: true });
      var w = await fh.createWritable();
      await w.write(prevText);
      await w.close();
      await prune(h);
    } catch (e) {}
  }
  async function prune(h) {
    try {
      var names = [];
      for await (var ent of h.values()) {
        if (ent.kind === "file" && /^study-\d{8}-\d{2}\.json$/.test(ent.name)) names.push(ent.name);
      }
      names.sort();
      while (names.length > 40) { try { await h.removeEntry(names.shift()); } catch (e) {} }
    } catch (e) {}
  }
  async function listHistory() {
    if (!dirHandle || status.mode !== "dir") return [];
    try {
      var h = await dirHandle.getDirectoryHandle("history", { create: false });
      var out = [];
      for await (var ent of h.values()) {
        if (ent.kind === "file" && /^study-\d{8}-\d{2}\.json$/.test(ent.name)) out.push(ent.name);
      }
      out.sort(); out.reverse();
      return out;
    } catch (e) { return []; }
  }
  async function readHistory(name) {
    var h = await dirHandle.getDirectoryHandle("history", { create: false });
    var fh = await h.getFileHandle(name);
    return JSON.parse(await (await fh.getFile()).text());
  }

  /* ---- 合并：文件 vs 本地，取"进度更深"的那份（用于冲突时不再二选一） ---- */
  function rank(c) { return c && c.st === 3 ? 3 : c && c.st === 2 ? 2 : 1; }
  function mergeSRS(a, b) {
    var out = JSON.parse(JSON.stringify(a || {}));
    out.cards = out.cards || {};
    var bc = (b && b.cards) || {};
    Object.keys(bc).forEach(function (k) {
      var x = out.cards[k], y = bc[k];
      if (!y) return;
      if (!x) { out.cards[k] = y; return; }
      var rx = rank(x), ry = rank(y);
      if (ry > rx || (ry === rx && (y.last || 0) > (x.last || 0))) out.cards[k] = y;
    });
    out.day = out.day || {};
    Object.keys((b && b.day) || {}).forEach(function (d) {
      var x = out.day[d] || {}, y = b.day[d] || {}, m = {};
      ["newDone", "revDone", "g1", "g2", "g3", "gk"].forEach(function (f) { m[f] = Math.max(x[f] || 0, y[f] || 0); });
      out.day[d] = m;
    });
    var cfg = Object.assign({}, (b && b.cfg) || {}, out.cfg || {});
    /* newPerDay 取两边较大值，避免"被重置回默认 20" */
    cfg.newPerDay = Math.max((a && a.cfg && a.cfg.newPerDay) || 0, (b && b.cfg && b.cfg.newPerDay) || 0) || 20;
    out.cfg = cfg;
    return out;
  }
  function mergePaper(x, y) {
    if (!x) return y; if (!y) return x;
    var out = Object.assign({}, y, x);           // 以本地为底
    var uniq = function (arr, key) {
      var seen = {}, r = [];
      (arr || []).forEach(function (v) {
        var k = key(v); if (!k || seen[k]) return; seen[k] = 1; r.push(v);
      });
      return r;
    };
    out.vocab = uniq((x.vocab || []).concat(y.vocab || []), function (v) { return String(v.headword || "").toLowerCase(); });
    out.longs = uniq((x.longs || []).concat(y.longs || []), function (v) {
      return String(v.en || v.text || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 100);
    });
    out.answers = Object.assign({}, (y.answers || {}), (x.answers || {}));
    out.etags = Object.assign({}, (y.etags || {}), (x.etags || {}));   /* 自定义错因：本地优先 */
    out.marks = uniq((x.marks || []).concat(y.marks || []), function (m) {
      return [m.paraId, m.start, m.end, m.kind].join("|");
    });
    out.annots = uniq((x.annots || []).concat(y.annots || []), function (a) {
      return [a.paraId, a.start, a.end, String(a.note || "").slice(0, 24)].join("|");
    });
    out.rounds = uniq((x.rounds || []).concat(y.rounds || []), function (r) { return String(r.at || r.time || ""); });
    out.elapsed = Math.max(x.elapsed || 0, y.elapsed || 0);
    out.seedV = Math.max(x.seedV || 0, y.seedV || 0);
    return out;
  }
  /* 单词笔记：按词取「改得更晚」的那份，两边独有都留下 */
  function mergeNotes(a, b) {
    var out = {};
    [a || {}, b || {}].forEach(function (src) {
      Object.keys(src).forEach(function (k) {
        var v = src[k]; if (!v) return;
        var cur = out[k];
        if (!cur || (v.at || 0) > (cur.at || 0)) out[k] = v;
      });
    });
    return out;
  }
  function mergePairs(a, b) {
    var out = [], seen = {};
    (a || []).concat(b || []).forEach(function (p) {
      if (!p || !p.a || !p.b) return;
      var k = String(p.a).toLowerCase() + "|" + String(p.b).toLowerCase();
      if (seen[k]) return;
      seen[k] = 1; out.push(p);
    });
    out.sort(function (x, y) { return (y.at || 0) - (x.at || 0); });
    return out;
  }
  /* 按 id 合并记录数组：同一条取 rev 大的；rev 相同取更新时间大的。历史不会被覆盖。 */
  function mergeById(x, y) {
    var idx = {}, out = [];
    (x || []).concat(y || []).forEach(function (it) {
      if (!it || !it.id) return;
      var at = idx[it.id];
      if (at == null) { idx[it.id] = out.length; out.push(it); return; }
      var cur = out[at];
      var dr = (it.rev || 0) - (cur.rev || 0);
      var t1 = it.updatedAt || it.submittedAt || 0;
      var t2 = cur.updatedAt || cur.submittedAt || 0;
      if (dr > 0 || (dr === 0 && t1 > t2)) out[at] = it;
    });
    out.sort(function (p, q) { return (p.createdAt || 0) - (q.createdAt || 0); });
    return out;
  }
  /* 范文覆盖层：按 qid 取新（rev 大 / at 新），不按数组合并 */
  function mergeEssays(a, b) {
    if (!a) return b || {};
    if (!b) return a;
    var out = {};
    Object.keys(a).forEach(function (k) { out[k] = a[k]; });
    Object.keys(b).forEach(function (k) {
      var x = a[k], y = b[k];
      if (!x) { out[k] = y; return; }
      var nx = (y.rev || 0) > (x.rev || 0) ||
        ((y.rev || 0) === (x.rev || 0) && (y.at || 0) > (x.at || 0));
      out[k] = nx ? y : x;
    });
    return out;
  }
  function mergeComp(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return {
      v: Math.max(a.v || 1, b.v || 1),
      attempts: mergeById(a.attempts, b.attempts),
      templates: mergeById(a.templates, b.templates),
      errors: mergeById(a.errors, b.errors),
      vocab: mergeById(a.vocab, b.vocab),
      improvements: mergeById(a.improvements, b.improvements),
      memos: mergeById(a.memos, b.memos),
      imports: mergeById(a.imports, b.imports),
      essays: mergeEssays(a.essays, b.essays),
      ui: Object.assign({}, b.ui || {}, a.ui || {})
    };
  }
  function mergeBooks(a, b) {
    if (!a && !b) return null;
    var out = {}, keys = {};
    Object.keys(a || {}).forEach(function (k) { keys[k] = 1; });
    Object.keys(b || {}).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) { out[k] = mergeSRS((a || {})[k], (b || {})[k]); });
    return out;
  }
  function mergeDoc(file) {
    var out = {
      schema: 2, updatedAt: Math.max(doc.updatedAt || 0, (file && file.updatedAt) || 0),
      papers: {}, srs: mergeSRS(doc.srs, file && file.srs),
      bookSrs: mergeBooks(doc.bookSrs, file && file.bookSrs),
      rootSrs: (doc.rootSrs || (file && file.rootSrs)) ? mergeSRS(doc.rootSrs, file && file.rootSrs) : null,
      senseSrs: (doc.senseSrs || (file && file.senseSrs)) ? mergeSRS(doc.senseSrs, file && file.senseSrs) : null,
      notes: mergeNotes(doc.notes, file && file.notes),
      mypairs: mergePairs(doc.mypairs, file && file.mypairs),
      settings: Object.assign({}, (file && file.settings) || {}, stripSecret(doc.settings) || {}),
      meta: Object.assign({}, (file && file.meta) || {}, doc.meta || {}),
      comp: mergeComp(doc.comp, file && file.comp)
    };
    var ids = {};
    Object.keys((file && file.papers) || {}).forEach(function (k) { ids[k] = 1; });
    Object.keys(doc.papers || {}).forEach(function (k) { ids[k] = 1; });
    Object.keys(ids).forEach(function (id) {
      out.papers[id] = mergePaper(doc.papers[id], (file && file.papers || {})[id]);
    });
    return out;
  }
  function adoptMerged(file) {
    var m = mergeDoc(file);
    doc.updatedAt = m.updatedAt || Date.now();
    doc.papers = m.papers; doc.srs = m.srs; doc.bookSrs = m.bookSrs || null; doc.rootSrs = m.rootSrs || null; doc.senseSrs = m.senseSrs || null; doc.settings = m.settings; doc.notes = m.notes || {};
    doc.mypairs = m.mypairs || []; doc.meta = m.meta; doc.comp = m.comp || null;
    hydrate(); stamp();
    return m;
  }

  /* ---- 对外 ---- */
  async function init() {
    status.supported = !!(root.showDirectoryPicker && root.indexedDB);
    scanLocal();
    var out = { status: status, conflict: null };
    if (!status.supported) { emit(); return out; }
    try {
      dirHandle = await idbGet();
      if (!dirHandle) { emit(); return out; }
      status.name = dirHandle.name || "";
      var perm = await dirHandle.queryPermission({ mode: "readwrite" });
      if (perm === "granted") {
        var txt = await readText("study.json");
        if (!txt) {                       // 空目录：把本地现有数据落盘（等于迁移）
          status.mode = "dir"; await writeNow();
        } else {
          var file = JSON.parse(txt);
          status.mode = "dir";
          if ((file.updatedAt || 0) > (doc.updatedAt || 0) + 1000) {
            out.conflict = { file: file, localAt: doc.updatedAt || 0, fileAt: file.updatedAt || 0 };
          } else {
            /* 本地镜像只是降级缓存，可能因为配额满而落后于文件：
               一律先合并（取更深的那份）再写，绝不让旧镜像把新数据盖掉 */
            adoptMerged(file);
            await writeNow();
          }
        }
      } else {
        status.mode = "need-permission";
        status.needPermission = true;
      }
    } catch (e) {
      status.error = (e && e.message) || "";
    }
    emit();
    return out;
  }

  async function connect() {
    if (!root.showDirectoryPicker) throw new Error("这个浏览器不支持选择本地目录（请用 Chrome / Edge）");
    dirHandle = await root.showDirectoryPicker({ mode: "readwrite", id: "ky2data" });
    await idbPut(dirHandle);
    status.name = dirHandle.name || "";
    status.mode = "dir";
    status.needPermission = false;
    var txt = await readText("study.json");
    if (txt) {
      var file = JSON.parse(txt);
      if ((file.updatedAt || 0) > (doc.updatedAt || 0) + 1000) {
        status.lastSave = 0; emit();
        return { conflict: { file: file, fileAt: file.updatedAt || 0, localAt: doc.updatedAt || 0 } };
      }
      adoptMerged(file);                  /* 合并而不是覆盖：文件里的更深进度不能被丢掉 */
    }
    await writeNow();
    emit();
    return { conflict: null };
  }

  async function requestPermission() {
    if (!dirHandle) return false;
    try {
      var p = await dirHandle.requestPermission({ mode: "readwrite" });
      if (p !== "granted") return false;
      status.mode = "dir"; status.needPermission = false;
      var txt = await readText("study.json");
      if (txt) {
        var file = JSON.parse(txt);
        if ((file.updatedAt || 0) > (doc.updatedAt || 0) + 1000) {
          emit();
          return { conflict: { file: file, fileAt: file.updatedAt || 0, localAt: doc.updatedAt || 0 } };
        }
        adoptMerged(file);                /* 同 init：权限恢复后也是合并，不覆盖 */
      }
      await writeNow();
      return true;
    } catch (e) {
      status.error = e.name || "";
      emit();
      return false;
    }
  }

  function adopt(file) {
    if (!file || typeof file !== "object") throw new Error("文件格式不对");
    doc.schema = file.schema || 2;
    doc.papers = file.papers || {};
    doc.srs = file.srs || null;
    doc.bookSrs = file.bookSrs || null;
    doc.rootSrs = file.rootSrs || null;
    doc.senseSrs = file.senseSrs || null;
    doc.settings = file.settings || {};
    doc.notes = file.notes || {};
    doc.mypairs = file.mypairs || [];
    doc.updatedAt = file.updatedAt || Date.now();
    doc.meta = file.meta || {};
    doc.comp = file.comp || null;
    hydrate();
    ss("meta", { updatedAt: doc.updatedAt });
  }

  function stamp() { doc.updatedAt = Date.now(); ss("meta", { updatedAt: doc.updatedAt }); }
  function syncPaper(id, obj) {
    if (!id) return;
    doc.papers[id] = obj;
    stamp(); schedule();
  }
  function syncSRS(obj) { doc.srs = obj; stamp(); schedule(); }
  function syncBook(id, obj) {
    if (!id) return;
    doc.bookSrs = doc.bookSrs || {};
    doc.bookSrs[id] = obj;
    stamp(); schedule();
  }
  function syncRoots(obj) { doc.rootSrs = obj; stamp(); schedule(); }
  function syncSenses(obj) { doc.senseSrs = obj; stamp(); schedule(); }
  function syncNotes(obj) { doc.notes = obj || {}; stamp(); schedule(); }
  function syncPairs(obj) { doc.mypairs = obj || []; stamp(); schedule(); }
  function syncComp(obj) { doc.comp = obj || null; stamp(); schedule(); }
  function syncSettings(obj) { doc.settings = stripSecret(obj); stamp(); schedule(); }
  /* 导入的卷（docx + 答案库）：存在 meta.imports 里，跟 study.json 一起走 */
  function syncImports(obj) {
    doc.meta = doc.meta || {};
    doc.meta.imports = obj || {};
    stamp(); schedule();
  }

  function snapshot() { return fileObj(); }

  function exportAll() {
    var blob = new Blob([JSON.stringify(fileObj(), null, 1)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "study-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  async function importAll(file) {
    var txt = await file.text();
    var obj = JSON.parse(txt);
    adopt(obj);
    if (status.mode === "dir") await writeNow();
    return { papers: Object.keys(doc.papers).length };
  }

  function on(f) { listeners.push(f); }
  function getStatus() { return Object.assign({}, status); }

  try { scanLocal(); } catch (e) {}   // 模块加载即可快照，不依赖 init

  root.KY = root.KY || {};
  root.KY.store = {
    init: init, connect: connect, requestPermission: requestPermission,
    writeNow: writeNow, syncPaper: syncPaper, syncSRS: syncSRS, syncBook: syncBook, syncRoots: syncRoots, syncSenses: syncSenses, syncSettings: syncSettings, syncNotes: syncNotes,
    syncPairs: syncPairs,
    syncComp: syncComp,
    adopt: adopt, adoptFromFile: function (f) { return importAll(f); },
    adoptMerged: adoptMerged, mergeDoc: mergeDoc, mergeSRS: mergeSRS,
    listHistory: listHistory, readHistory: readHistory,
    exportAll: exportAll, snapshot: snapshot, on: on, getStatus: getStatus, syncImports: syncImports,
    mergeNotes: mergeNotes, _doc: function () { return doc; }
  };
})(typeof window !== "undefined" ? window : globalThis);
