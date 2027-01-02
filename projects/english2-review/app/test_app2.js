/* 第二轮：标注渲染 / 生词跨模式保留 / 二刷 / 打卡清单 / 长难句格式 */
const fs = require("fs");

function El(sel) {
  const e = {
    _sel: sel, _html: "", textContent: "", value: "", style: {}, dataset: {}, hidden: true,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    addEventListener() {}, removeEventListener() {}, scrollIntoView() {}, click() {}, remove() {}, appendChild() {},
    closest(sel) { if (/data-del/.test(sel || "")) return this.dataset.del != null ? this : null; return this; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getAttribute() { return null; }, setAttribute() {},
    getBoundingClientRect() { return { left: 1, top: 1, width: 1, height: 1 }; }, offsetWidth: 100
  };
  Object.defineProperty(e, "innerHTML", { get() { return this._html; }, set(v) { this._html = String(v); } });
  return e;
}
const nodes = {};
const q = (s) => (nodes[s] = nodes[s] || El(s));
let clip = "";
global.document = {
  readyState: "complete", body: { classList: El("body").classList, appendChild() {}, innerHTML: "" },
  querySelector: q, querySelectorAll: () => [],
  addEventListener(t, f) { (this._h = this._h || {}), ((this._h[t] = this._h[t] || []).push(f)); },
  createElement: () => El("div"),
  _fire(t, ev) { ((this._h && this._h[t]) || []).forEach(f => f(ev)); }
};
global.window = global;
global.window.scrollTo = () => {};
global.getSelection = () => ({ rangeCount: 0, isCollapsed: true });
Object.defineProperty(global, "navigator", { value: { clipboard: { writeText: async (t) => { clip = t; } } }, configurable: true, writable: true });
global.confirm = () => true;
global.URL.createObjectURL = () => "blob:x";
global.URL.revokeObjectURL = () => {};
const store = new Map();
global.localStorage = { get length() { return store.size }, key(i) { return Array.from(store.keys())[i] },
  getItem(k) { return store.has(k) ? store.get(k) : null }, setItem(k, v) { store.set(k, String(v)) }, removeItem(k) { store.delete(k) } };

const R = (p) => JSON.parse(fs.readFileSync("../_build/out/" + p, "utf8"));
const ak = R("answer_key.json"), wb = R("wordbank.json"), pw = R("paper_words.json"), t46 = R("translation_46.json");
global.window.__KY__ = { answerKey: ak, wordbank: wb.map(w => [w.word, w.cefr, w.gloss, w.freq]), paperWords: pw.map(w => w.word), t46 };

require("./src/paper.js");
const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = window.KY.buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: [] });
const t1p1 = paper.sections[1].texts[0].paragraphs[0].id;

store.set("ky2:p:2026-english-two", JSON.stringify({
  paper,
  marks: [{ paraId: t1p1, start: 0, end: 12, type: "bold" }, { paraId: t1p1, start: 20, end: 32, type: "underline" }],
  answers: { "21": "A", "22": "C" },
  vocab: [{ id: "v1", headword: "commission", paraId: t1p1, start: 40, end: 50,
            gloss: [{ zh: "委托" }, { zh: "委员会", tag: "多义" }], cefr: "B2", freq: 45,
            url: "https://example.com", source: "paper", example: "…" }],
  longs: [{ id: "l1", paraId: t1p1, text: t46[0].en, chunks: t46[0].chunks, translation: t46[0].translation, verified: true }],
  rounds: [{ at: 1, answers: { "21": "D" }, score: 2, total: 60, spent: 100, n: 1 }],
  elapsed: 0, mode: "do"
}));

require("./src/srs.js");
require("./src/app.js");

setTimeout(async () => {
  let fails = 0;
  const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
  const fire = (ds) => { const e = El("button"); e.dataset = ds; if (ds.id) e.id = ds.id; document._fire("click", { target: e }); };

  console.log("[1] 标注与生词渲染");
  const h = q("#paper")._html;
  ok(/class="mk-bold"/.test(h), "加粗标注已渲染");
  ok(/class="mk-underline"/.test(h), "下划线标注已渲染");
  ok(!/data-vocab="/.test(h), "做题模式不显示生词高亮（干净卷面）");

  console.log("[2] 复盘侧栏统计");
  fire({ mode: "review" });
  ok(/data-vocab="0"/.test(q("#paper")._html), "复盘模式生词高亮出现");
  const side = q("#side")._html;
  ok(/总知识点/.test(side), "侧栏有总知识点");
  ok(/单词去重<\/span><b>1<\/b>/.test(side), "单词去重 = 1");
  ok(/长难句<\/span><b>1<\/b>/.test(side), "长难句 = 1");
  ok(/class="big">2</.test(side), "总知识点 = 2");

  console.log("[3] 打卡清单");
  fire({ id: "btn-list" });
  await new Promise(r => setTimeout(r, 20));
  ok(/单词去重后共 1 个，长难句 1 道，总知识点 2 个/.test(clip), "清单抬头正确");
  ok(/commission = 委托；委员会（多义）；/.test(clip), "清单词条格式正确：" + clip.split("\n")[1].slice(0, 40));

  console.log("[4] 长难句格式化输出");
  fire({ tab: "lo" });
  const lo = q(".side-body")._html;
  const t = (lo.match(/【[^】]+】/g) || []);
  ok(t.length >= 3, "成分标记数量 " + t.length);
  ok(/\[.*\]【主语.*】/.test(lo) || /【主语[^】]*】/.test(lo), "含主语成分标记");
  ok(/翻译：/.test(lo), "含整句翻译");

  console.log("[5] 二刷：隐藏标注");
  fire({ id: "btn-again" });
  const h2 = q("#paper")._html;
  ok(!/class="mk-bold"/.test(h2), "二刷正文不再显示加粗");
  ok(!/data-vocab="/.test(h2), "二刷不显示生词高亮");
  ok(!/class="opt picked"/.test(h2), "二刷答案已清空");
  ok(/二刷/.test(q("#hstat")._html), "顶栏显示二刷模式");

  console.log("[6] 单篇练习（范围）");
  const text2 = paper.sections[1].texts[1];
  document._fire("change", { target: { id: "scope", value: "b:" + text2.id } });
  const scoped = q("#paper")._html;
  ok(/data-q="26"/.test(scoped), "单篇模式显示 Text 2 的题（26）");
  ok(!/data-q="21"/.test(scoped) && !/data-q="1"/.test(scoped), "其他篇与完形不再渲染");
  ok(/已答 <b>0<\/b>\/5/.test(q("#hstat")._html), "题量统计按范围 = 5 题");
  ok(/Text 4/.test(q("#scope")._html), "范围下拉包含 Text 1-4");
  const rec = JSON.parse(store.get("ky2:p:2026-english-two"));
  ok(rec.scope === "b:" + text2.id, "范围已持久化");

  console.log("[7] 导航按篇分组");
  document._fire("change", { target: { id: "scope", value: "all" } });
  let nav = q("#nav")._html;
  ok((nav.match(/nav-grp/g) || []).length === 4, "阅读 A 有 4 个篇目分组");
  ok(!/data-goto="21"/.test(nav), "未展开时不显示阅读题号");
  fire({ grp: paper.sections[1].texts[0].id });
  nav = q("#nav")._html;
  ok(/data-goto="21"/.test(nav) && /data-goto="25"/.test(nav), "点开 Text 1 后出现 21-25");
  ok(!/data-goto="31"/.test(nav), "Text 3 仍折叠（Text 2 因单篇定位自动展开，属预期）");

  console.log("[8] 历史记录保留与删除");
  fire({ id: "btn-hist" });
  ok(/hrow/.test(q("#modal")._html), "记录弹窗列出历史");
  fire({ delround: 0 });
  ok(JSON.parse(store.get("ky2:p:2026-english-two")).rounds.length === 0, "删除后记录数为 0");
  ok(/还没有记录/.test(q("#modal")._html), "空记录提示");

  console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 全部通过");
  process.exit(fails ? 1 : 0);
}, 80);
