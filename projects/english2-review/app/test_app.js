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
global.getSelection = () => ({ rangeCount: 0, isCollapsed: true });
global.navigator = { clipboard: { writeText: async () => {} } };
global.confirm = () => true;
global.alert = () => {};
global.URL.createObjectURL = () => "blob:x";
global.URL.revokeObjectURL = () => {};
global.Blob = class { constructor() {} };

const store = new Map();
global.localStorage = {
  get length() { return store.size },
  key(i) { return Array.from(store.keys())[i] },
  getItem(k) { return store.has(k) ? store.get(k) : null },
  setItem(k, v) { store.set(k, String(v)) },
  removeItem(k) { store.delete(k) }
};

// ---- 准备数据：answers/t46/wordbank 从真实产物读；题库用 paper.js 从真实 docx 段落构建 ----
const ak = JSON.parse(fs.readFileSync("../_build/out/answer_key.json", "utf8"));
const wb = JSON.parse(fs.readFileSync("../_build/out/wordbank.json", "utf8"));
const pw = JSON.parse(fs.readFileSync("../_build/out/paper_words.json", "utf8"));
const t46 = JSON.parse(fs.readFileSync("../_build/out/translation_46.json", "utf8"));
global.window.__KY__ = {
  answerKey: ak,
  wordbank: wb.map(w => [w.word, w.cefr, w.gloss, w.freq]),
  paperWords: pw.map(w => w.word),
  t46
};

require("./src/paper.js");
const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = window.KY.buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: [] });
store.set("ky2:p:2026-english-two", JSON.stringify({
  paper, marks: [], answers: {}, ansAt: {}, vocab: [], longs: [], rounds: [], elapsed: 0, mode: "do"
}));

require("./src/srs.js");
require("./src/app.js");

setTimeout(() => {
  let fails = 0;
  const ok = (cond, msg) => { console.log((cond ? "  ✓ " : "  ✗ ") + msg); if (!cond) fails++; };
  const html = q("#paper")._html;

  console.log("[1] 首屏渲染");
  const qCount = (html.match(/data-q="/g) || []).length;
  const optCount = (html.match(/data-pick="/g) || []).length;
  ok(qCount === 45, "45 道题（实际 " + qCount + "）");
  ok(optCount === 20 * 4 + 20 * 4 + 5 * 7, "选项按钮数 " + optCount + "（应为 195）");
  ok(/Most of us strive for self-respect/.test(html), "完形原文已渲染");
  ok(/__1__/.test(html), "完形空号 __1__ 保留");

  console.log("[2] 作答：21 选 A（错，正解 D）、22 选 C（对）");
  const fire = (target) => { try { document._fire("click", { target }); } catch (e) { console.log("   [异常]", e.message, "\n", (e.stack||"").split("\n").slice(0,4).join("\n")); } };
  const btn = (ds) => { const e = El("button"); e.dataset = ds; if (ds.id) e.id = ds.id; return e; };
  fire(btn({ pick: "21", k: "A" }));
  fire(btn({ pick: "22", k: "C" }));
  ok(/已答 <b>2<\/b>\/45/.test(q("#hstat")._html), "顶栏已答 2/45");

  console.log("[3] 交卷 → 订正");
  fire(btn({ id: "btn-submit" }));
  const paper2 = q("#paper")._html;
  ok(/class="q right/.test(paper2), "22 题标记为 right");
  ok(/class="q wrong/.test(paper2), "21 题标记为 wrong");
  ok(/正确答案 <b class="ok">D<\/b>/.test(paper2), "21 题显示正确答案 D");
  const res = q("#modal")._html;
  ok(/class="score"/.test(res), "成绩弹窗出现");
  const scoreM = res.match(/class="score">([^<]*)<small>([^<]*)/) || [];
  ok(scoreM[1] === "2" && scoreM[2] === "/60", "得分 2/60（只答对 22 一题，其余空）实际 " + scoreM[1] + scoreM[2]);
  ok(/正确 1 · 错 1 · 空 43/.test(res), "统计行正确（1 对 / 1 错 / 43 空）");

  console.log("[4] 复盘 → 解析面板");
  fire(btn({ mode: "review" }));
  const paper3 = q("#paper")._html;
  ok(/data-ana="21"/.test(paper3), "复盘态出现【解析】按钮");
  ok(/mk-hit/.test(paper3), "定位句已在原文高亮（mk-hit）");
  fire(btn({ ana: "21" }));
  const ana = q("#modal")._html;
  ok(/细节题/.test(ana), "解析含题型");
  ok(/判型|拆句|定位/.test(ana), "解析含字段");
  ok(/偷换概念/.test(ana), "解析含选项归因");
  ok(/打开|定位原文/.test(ana), "解析含操作按钮");

  console.log("[5] 侧栏统计");
  ok(/总知识点/.test(q("#side")._html), "侧栏统计已渲染");

  console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 全部通过");
  process.exit(fails ? 1 : 0);
}, 60);
