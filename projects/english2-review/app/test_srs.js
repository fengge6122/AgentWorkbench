/* test_srs.js —— 调度器单测（node，无 DOM） */
require("./src/srs.js");
const S = globalThis.KY.srs;
const DAY = S.DAY;

let fails = 0;
function ok(cond, msg) {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg);
  if (!cond) fails++;
}

console.log("[1] 新词评级 → 首次间隔");
const t0 = new Date("2026-03-01T09:00:00+08:00").getTime();
const good = S.grade(S.newCard({ w: "foster" }), 3, t0).card;
ok(good.st === S.REVIEW, "认识后进入复习态");
ok(good.ivl >= 3 && good.ivl <= 6, "认识 → 首次间隔 3~6 天（FSRS w2≈3.7）实际 " + good.ivl);
ok(good.s > 3, "稳定性 S > 3，实际 " + good.s.toFixed(2));
const againC = S.grade(S.newCard({ w: "abrupt" }), 1, t0);
ok(againC.ivl === 1, "不认识 → 次日再复习");
ok(againC.requeue === true, "不认识 → 当天再出现一次");
ok(againC.card.lapses === 1, "记一次 lapse");
const hardC = S.grade(S.newCard({ w: "vague" }), 2, t0);
ok(hardC.ivl === 1, "模糊 → 短期（1 天）复查，实际 " + hardC.ivl);
const knownC = S.grade(S.newCard({ w: "the" }), 4, t0);
ok(knownC.card.st === S.KNOWN && knownC.card.due === null, "熟知 → 退休，不再安排");

console.log("[2] 复习：连续认识 → 间隔单调变长");
let c = good, prev = c.ivl, list = [c.ivl];
for (let i = 1; i <= 5; i++) {
  const at = c.due + 3600 * 1000;           // 到期当天复习
  const r = S.grade(c, 3, at);
  c = r.card; list.push(c.ivl);
  ok(c.ivl >= prev, `第 ${i} 次复习间隔不缩短：${prev} → ${c.ivl}`);
  prev = c.ivl;
}
ok(list[list.length - 1] > list[0] * 3, "6 次认识后间隔显著拉长：" + list.join(" → "));
ok(list[list.length - 1] <= 365, "封顶不超过 365 天：" + list[list.length - 1]);

console.log("[3] 遗忘 → 间隔回落，且不高于原稳定性");
const before = c;
const forgot = S.grade(c, 1, c.due + 3600 * 1000).card;
ok(forgot.ivl === 1, "忘记 → 回到 1 天，实际 " + forgot.ivl);
ok(forgot.s <= before.s, "遗忘后 S 不高于原值 " + before.s.toFixed(1) + " → " + forgot.s.toFixed(1));
ok(forgot.d > before.d, "遗忘后难度上升 " + before.d.toFixed(2) + " → " + forgot.d.toFixed(2));

console.log("[3b] 模糊：成熟卡也压在 3 天内（对齐墨墨官方说明）");
const mature = S.newCard({ w: "vibrancy" });
mature.st = S.REVIEW; mature.s = 120; mature.d = 5; mature.ivl = 120;
mature.last = t0 - 120 * DAY; mature.due = t0;
const mh = S.grade(mature, 2, t0);
ok(mh.ivl <= 3, "成熟卡点模糊 → 间隔 " + mh.ivl + " 天（≤3）");
ok(mh.card.s <= 3.01, "稳定性同步压到实际排期 " + mh.card.s);
const mg = S.grade(mature, 3, t0);
ok(mg.ivl >= 10, "同样卡片点认识仍可拉长：" + mg.ivl + " 天");
const ma = S.grade(mature, 1, t0);
ok(ma.card.s <= 1.5, "忘记后稳定性回落到 " + ma.card.s.toFixed(2) + "（重新学）");

console.log("[4] 当天重复出现不改长期安排");const day1 = new Date("2026-03-01T09:00:00+08:00").getTime();
const g1 = S.grade(S.newCard({ w: "foot traffic" }), 1, day1);   // 忘记
const sAfter = g1.card.s, dAfter = g1.card.d, dueAfter = g1.card.due;
const g2 = S.grade(g1.card, 1, day1 + 10 * 60000);              // 当天第二次仍忘记
ok(g2.card.s === sAfter && g2.card.d === dAfter && g2.card.due === dueAfter,
  "当天第二次评级：S/D/due 都不变");
ok(g2.requeue === false, "当天已出现 2 次，不再排入当天队列");
const g3 = S.grade(g1.card, 3, day1 + 3 * 3600000);
ok(g3.card.s === sAfter && g3.card.due === dueAfter, "当天第二次点认识也不改长期安排");

console.log("[5] 今日计划：数量上限 + 排序");
const store = S.emptyStore();
for (let i = 0; i < 30; i++) {
  const cd = S.ensure(store, { w: "new" + i, g: "释义" + i });
  cd.added = t0 + i * 1000;
}
for (let i = 0; i < 8; i++) {
  const cd = S.ensure(store, { w: "rev" + i, g: "复习词" + i });
  cd.st = S.REVIEW; cd.s = 20; cd.d = 5; cd.ivl = 5;
  cd.due = t0 - (i + 1) * DAY;              // 全部逾期
}
S.ensure(store, { w: "retired", g: "已掌握" });
store.cards.retired.st = S.KNOWN;

const p = S.plan(store, t0, { newPerDay: 12, revPerDay: 5 });
ok(p.due.length === 5, "复习取 5 张（上限）实际 " + p.due.length);
ok(p.news.length === 12, "新词取 12 个（上限）实际 " + p.news.length);
ok(p.dueAll === 8 && p.newAll === 30, "统计全体：到期 8 / 新词 30");
ok(p.known === 1, "熟知 1 个被排除");
ok(p.due[0].due <= p.due[4].due, "按到期时间升序");

const q = S.buildQueue(p, 4);
ok(q.length === 17, "队列 = 5 复习 + 12 新词，实际 " + q.length);
const firstNew = q.findIndex(x => x.st === S.NEW);
ok(firstNew === 4, "前 4 张是复习，第 5 张插新词（mix=4）实际 " + firstNew);

const p2 = S.plan(store, t0, { newPerDay: 0, revPerDay: 0 });
ok(p2.due.length === 0 && p2.news.length === 0, "上限为 0 时不出卡");

console.log("[6] 边界");
ok(S.grade(S.newCard({ w: "x" }), 3, t0).card.ivl <= 365, "首次间隔不超上限");
const future = S.ensure(S.emptyStore(), { w: "f", g: "释义" });
future.st = S.REVIEW; future.s = 30; future.d = 5; future.ivl = 30; future.due = t0 + 5 * DAY;
const pf = S.plan({ cards: { f: future } }, t0, { newPerDay: 9, revPerDay: 9 });
ok(pf.due.length === 0, "未到期的不进复习队列");
ok(S.tomorrowDue({ cards: { f: future } }, t0) === 0, "明日预告不含更远的卡");
ok(S.ivlText(1) === "明天" && /个月/.test(S.ivlText(60)) && S.ivlText(400) === "一年后", "间隔文案");

console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 调度器全部通过");
process.exit(fails ? 1 : 0);
