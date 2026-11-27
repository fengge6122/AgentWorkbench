/* srs.js —— 间隔重复调度器（纯逻辑，无 DOM）
 *
 * 算法来源（照搬，不自行发明）：
 *  1) FSRS-4.5 公式与 17 个默认权重，取自 open-spaced-repetition/fsrs4anki 的
 *     The Algorithm 文档与 ts-fsrs（MIT）。DECAY=-0.5，FACTOR=19/81，w[0..16] 原样使用。
 *  2) 产品规则取自墨墨官方帮助「认识/模糊/忘记/熟知按钮该如何选择」：
 *     - 当天第一次出现时的反馈 → 决定长期间隔；当天重复出现 → 只影响当天节奏
 *     - 认识：当天不再出现，间隔逐步拉长（我们封顶 365 天）
 *     - 模糊：当天至少再出现 1 次，短期安排复习
 *     - 忘记：当天必定再出现，且大概率次日复习
 *     - 熟知：永久不再安排
 *  墨墨 2021 研究里的遗忘曲线 R=α·e^(ln(1-0.1/α)·t/S)+(1-α) 与 FSRS 的
 *  R=(1+FACTOR·t/S)^DECAY 同属 DSR 族；这里选 FSRS，因为公式、权重、实现都公开可取。
 */
(function (root) {
  "use strict";

  var DAY = 86400000;
  var DECAY = -0.5;
  var FACTOR = 19 / 81;
  var W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031,
           1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
  var MAX_IVL = 365;      // 封顶一年，与墨墨「最长一年」一致
  var MIN_S = 0.1;

  var NEW = 0, REVIEW = 2, KNOWN = 3;
  var GRADE = { AGAIN: 1, HARD: 2, GOOD: 3, KNOWN: 4 };

  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function startOfDay(ts) {
    var d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime();
  }
  function endOfDay(ts) { return startOfDay(ts) + DAY - 1; }
  function dayKey(ts) {
    var d = new Date(ts);
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (dd < 10 ? "0" : "") + dd;
  }

  /* ---- FSRS-4.5 基本函数 ---- */
  function retrievability(tDays, s) {
    var t = Math.max(0, tDays);
    return Math.pow(1 + FACTOR * (t / Math.max(s, MIN_S)), DECAY);
  }
  function intervalFor(r, s) {
    return (s / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
  }
  function initialStability(g) { return Math.max(W[g - 1], MIN_S); }
  function initialDifficulty(g) {
    if (g >= 4) g = 3;                                  // 熟知不参与长期调度
    return clamp(W[4] - (g - 3) * W[5], 1, 10);
  }
  function nextDifficulty(d, g) {
    var d0 = initialDifficulty(GRADE.GOOD);
    var raw = d - W[6] * (g - 3);                       // 忘记=>变难，认识=>变易
    return clamp(W[7] * d0 + (1 - W[7]) * raw, 1, 10);
  }
  function stabilityOnRecall(d, s, r, g) {
    var hard = g === GRADE.HARD ? W[15] : 1;
    var easy = g === GRADE.KNOWN ? W[16] : 1;           // 预留（本应用熟知直接退休）
    var inc = Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) *
              (Math.exp(W[10] * (1 - r)) - 1) * hard * easy;
    return Math.max(s * (1 + inc), MIN_S);
  }
  function stabilityOnForget(d, s, r) {
    var sf = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) *
             Math.exp(W[14] * (1 - r));
    return Math.max(Math.min(sf, s), MIN_S);            // FSRS-4.5：遗忘后不超过原稳定性
  }

  function newCard(o) {
    o = o || {};
    return {
      w: o.w || o.word || "", g: o.g || o.gloss || "", cefr: o.cefr || "",
      freq: o.freq || 0, url: o.url || "", ex: o.ex || o.example || "",
      exSrc: o.exSrc || "", exZh: o.exZh || "",
      src: o.src || "",
      st: NEW, s: 0, d: 0, ivl: 0, due: null, last: 0, lastG: 0,
      reps: 0, lapses: 0, added: o.added || Date.now(), hist: []
    };
  }

  /* 评级一次。返回 { card, requeue, firstToday, ivl, st } */
  function grade(card, g, now) {
    now = now || Date.now();
    var c = JSON.parse(JSON.stringify(card || newCard()));
    if (!c.hist) c.hist = [];
    var today = dayKey(now);
    if (!c.today || c.today.d !== today) c.today = { d: today, n: 0 };
    var wasNew = c.st === NEW;
    var firstToday = c.today.n === 0;
    c.today.n += 1;

    var out = { requeue: false, firstToday: firstToday, wasNew: wasNew, ivl: c.ivl || 0 };

    if (g === GRADE.KNOWN) {
      c.st = KNOWN; c.due = null; c.last = now; c.lastG = g;
      c.hist.push({ t: now, g: g, ivl: 0 });
      if (c.hist.length > 60) c.hist = c.hist.slice(-60);
      out.card = c; out.ivl = 0; out.retired = true;
      return out;
    }

    if (firstToday) {
      var s = c.s, d = c.d, ivl;
      if (wasNew) {
        s = initialStability(g);
        d = initialDifficulty(g);
      } else {
        var elapsed = Math.max(0.02, (now - (c.last || now)) / DAY);
        var r = retrievability(elapsed, c.s);
        d = nextDifficulty(c.d, g);
        s = g === GRADE.AGAIN
          ? stabilityOnForget(c.d, c.s, r)
          : stabilityOnRecall(c.d, c.s, r, g);
      }
      ivl = g === GRADE.AGAIN ? 1 : clamp(Math.round(intervalFor(0.9, s)), 1, MAX_IVL);
      /* 墨墨官方规则兜底：模糊 = 短天数内再现（1~3 天），忘记 = 次日。
         FSRS 原式在成熟卡上会给「模糊」算出十几天的间隔，与产品定义冲突，故截断，
         并把 S 归一到实际排期（S 的定义就是 R=90% 时的天数），避免下次复习虚高。 */
      if (g === GRADE.HARD) { ivl = Math.min(ivl, 3); s = ivl; }
      if (g === GRADE.AGAIN) { s = Math.min(s, 1.5); }
      c.st = REVIEW; c.s = s; c.d = d; c.ivl = ivl; c.lastG = g; c.last = now;
      c.due = startOfDay(now) + ivl * DAY;
      c.reps = (c.reps || 0) + 1;
      if (g === GRADE.AGAIN) c.lapses = (c.lapses || 0) + 1;
      out.ivl = ivl;
      out.requeue = g === GRADE.AGAIN || g === GRADE.HARD;
    } else {
      /* 当天重复出现：长期安排不动，只决定今天还出不出现（墨墨规则） */
      out.requeue = (g === GRADE.AGAIN || g === GRADE.HARD) && c.today.n < 2;
      out.sameDay = true;
    }

    c.hist.push({ t: now, g: g, ivl: out.ivl, sd: firstToday ? 0 : 1 });
    if (c.hist.length > 60) c.hist = c.hist.slice(-60);
    out.card = c;
    return out;
  }

  /* ---- 今日计划 ---- */
  function emptyStore() {
    return { v: 1, cards: {}, day: {}, cfg: { newPerDay: 20, revPerDay: 100, mix: 4 } };
  }
  function ensure(store, o) {
    var k = String(o.w || o.word || "").toLowerCase().trim();
    if (!k) return null;
    var c = store.cards[k];
    if (!c) {
      c = newCard(o); store.cards[k] = c;
    } else {
      /* 释义/例句以最新一次标注为准 */
      if (o.g || o.gloss) c.g = o.g || o.gloss;
      if (o.cefr) c.cefr = o.cefr;
      if (o.freq) c.freq = o.freq;
      if (o.url) c.url = o.url;
      if (o.ex || o.example) c.ex = o.ex || o.example;
      if (o.exSrc) c.exSrc = o.exSrc;
      if (o.exZh) c.exZh = o.exZh;
      if (o.src) c.src = o.src;
    }
    return c;
  }

  function isDue(c, now) {
    return c.st === REVIEW && c.due != null && c.due <= endOfDay(now);
  }

  function plan(store, now, cfg) {
    now = now || Date.now();
    cfg = Object.assign({ newPerDay: 20, revPerDay: 100 }, cfg || (store && store.cfg) || {});
    var due = [], news = [], known = 0;
    var cards = (store && store.cards) || {};
    Object.keys(cards).forEach(function (k) {
      var c = cards[k];
      if (c.st === KNOWN) { known++; return; }
      if (c.st === NEW) news.push(c);
      else if (isDue(c, now)) due.push(c);
    });
    due.sort(function (a, b) { return (a.due - b.due) || (b.d - a.d); });
    news.sort(function (a, b) { return (a.added || 0) - (b.added || 0); });
    return {
      due: due.slice(0, cfg.revPerDay),
      news: news.slice(0, cfg.newPerDay),
      dueAll: due.length, newAll: news.length, known: known,
      total: Object.keys(cards).length
    };
  }

  /* 复习与新词按 mix 比例交错（Anki 的 mix new/review 思路） */
  function buildQueue(p, mix) {
    mix = mix || 4;
    var q = [], d = p.due.slice(), n = p.news.slice(), i;
    while (d.length || n.length) {
      for (i = 0; i < mix && d.length; i++) q.push(d.shift());
      if (n.length) q.push(n.shift());
      if (!d.length && !n.length) break;
    }
    return q;
  }

  function tomorrowDue(store, now) {
    now = now || Date.now();
    var t = startOfDay(now) + DAY;
    var c = 0;
    Object.keys(store.cards || {}).forEach(function (k) {
      var x = store.cards[k];
      if (x.st === REVIEW && x.due != null && x.due <= t + DAY - 1) c++;
    });
    return c;
  }

  function ivlText(days) {
    if (days == null) return "—";
    if (days <= 1) return "明天";
    if (days < 30) return days + " 天后";
    if (days < 365) return Math.round(days / 30) + " 个月后";
    return "一年后";
  }

  root.KY = root.KY || {};
  root.KY.srs = {
    DAY: DAY, NEW: NEW, REVIEW: REVIEW, KNOWN: KNOWN, GRADE: GRADE, MAX_IVL: MAX_IVL,
    W: W, retrievability: retrievability, intervalFor: intervalFor,
    initialStability: initialStability, initialDifficulty: initialDifficulty,
    nextDifficulty: nextDifficulty, stabilityOnRecall: stabilityOnRecall,
    stabilityOnForget: stabilityOnForget,
    newCard: newCard, grade: grade, ensure: ensure, plan: plan,
    buildQueue: buildQueue, emptyStore: emptyStore, isDue: isDue,
    tomorrowDue: tomorrowDue, dayKey: dayKey, startOfDay: startOfDay,
    endOfDay: endOfDay, ivlText: ivlText
  };
})(typeof window !== "undefined" ? window : globalThis);
