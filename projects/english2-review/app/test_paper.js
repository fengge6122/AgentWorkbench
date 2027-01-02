/* node 单测：用真实 docx 段落喂 buildPaper，检查结构是否合理 */
const fs = require("fs");
const { buildPaper } = require("./src/paper.js");

const paras = JSON.parse(fs.readFileSync("../_build/paras_clean.json", "utf8"));
const paper = buildPaper(paras, { id: "2026-english-two", title: "2026 英语二", images: ["IMG"] });

let totalQ = 0;
for (const s of paper.sections) {
  console.log(`\n[${s.id}] ${s.name} kind=${s.kind} 容器数=${s.texts.length}`);
  for (const h of s.texts) {
    const nq = (h.questions || []).length;
    totalQ += nq;
    console.log(`   - ${h.type || "text"} ${h.title || h.no} 段=${(h.paragraphs || []).length} 题=${nq} 图=${(h.images || []).length} 说明=${(h.directions || "").slice(0, 28)}`);
    if (nq) console.log(`     题号 ${h.questions.map(q => q.no).join(",")} | 选项数 ${h.questions.map(q => q.options.length).join(",")}`);
    if (h.type === "task") console.log(`     prompt行=${h.prompt.length} 首行=${(h.prompt[0] || "").slice(0, 50)}`);
  }
}
console.log("\n总题数", totalQ, "| 未归位段落", paper.unassigned.length);
if (paper.unassigned.length) console.log(paper.unassigned.slice(0, 8));
