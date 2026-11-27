const fs = require("fs");
globalThis.window = globalThis;
require("./src/paper.js");
const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = window.KY.buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: [] });
const ak = JSON.parse(fs.readFileSync("../_build/out/answer_key.json", "utf8"));
const map = {}; ak.questions.forEach(q => map[q.no] = q);
const answers = {}, ansAt = {};
Object.keys(map).forEach(no => {
  const n = +no, right = map[no].answer;
  answers[no] = (n % 4 === 0) ? ["A","B","C","D"].filter(x => x !== right)[0] : right;
});
let got = 0, total = 0;
const sec = {}; paper.sections.forEach(s => s.texts.forEach(h => (h.questions||[]).forEach(q => sec[q.no] = s.id)));
const SC = { s1: .5, s2a: 2, s2b: 2 };
Object.keys(map).forEach(no => {
  total += SC[sec[no]] || 0;
  if (answers[no] === map[no].answer) got += SC[sec[no]] || 0;
});
const seed = { paper, marks: [{ paraId: paper.sections[1].texts[0].paragraphs[0].id, start: 0, end: 14, type: "bold" }],
  answers, ansAt, vocab: [], longs: [],
  rounds: [{ at: Date.now(), answers, score: got, total, spent: 1520, n: 1 }],
  elapsed: 1520, mode: "check" };
fs.writeFileSync("../_build/seed.json", JSON.stringify(seed));
console.log("seed ok | score", got, "/", total, "| 错误题", Object.keys(map).filter(no => answers[no] !== map[no].answer).join(","));
