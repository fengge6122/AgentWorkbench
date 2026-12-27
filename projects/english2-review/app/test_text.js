require("./src/text.js");
const W = globalThis.KY.text.wordBounds;
let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
const t = "The review recommends a national branding campaign, doesn't it?";

ok(W(t, 6).text === "review", "点在词中 → review");
ok(W(t, 10).text === "review", "点在词尾 → 仍是 review");
ok(W(t, 1).text === "The", "句首大写词");
ok(W(t, t.length - 1).text === "it", "末尾标点旁");
ok(W(t, t.indexOf("doesn") + 2).text === "doesn't", "撇号算词内字符");
ok(W("a well-known fact", 5).text === "well-known", "连字符算词内字符");
ok(W(t, 3).text === "The", "点在词后空格 → 贴到左边的词");
ok(W(t, 12) === null || W(t, 12).text.length > 0, "标点/空格位置不崩");
ok(W("x", 0) === null, "单字母词被过滤");
ok(W("", 0) === null, "空文本 → null");
ok(W("a".repeat(60), 30) === null, "超长串（>40）丢弃");
ok(W("中文 English 中文", 4).text === "English", "中英混排取英文词");

console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 取词工具全部通过");
process.exit(fails ? 1 : 0);
