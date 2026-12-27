/* test_merge.js —— 防丢合并逻辑（这次事故的回归用例） */
const fs = require("fs");
global.window = globalThis;
const storeMap = new Map();
global.localStorage = {
  get length() { return storeMap.size; },
  key(i) { return Array.from(storeMap.keys())[i]; },
  getItem(k) { return storeMap.has(k) ? storeMap.get(k) : null; },
  setItem(k, v) { storeMap.set(k, String(v)); },
  removeItem(k) { storeMap.delete(k); }
};
global.document = { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} } };
URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
require("./src/store.js");
const S = globalThis.KY.store;

let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
const card = (w, st, extra) => Object.assign({ w, g: w, st, s: 0, ivl: 0, due: null, last: 0, reps: 0 }, extra || {});
const store = (cards, day, cfg) => ({ v: 1, cards, day: day || {}, cfg: cfg || { newPerDay: 20, revPerDay: 100, mix: 4 } });

console.log("[1] 本地全 NEW、文件有进度 → 保留进度");
{
  const local = store({ a: card("a", 0), b: card("b", 0) });
  const file = store({ a: card("a", 2, { s: 12, ivl: 4, reps: 2, last: 1000 }), b: card("b", 0) });
  const m = S.mergeSRS(local, file);
  ok(m.cards.a.st === 2 && m.cards.a.reps === 2, "a 的进度被保住");
  ok(Object.keys(m.cards).length === 2, "没有多出卡片");
}

console.log("[2] 本地有进度、文件全 NEW → 不被洗掉");
{
  const local = store({ a: card("a", 2, { reps: 3, last: 5000 }) });
  const file = store({ a: card("a", 0) });
  ok(S.mergeSRS(local, file).cards.a.st === 2, "本地进度优先");
}

console.log("[3] 两边词条不同 → 取并集");
{
  const local = store({ a: card("a", 2) });
  const file = store({ z: card("z", 2) });
  const m = S.mergeSRS(local, file);
  ok(Object.keys(m.cards).sort().join(",") === "a,z", "并集 a,z");
}

console.log("[4] 同状态取 last 更新的");
{
  const local = store({ a: card("a", 2, { last: 100 }) });
  const file = store({ a: card("a", 2, { last: 900 }) });
  ok(S.mergeSRS(local, file).cards.a.last === 900, "取后复习的那份");
}

console.log("[5] 熟知(3) 高于复习中(2)");
{
  const local = store({ a: card("a", 2, { last: 9999 }) });
  const file = store({ a: card("a", 3) });
  ok(S.mergeSRS(local, file).cards.a.st === 3, "熟知优先");
}

console.log("[6] day 计数取 max，不叠加");
{
  const local = store({}, { "2026-11-24": { newDone: 5, revDone: 0, g1: 0, g2: 0, g3: 5, gk: 0 } });
  const file = store({}, { "2026-11-24": { newDone: 8, revDone: 2, g1: 0, g2: 0, g3: 8, gk: 0 } });
  const m = S.mergeSRS(local, file);
  ok(m.day["2026-11-24"].newDone === 8 && m.day["2026-11-24"].revDone === 2, "取较大值");
  ok(m.day["2026-11-24"].newDone !== 13, "不是相加");
}

console.log("[7] cfg.newPerDay 不被重置回 20");
{
  const m = S.mergeSRS(store({}, {}, { newPerDay: 35, revPerDay: 100 }), store({}, {}, { newPerDay: 20, revPerDay: 100 }));
  ok(m.cfg.newPerDay === 35, "保留 35");
}

console.log("[8] mergeDoc：生词/长难句取并集，答案取非空");
{
  const local = { papers: { p: { vocab: [{ headword: "review" }], longs: [], answers: { "1": "A" }, marks: [], rounds: [], elapsed: 100 } } };
  const file = { papers: { p: { vocab: [{ headword: "review" }, { headword: "conduct" }], longs: [{ en: "Williams pointed" }], answers: { "2": "B" }, marks: [{ paraId: "x", start: 1, end: 2, kind: "b" }], rounds: [{ at: "t1" }], elapsed: 900 } }, srs: store({}), settings: {}, meta: {} };
  // 让 doc 有本地内容
  S.syncPaper("p", local.papers.p);
  const m = S.mergeDoc(file);
  ok(m.papers.p.vocab.length === 2, "生词并集去重 → 2");
  ok(m.papers.p.longs.length === 1, "长难句补进来");
  ok(m.papers.p.answers["1"] === "A" && m.papers.p.answers["2"] === "B", "答案两边都在");
  ok(m.papers.p.marks.length === 1, "标注补进来");
  ok(m.papers.p.elapsed === 900, "elapsed 取大");
}

console.log("[9] 空输入不崩");
{
  ok(S.mergeSRS(null, null).cards && Object.keys(S.mergeSRS(null, null).cards).length === 0, "两边都空");
  ok(S.mergeDoc({}).papers, "空文件");
}

console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 合并/防丢全部通过");
process.exit(fails ? 1 : 0);
