/* test_annot.js —— 标注提取器单测（真实 docx 的 document.xml） */
const fs = require("fs");
require("./src/annot.js");
const A = globalThis.KY.annot;
const xml = fs.readFileSync("../_build/document.xml", "utf8");

let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };

const r = A.extract(xml);
console.log("[1] 基本情况");
ok(r.stats.paragraphs > 100, "Part A 段落数 " + r.stats.paragraphs);
ok(r.words.length >= 60, "词条去重后 " + r.words.length + " 个");
ok(r.blocks.length === 2, "长难句块 " + r.blocks.length + " 个（应为 2）");
ok(r.pairs.length >= 8, "英中对照 " + r.pairs.length + " 组（仅供参考）");

console.log("[2] 词条质量");
const t = (x) => r.words.find(w => w.term.toLowerCase() === x.toLowerCase());
ok(!!t("startlingly"), "粘连拆分：startlingly 提取到");
ok(t("startlingly") && /惊人/.test(t("startlingly").zh || ""), "startlingly 的中文释义被配对：" + (t("startlingly") || {}).zh);
ok(!!t("conduct") && /实施/.test(t("conduct").zh || ""), "conduct 释义=实施");
ok(!!t("end up") || !!t("endup"), "短语 end up 保留");
ok(!!t("look into"), "Look into 保留（大小写不敏感）");
ok(!r.words.some(w => /before abruptly shutting down/i.test(w.term)), "切块残片（4 词）被丢弃");
ok(r.stats.dropped.some(d => /before abruptly/i.test(d.term)), "丢弃原因有记录");
ok(!r.words.some(w => /^(adj|v|n)\.?$/i.test(w.term)), "词性缩写 adj. 不入库");
ok(!r.words.some(w => /【|定位|选项/.test(w.term)), "解析片段噪声被排除");

console.log("[3] 长难句卡 1（Text 4 开头）");
const b1 = r.blocks.find(b => /neighborhood gathering/i.test(b.en));
ok(!!b1, "识别到第一张卡");
ok(b1 && b1.chunks.length === 6, "成分块 6 条（314 行拆成两个成分），实际 " + (b1 ? b1.chunks.length : 0));
ok(b1 && b1.chunks.every(c => !c.en), "6 块 vs 5 行：不强配，英文走卡头整句");
ok(b1 && /主语/.test(b1.chunks[0].role) && /起初/.test(b1.chunks[0].zh), "第 1 块 = [起初…]【主语】");
ok(b1 && /邻里聚会/.test(b1.translation), "补译已写入：" + (b1 ? b1.translation.slice(0, 20) : ""));
ok(b1 && b1.en.split("\n").length === 5, "英文按意群保留 5 行");

console.log("[4] 长难句卡 2（Williams…）");
const b2 = r.blocks.find(b => /Williams/i.test(b.en));
ok(!!b2, "识别到第二张卡");
ok(b2 && b2.chunks.length === 6, "成分块 6 条");
ok(b2 && b2.en.split("\n").length === 6, "英文 6 行（Williams 单独一行）");
ok(b2 && b2.chunks.every(c => c.en), "6 块 vs 6 行：逐块对齐");
ok(b2 && /制作成本/.test(b2.translation), "取到紧随的整句翻译");

console.log("[5] 去噪与边界");
ok(!r.blocks.some(b => /【定位】|【选项】/.test(JSON.stringify(b.chunks))), "【定位】/【选项】未成卡");
ok(!r.blocks.some(b => /expand|一词多义/.test(JSON.stringify(b))), "词典粘贴块未成卡");
const empty = A.extract("<w:document><w:body></w:body></w:document>");
ok(empty.words.length === 0 && empty.blocks.length === 0, "空文档不崩");

console.log(fails ? `\n❌ 失败 ${fails} 项` : "\n✅ 提取器全部通过");
process.exit(fails ? 1 : 0);
