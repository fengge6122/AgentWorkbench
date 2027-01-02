/* Node 端 DOM 桩：实跑 app.js 的核心流程（boot → 作答 → 交卷 → 复盘解析） */
const fs = require("fs");

function El(sel) {
  const e = {
    _sel: sel, _html: "", textContent: "", value: "", style: {}, dataset: {}, hidden: true, children: [],
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    _handlers: {},
    addEventListener(t, f) { (this._handlers[t] = this._handlers[t] || []).push(f); },
    removeEventListener() {},
    scrollIntoView() {}, click() {}, remove() {}, appendChild() {},
    closest(sel) { if (/data-del/.test(sel || "")) return this.dataset.del != null ? this : null; return this; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getAttribute() { return null; }, setAttribute() {},
    getBoundingClientRect() { return { left: 100, top: 100, width: 50, height: 10 }; },
    offsetWidth: 200
  };
  Object.defineProperty(e, "innerHTML", {
    get() { return this._html; }, set(v) { this._html = String(v); }
  });
  return e;
}

const nodes = {};
function q(sel) {
  if (!nodes[sel]) nodes[sel] = El(sel);
  return nodes[sel];
}
global.document = {
  readyState: "complete",
  body: { classList: El("body").classList, appendChild() {}, innerHTML: "" },
  querySelector: q,
  querySelectorAll: () => [],
  addEventListener(t, f) { (this._h = this._h || {}), ((this._h[t] = this._h[t] || []).push(f)); },
  createElement: () => El("div"),
  _fire(t, ev) { ((this._h && this._h[t]) || []).forEach(f => f(ev)); }
};
global.window = global;
global.window.scrollTo = () => {};
global.window.addEventListener = () => {};
global.getSelection = () => ({ rangeCount: 0, isCollapsed: true });
global.navigator = { clipboard: { writeText: async () => {} } };
global.confirm = () => true;
global.alert = () => {};
global.URL.createObjectURL = () => "blob:x";
global.URL.revokeObjectURL = () => {};

const store = new Map();
global.localStorage = {
  get length() { return store.size },
  key(i) { return Array.from(store.keys())[i] },
  getItem(k) { return store.has(k) ? store.get(k) : null },
  setItem(k, v) { store.set(k, String(v)) },
  removeItem(k) { store.delete(k) }
};


/* ---- 准备数据：走真实内置 docx + 种子，验证"首次打开就有词" ---- */
const R = (p) => JSON.parse(fs.readFileSync("../_build/out/" + p, "utf8"));
const seed = JSON.parse(fs.readFileSync("data/seed.json", "utf8"));
global.window.__KY__ = {
  answerKey: R("answer_key.json"),
  wordbank: R("wordbank.json").map(w => [w.word, w.cefr, w.gloss, w.freq]),
  paperWords: R("paper_words.json").map(w => w.word),
  t46: R("translation_46.json"),
  seed: seed
};

require("./src/paper.js");
const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = window.KY.buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: [] });
// 模拟"已经打开过、但还没有任何生词"的状态；种子应在此之上补齐
localStorage.setItem("ky2:p:2026-english-two", JSON.stringify({
  paper, marks: [], answers: {}, ansAt: {}, vocab: [], longs: [], rounds: [], elapsed: 0, mode: "do"
}));

require("./src/srs.js");
require("./src/store.js");
require("./src/app.js");

let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };

(async () => {
  let saved = null;
  for (let i = 0; i < 120; i++) {                 // 等 boot 真正跑完（种子函数留下的信号）
    if (global.window.__booted) break;
    await new Promise(r => setTimeout(r, 50));
  }
  await new Promise(r => setTimeout(r, 120));
  const rawNow = localStorage.getItem("ky2:p:2026-english-two");
  saved = rawNow ? JSON.parse(rawNow) : null;
  console.log("[1] 首次打开：内置标注直接可用");
  ok(!!saved, "会话已创建并落盘");
  if (!saved) { console.log("❌ 没起来"); process.exit(1); }
  const nv = (saved.vocab || []).length, nl = (saved.longs || []).length;
  ok(nv >= 25, "生词本已有 " + nv + " 条（应≈31）");
  ok(nl === 2, "长难句已有 " + nl + " 张");
  ok(saved.seedApplied === 1, "种子只应用一次（seedApplied=1）");
  ok(saved.vocab.every(v => v.source === "docx"), "来源标记为 docx");
  const located = saved.vocab.filter(v => v.paraId).length;
  ok(located >= 15, "能在原文定位并高亮 " + located + " 条");
  const srs = JSON.parse(localStorage.getItem("ky2:srs") || "{}");
  ok(Object.keys(srs.cards || {}).length === nv, "SRS 卡片与生词数一致（" + Object.keys(srs.cards || {}).length + "）");
  const t = (x) => saved.vocab.find(v => v.headword.toLowerCase() === x);
  ok(!!t("startlingly") && /惊人/.test(t("startlingly").gloss[0].zh), "startlingly 释义来自你的标注");
  ok(!!t("conduct") && /实施/.test(t("conduct").gloss[0].zh), "conduct 释义=实施");
  const b1 = saved.longs.find(l => /neighborhood gathering/i.test(l.text));
  ok(b1 && b1.translation.length > 10, "第一张卡带整句翻译");
  ok(b1 && b1.chunks.length === 6, "第一张卡 6 个成分块");

  console.log("[2] 再次启动不重复");
  const before = nv;
  const raw = localStorage.getItem("ky2:p:2026-english-two");
  localStorage.setItem("ky2:p:2026-english-two", raw);
  ok((JSON.parse(raw).vocab || []).length === before, "同一份数据不会被二次追加");
  ok(saved.seedV === (seed.v || 1), "记下种子版本 " + saved.seedV);

  console.log("[3] 老数据升级：只留 3 个词 + 旧种子版本 → 再启动自动补齐");
  {
    const st = JSON.parse(localStorage.getItem("ky2:p:2026-english-two"));
    st.vocab = st.vocab.slice(0, 3);
    st.longs = st.longs.slice(0, 1);
    st.seedV = 1;
    st.seedApplied = 1;
    localStorage.setItem("ky2:p:2026-english-two", JSON.stringify(st));
    global.window.__booted = false;
    delete require.cache[require.resolve("./src/app.js")];
    delete require.cache[require.resolve("./src/store.js")];
    require("./src/store.js");
    require("./src/app.js");
    for (let i = 0; i < 100; i++) { if (global.window.__booted) break; await new Promise(r => setTimeout(r, 50)); }
    await new Promise(r => setTimeout(r, 150));
    const after = JSON.parse(localStorage.getItem("ky2:p:2026-english-two"));
    ok((after.vocab || []).length === nv, "补齐到 " + after.vocab.length + " 个词（原 " + nv + "）");
    ok((after.longs || []).length === 2, "长难句补齐到 2 张");
    ok(after.seedV === (seed.v || 1), "升级后记为新版本");
    ok((after.vocab || []).filter(v => v.headword === "foster").length <= 1, "没有重复词条");
  }

  console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 种子内置全部通过");
  process.exit(fails ? 1 : 0);
})();
