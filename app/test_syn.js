/* test_syn.js —— 同义速记出题质量自检（不用浏览器，纯数据 + 算法复算）
 *
 * 检查的是「会不会出废题」：
 *   1. 每题必须恰好 4 个互不相同的选项
 *   2. 答案必须在选项里，且只出现一次
 *   3. 干扰项不能与题干同义（否则两个正确答案）
 *   4. 干扰项必须在词表内（要有中文，否则选项后面空着）
 *   5. 干扰项应尽量形近（编辑距离 <= 3）
 */
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "..", "_build", "out");
const pairs = JSON.parse(fs.readFileSync(path.join(OUT, "syn_pairs.json"), "utf8")).pairs;
const V = JSON.parse(fs.readFileSync(path.join(OUT, "kaoyan_e2_vocab.json"), "utf8")).words;

const idx = {};
pairs.forEach(p => { idx[p.a + "|" + p.b] = 1; idx[p.b + "|" + p.a] = 1; });
const isSame = (a, b) => !!idx[a + "|" + b];

function lev(a, b) {
  a = String(a); b = String(b);
  if (Math.abs(a.length - b.length) > 3) return 9;
  let prev = [], cur;
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const word = pairs.filter(p => p.kind === "word");
const allWords = Object.keys(V);
function distract(a, b) {
  const x = V[a] || { family: [], deriv: [], alike: [] };
  const cand = [], seen = {};
  [x.alike, x.deriv, x.family].forEach(arr => (arr || []).forEach(m => {
    if (m === a || m === b || seen[m] || isSame(a, m)) return;
    if (!V[m]) return;
    seen[m] = 1; cand.push(m);
  }));
  cand.sort((p, q) => lev(a, p) - lev(a, q));
  if (cand.length < 3) {
    let need = 3 - cand.length, tries = 0;
    while (need > 0 && tries++ < 600) {
      const w = allWords[Math.floor(Math.random() * allWords.length)];
      if (!w || w.length !== a.length || seen[w] || w === a || w === b || isSame(a, w)) continue;
      seen[w] = 1; cand.push(w); need--;
    }
  }
  return cand.slice(0, 3);
}

let bad = [], weak = [], far = [];
for (const p of word) {
  const d = distract(p.a, p.b);
  const opts = [p.b, ...d];
  if (opts.length !== 4) { bad.push([p.a, "选项不足4个", opts]); continue; }
  if (new Set(opts).size !== 4) { bad.push([p.a, "选项重复", opts]); continue; }
  if (opts.filter(o => o === p.b).length !== 1) { bad.push([p.a, "答案不唯一", opts]); continue; }
  if (d.some(o => isSame(p.a, o))) { bad.push([p.a, "干扰项同义", opts]); continue; }
  if (d.some(o => !V[o])) { bad.push([p.a, "干扰项不在词表", opts]); continue; }
  if (d.length < 3) weak.push([p.a, d.length]);
  const ds = d.map(o => lev(p.a, o));
  if (Math.max(...ds) > 3) far.push([p.a, d, ds]);
}
console.log("词级题目", word.length, "道");
console.log("废题", bad.length, bad.slice(0, 5));
console.log("干扰项不足 3（用了兜底随机）", weak.length);
console.log("有干扰项编辑距离 >3（不够像）", far.length, far.slice(0, 4));

console.log("\n--- 抽样 8 题 ---");
const pick = [];
for (let i = 0; i < word.length; i += Math.max(1, Math.floor(word.length / 8))) pick.push(word[i]);
pick.slice(0, 8).forEach(p => {
  console.log(`${p.a}(${p.a_zh || V[p.a].zh_brief}) → ${p.b}(${p.b_zh || V[p.b].zh_brief})  | 干扰 ${distract(p.a, p.b).join(" / ")}`);
});
console.log(bad.length === 0 ? "\n✓ 全部通过" : "\n✗ 存在废题");
