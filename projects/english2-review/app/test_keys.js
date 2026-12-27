/* test_keys.js —— 快捷键归一/冲突检测单测（node，无 DOM） */
require("./src/keys.js");
const K = globalThis.KY.keys;
let fails = 0;
function ok(c, m) { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; }

console.log("[1] 归一");
ok(K.norm("Control+Z") === "Ctrl+z", "Control+Z → Ctrl+z");
ok(K.norm("cmd+z") === "Ctrl+z", "cmd+z → Ctrl+z（Mac）");
ok(K.norm("shift+alt+F2") === "Alt+Shift+F2", "修饰键顺序固定");
ok(K.norm(" ") === "Space", "空格 → Space");
ok(K.norm("Escape") === "Esc", "Escape → Esc");
ok(K.norm("") === "", "空 → 空");

console.log("[2] 事件 → 键");
ok(K.fromEvent({ key: "z", ctrlKey: true }) === "Ctrl+z", "Ctrl+Z 事件");
ok(K.fromEvent({ key: " ", shiftKey: false }) === "Space", "空格事件");
ok(K.fromEvent({ key: "1", altKey: true }) === "Alt+1", "Alt+1 事件");
ok(K.isModOnly({ key: "Control" }) === true, "只按修饰键可识别");

console.log("[3] 显示");
ok(K.label("Ctrl+z") === "Ctrl+Z", "Ctrl+Z 显示");
ok(K.label("Space") === "空格", "空格显示");
ok(K.label("4") === "4", "数字显示");
ok(K.label("") === "未设置", "空显示");

console.log("[4] 冲突");
const m = { "srs.g1": "1", "srs.g2": "1" };
ok(K.check("srs.g2", "1", { "srs.g1": "1" }).indexOf("已被") >= 0, "同作用域重复被拦");
ok(K.check("srs.g2", "1", { "review.bold": "1" }) === "", "跨作用域不算冲突");
ok(K.check("srs.g1", "Ctrl+w", {}).indexOf("浏览器") >= 0, "浏览器保留键被拦");
ok(K.check("review.bold", "b", {}).indexOf("单键") >= 0, "复盘里的单键被拦");
ok(K.check("srs.g1", "q", {}).indexOf("单键") < 0, "背单词里的单键允许");
ok(K.conflicts(m).length === 1, "整表检查能报 1 处重复");

console.log("[5] 合并与回退");
const merged = K.apply(K.defaults(), { "srs.g1": "q", "srs.g2": "Ctrl+w", "srs.exit": "Escape" });
ok(merged["srs.g1"] === "q", "合法自定义生效");
ok(merged["srs.g2"] === "2", "保留键回退默认");
ok(merged["srs.exit"] === "Esc", "Escape 被归一");
const dup = K.apply(K.defaults(), { "srs.g2": "1" });
ok(dup["srs.g2"] !== "1", "与默认键重复时回退");

console.log(fails ? "\n失败 " + fails + " 项" : "\n全部通过");
process.exit(fails ? 1 : 0);
