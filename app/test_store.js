/* test_store.js —— 持久化层单测（无浏览器：localStorage 桩，无目录权限） */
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
URL.createObjectURL = () => "blob:x";
URL.revokeObjectURL = () => {};
global.Blob = function () {};



let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };

console.log("[1] 汇总 localStorage");
localStorage.setItem("ky2:p:2026", JSON.stringify({ paper: { id: "2026" }, vocab: [{ headword: "foster" }], rounds: [] }));
localStorage.setItem("ky2:srs", JSON.stringify({ cards: { foster: { st: 0 } }, day: {}, cfg: { newPerDay: 20 } }));
localStorage.setItem("ky2:settings", JSON.stringify({ apiKey: "sk-secret", baseUrl: "https://api.deepseek.com" }));
localStorage.setItem("ky2:meta", JSON.stringify({ updatedAt: 111 }));
require("./src/store.js");
const S = globalThis.KY.store;

const snap = S.snapshot();
ok(!!snap.papers["2026"], "读到卷子数据");
ok(snap.srs && snap.srs.cards.foster, "读到 SRS");
ok(snap.updatedAt === 111, "updatedAt 从 meta 恢复");
const raw = JSON.stringify(snap);
ok(!/sk-secret/.test(raw), "API Key 不进文件快照");

console.log("[2] 改动 → 时间戳 + meta");
S.syncPaper("2026", { paper: { id: "2026" }, vocab: [{ headword: "abruptly" }], rounds: [] });
ok(S.snapshot().papers["2026"].vocab[0].headword === "abruptly", "卷子数据已更新");
ok(S.snapshot().updatedAt > 111, "updatedAt 前进");
ok(JSON.parse(localStorage.getItem("ky2:meta")).updatedAt === S.snapshot().updatedAt, "meta 同步写入（避免重开反复提示冲突）");

console.log("[3] adopt：文件覆盖本地");
S.adopt({
  schema: 2, updatedAt: 999, papers: { p2: { paper: { id: "p2" }, vocab: [] } },
  srs: { cards: { x: { st: 2 } }, day: {}, cfg: {} }, settings: { baseUrl: "u" }
});
ok(!!localStorage.getItem("ky2:p:p2"), "文件里的卷子写回 localStorage");
ok(JSON.parse(localStorage.getItem("ky2:srs")).cards.x.st === 2, "SRS 已恢复");
ok(JSON.parse(localStorage.getItem("ky2:meta")).updatedAt === 999, "时间戳跟随文件");
ok(JSON.parse(localStorage.getItem("ky2:settings")).apiKey === "sk-secret", "旧 Key 保留在本机（文件里没有它）");

console.log("[4] 无浏览器目录能力时的行为");
(async () => {
  const r = await S.init();
  ok(r.status.supported === false, "node 环境标记为不支持（不会崩）");
  const bad = await S.writeNow();
  ok(bad === false, "未连接目录时写文件返回 false");
  ok(S.getStatus().mode !== "dir", "状态保持非 dir");

  console.log("[5] 真实落盘：假目录句柄 → study.json + .bak");
  const dir = "C:/Users/陈枫超/AppData/Local/Temp/ky2storetest";
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const fake = {
    name: "ky2storetest",
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
    async getFileHandle(name, opt) {
      const f = dir + "/" + name;
      if (!fs.existsSync(f) && !(opt && opt.create)) {
        const e = new Error("NotFoundError"); e.name = "NotFoundError"; throw e;
      }
      return {
        async getFile() {
          if (!fs.existsSync(f)) { const e = new Error("nf"); e.name = "NotFoundError"; throw e; }
          return { text: async () => fs.readFileSync(f, "utf8") };
        },
        async createWritable() {
          if (!opt || !opt.create) { if (!fs.existsSync(f)) { const e = new Error("nf"); e.name = "NotFoundError"; throw e; } }
          return { write: async (t) => fs.writeFileSync(f, t), close: async () => {} };
        }
      };
    }
  };
  globalThis.showDirectoryPicker = async () => fake;
  const cr = await S.connect();
  ok(!cr.conflict, "连接目录后无冲突");
  ok(fs.existsSync(dir + "/study.json"), "study.json 已写出");
  const first = JSON.parse(fs.readFileSync(dir + "/study.json", "utf8"));
  ok(first.papers && first.papers["2026"], "文件里有卷子数据");
  ok(!/sk-secret/.test(JSON.stringify(first)), "文件里没有 API Key");

  const t0 = fs.statSync(dir + "/study.json").mtimeMs;
  await new Promise(r => setTimeout(r, 20));
  S.syncPaper("2026", { paper: { id: "2026" }, vocab: [{ headword: "zebra" }], rounds: [] });
  await S.writeNow();
  const second = JSON.parse(fs.readFileSync(dir + "/study.json", "utf8"));
  ok(second.papers["2026"].vocab[0].headword === "zebra", "改动后文件已更新");
  ok(fs.existsSync(dir + "/study.json.bak"), "自动保留上一版 .bak");
  const bak = JSON.parse(fs.readFileSync(dir + "/study.json.bak", "utf8"));
  ok(bak.papers["2026"].vocab[0].headword !== "zebra", ".bak 里是上一版内容");

  console.log("[6] 文件比本地新时给出冲突");
  const newer = JSON.parse(fs.readFileSync(dir + "/study.json", "utf8"));
  newer.updatedAt = Date.now() + 60000;
  newer.papers["2026"].vocab = [{ headword: "from-file" }];
  fs.writeFileSync(dir + "/study.json", JSON.stringify(newer));
  const cr2 = await S.connect();
  ok(cr2.conflict && cr2.conflict.fileAt > cr2.conflict.localAt, "检测到文件更新");
  S.adopt(cr2.conflict.file);
  ok(JSON.parse(localStorage.getItem("ky2:p:2026")).vocab[0].headword === "from-file", "选择载入文件后本地已同步");
  console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 持久化层全部通过");
  process.exit(fails ? 1 : 0);
})();
