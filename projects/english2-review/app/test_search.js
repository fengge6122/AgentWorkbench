/* test_search.js —— 全源检索纯逻辑自检（node test_search.js）
 * 不依赖浏览器：手工造一份 __KY__，覆盖 词库/生词本/同义/例句/原文 五个来源。
 */
globalThis.__KY__ = {
  lex: {
    w: ["contribute", "contribution", "distribute", "abandon", "economic"],
    b: ["贡献；促成", "贡献；捐款", "分配；分发", "抛弃；放弃", "经济的"],
    r: { contribute: [["tribute"], [], ["donate"], ["attribute"]], abandon: [[], [], [], ["abundant"]] },
    f: { contribute: 12, abandon: 3 }
  },
  examSentences: {
    contribute: [{ en: "Land use must contribute to net zero.", zh: "土地利用必须助力净零。", y: 2024, p: "英语二", m: "阅读理解" }],
    abandon: [
      { en: "They abandoned the plan.", zh: "他们放弃了这个计划。", y: 2019, p: "英语二", m: "阅读理解" },
      { en: "They abandoned the plan.", zh: "他们放弃了这个计划。", y: 2019, p: "英语二", m: "阅读理解" }
    ]
  },
  syn: {
    pairs: [
      { a: "abandon", b: "give up", kind: "word", a_zh: "放弃", b_zh: "放弃", src: "t-bage", paper: "英语二", y: 2020, k: 1 },
      { a: "contribute", b: "lead to", kind: "phrase", a_zh: "促成", b_zh: "导致", src: "t-item", y: 2024, k: 0 }
    ]
  },
  lazy: {
    "2024-english-two": {
      secs: {
        s2a1: {
          t: "Text 1",
          p: [["Land use must contribute to net zero, the report says.", "报告称，土地利用必须助力净零。"]]
        }
      }
    }
  }
};

require("./src/search.js");
const F = globalThis.KY.find;
let fail = 0;
function ok(name, cond, extra) {
  if (!cond) { fail++; console.log("✗", name, extra === undefined ? "" : extra); }
  else console.log("✓", name);
}

/* 1) 前缀匹配 */
let r = F.query("contrib", { src: { lex: 1, srs: 0, syn: 0, ex: 0, lazy: 0 } });
ok("前缀命中 2 个 contribut*", r.words.length === 2, r.words.map(x => x.w).join(","));

/* 2) 精确优先 */
r = F.query("abandon", { src: { lex: 1, srs: 0, syn: 0, ex: 0, lazy: 0 } });
ok("精确在前", r.words[0].w === "abandon");
ok("考频带出", r.words[0].freq === 3);

/* 3) 形近兜底（abandan → abandon） */
r = F.query("abandan", { src: { lex: 1, srs: 0, syn: 0, ex: 0, lazy: 0 } });
ok("形近命中 abandon", r.words.some(x => x.w === "abandon"));

/* 4) 中文命中释义 */
r = F.query("分配", { src: { lex: 1, srs: 0, syn: 0, ex: 0, lazy: 0 } });
ok("中文命中 distribute", r.words.some(x => x.w === "distribute"), r.words.map(x => x.w).join(","));

/* 5) 同义对（词 + 短语） */
r = F.query("give up", { src: { lex: 0, srs: 0, syn: 1, ex: 0, lazy: 0 } });
ok("同义对命中 give up", r.pairs.length === 1 && r.pairs[0].a === "abandon");
r = F.query("导致", { src: { lex: 0, srs: 0, syn: 1, ex: 0, lazy: 0 } });
ok("同义对中文命中", r.pairs.length === 1 && r.pairs[0].b === "lead to");

/* 6) 例句去重 */
r = F.query("abandon", { src: { lex: 0, srs: 0, syn: 0, ex: 1, lazy: 0 } });
ok("重复例句只留一条", r.sents.length === 1, "got " + r.sents.length);

/* 7) 真题原文 */
r = F.query("net zero", { src: { lex: 0, srs: 0, syn: 0, ex: 0, lazy: 1 } });
ok("原文段落命中", r.paras.length === 1 && /contribute/.test(r.paras[0].en));

/* 8) 生词本来源（外部传入卡片） */
r = F.query("distribute", {
  src: { lex: 0, srs: 1, syn: 0, ex: 0, lazy: 0 },
  srs: [{ w: "distribute", g: "分配", note: "常和 among 搭配" }]
});
ok("生词本来源命中", r.words.length === 1 && r.words[0].inBook === 1);
r = F.query("among", {
  src: { lex: 0, srs: 1, syn: 0, ex: 0, lazy: 0 },
  srs: [{ w: "distribute", g: "分配", note: "常和 among 搭配" }]
});
ok("笔记内容可搜", r.words.length === 1 && r.words[0].why === "笔记");

/* 9) 词档案 */
const d = F.word("contribute");
ok("档案带词族", d.fam[0] === "tribute" && d.syn[0] === "donate");
ok("档案带同义对", d.pairs.length === 1);
ok("档案带例句", d.sents.length === 1 && d.sents[0].src.indexOf("2024") >= 0, d.sents[0] && d.sents[0].src);

/* 10) 空查询 */
r = F.query("   ");
ok("空查询返回空", r.words.length === 0 && r.pairs.length === 0);

console.log(fail ? "\n失败 " + fail + " 项" : "\n全部通过");
process.exit(fail ? 1 : 0);
