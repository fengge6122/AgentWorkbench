/* test_srs_ui.js —— 背单词界面流程（node DOM 桩） */
const fs = require("fs");

function El(sel) {
  const e = {
    _sel: sel, _html: "", textContent: "", value: "", style: {}, dataset: {}, hidden: true,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    addEventListener() {}, removeEventListener() {}, scrollIntoView() {}, click() {}, remove() {}, appendChild() {},
    closest() { return this; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getAttribute() { return null; }, setAttribute() {},
    getBoundingClientRect() { return { left: 1, top: 1, width: 1, height: 1 }; }, offsetWidth: 100
  };
  Object.defineProperty(e, "innerHTML", { get() { return this._html; }, set(v) { this._html = String(v); } });
  return e;
}
const nodes = {};
const q = (s) => (nodes[s] = nodes[s] || El(s));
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
Object.defineProperty(global, "navigator", { value: { clipboard: { writeText: async () => {} } }, configurable: true, writable: true });
global.confirm = () => true;

const store = new Map();
global.localStorage = { get length() { return store.size }, key(i) { return Array.from(store.keys())[i] },
  getItem(k) { return store.has(k) ? store.get(k) : null }, setItem(k, v) { store.set(k, String(v)) }, removeItem(k) { store.delete(k) } };

const R = (p) => JSON.parse(fs.readFileSync("../_build/out/" + p, "utf8"));
global.window.__KY__ = {
  answerKey: R("answer_key.json"),
  wordbank: R("wordbank.json").map(w => [w.word, w.cefr, w.gloss, w.freq]),
  paperWords: R("paper_words.json").map(w => w.word),
  t46: R("translation_46.json")
};
require("./src/paper.js");
const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = window.KY.buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: [] });
const pid = paper.sections[1].texts[0].paragraphs[0].id;

store.set("ky2:p:2026-english-two", JSON.stringify({
  paper, marks: [], answers: {}, longs: [], rounds: [], elapsed: 0, mode: "do",
  vocab: [
    { id: "v1", headword: "foster", gloss: [{ zh: "培养；促进；收养（多义）" }], cefr: "B2", freq: 10, url: "u1", example: "drive foot traffic to local businesses and foster …" },
    { id: "v2", headword: "abruptly", gloss: [{ zh: "突然地" }], cefr: "B2", freq: 3, url: "u2", example: "before abruptly shutting down." },
    { id: "v3", headword: "foot traffic", gloss: [{ zh: "人流量、客流（高频）" }], cefr: "C1", freq: 6, url: "u3", example: "Street festivals drive foot traffic …" }
  ]
}));

require("./src/srs.js");
require("./src/app.js");

setTimeout(async () => {
  let fails = 0;
  const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
  const fire = (ds) => { const e = El("button"); e.dataset = ds; if (ds.id) e.id = ds.id; document._fire("click", { target: e }); };
  const srsState = () => JSON.parse(store.get("ky2:srs") || "{}");
  const cardOf = (w) => (srsState().cards || {})[w];
  const body = () => q("#srs-body")._html;

  console.log("[1] 打开背单词：从已标注生词建卡");
  fire({ id: "btn-srs" });
  ok(q("#srs").hidden === false, "全屏背诵层已打开");
  ok(/foster/.test(body()), "第一张卡是 foster（按加入顺序）");
  ok(/srs-blank|先自己回忆/.test(body()), "未揭晓前只有空白区，没有释义");
  ok(!/培养；促进/.test(body()), "未揭晓前不泄漏释义（主动回忆）");
  ok(q("#srs-new-limit").textContent === 20 || q("#srs-new-limit").textContent === "20", "新词上限默认 20");
  ok(q("#srs-rev-limit").textContent === 100 || q("#srs-rev-limit").textContent === "100", "复习上限默认 100");
  const db = srsState().cards;
  ok(Object.keys(db).length === 3, "生词库建了 3 张卡，实际 " + Object.keys(db).length);

  console.log("[2] 点击空白处展示释义");
  fire({ srs: "flip" });
  ok(/培养；促进/.test(body()), "释义已显示");
  ok(/本卷例句/.test(body()), "带本卷例句");
  ok(/词条 ↗/.test(body()), "带词条链接");
  ok(/srs-grades/.test(body()), "出现三档评级按钮");
  ok(/不认识[\s\S]*模糊[\s\S]*认识/.test(body()), "按钮顺序：不认识 / 模糊 / 认识");
  ok(/明天/.test(body()), "按钮上预告下次间隔（不认识→明天）");

  console.log("[3] 评级：认识 → 进入复习态并排期");
  fire({ srs: "g3" });
  const foster = cardOf("foster");
  ok(foster.st === 2, "foster 进入复习态");
  ok(foster.ivl >= 3 && foster.due > Date.now(), "已安排 " + foster.ivl + " 天后复习");
  ok(srsState().day[Object.keys(srsState().day)[0]].newDone === 1, "今日新学 +1");
  ok(!/srs-ans/.test(body()), "进入下一张时重新回到未揭晓状态");

  console.log("[4] 不认识 → 当天排队再现，且次日复习");
  fire({ srs: "flip" });
  fire({ srs: "g1" });
  const ab = cardOf("abruptly");
  ok(ab.ivl === 1, "abruptly 次日复习");
  ok(ab.lapses === 1, "记一次遗忘");
  const n1 = (body().match(/剩 (\d+) 张/) || [])[1];
  ok(+n1 >= 2, "忘记后当天重新入队，剩余 " + n1 + " 张");

  console.log("[5] 撤销");
  fire({ srs: "undo" });
  ok(cardOf("abruptly").lapses === 0, "撤销后 lapse 归零");
  ok(cardOf("abruptly").st === 0, "撤销后回到新词态");
  ok(/srs-ans/.test(body()), "撤销后仍显示释义，可重新评级");

  console.log("[6] 手动调数量");
  fire({ srs: "new-" });
  ok(srsState().cfg.newPerDay === 15, "新词上限 20 → 15");
  fire({ srs: "rev+" });
  ok(srsState().cfg.revPerDay === 120, "复习上限 100 → 120");
  fire({ srs: "new+" });
  ok(srsState().cfg.newPerDay === 20, "再调回 20");

  console.log("[7] 熟知与生词库");
  fire({ srs: "flip" });
  fire({ srs: "known" });
  const knownKeys = Object.keys(srsState().cards).filter(k => srsState().cards[k].st === 3);
  ok(knownKeys.length === 1, "有一张卡被标熟知：" + knownKeys.join(","));
  fire({ srs: "list" });
  const lb = body();
  ok(/生词库 3 张/.test(lb), "生词库显示总张数");
  ok(/已掌握 1/.test(lb), "统计已掌握 1 张");
  ok(/data-srs="retire"/.test(lb) && /data-srs="reset"/.test(lb) && /data-srs="del"/.test(lb), "每行有 熟知/重置/删");
  fire({ srs: "reset", w: "foster" });
  ok(cardOf("foster").st === 0, "重置后 foster 回到新词");
  fire({ srs: "del", w: "foot traffic" });
  ok(!cardOf("foot traffic"), "删除后卡片消失");

  console.log("[8] 关闭与状态持久化");
  fire({ srs: "close" });
  ok(q("#srs").hidden === true, "背诵层已关闭");
  ok(!!store.get("ky2:srs"), "调度状态已写入 localStorage");
  ok(srsState().day && Object.keys(srsState().day).length === 1, "按天记录学习量");

  console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 背单词流程全部通过");
  process.exit(fails ? 1 : 0);
}, 30);
