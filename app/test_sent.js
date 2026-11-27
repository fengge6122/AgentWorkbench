/* test_sent.js —— 例句选句/去重/高亮单测（node，无 DOM） */
globalThis.window = globalThis;
globalThis.__KY__ = { examSentences: {
  "issue": [
    {y:"2026",p:"英语二",m:"阅读理解（四选一）",en:"This is a critical issue for restoration.",zh:"这是一个关键问题。",s:"问题",pos:"n."},
    {y:"2026",p:"英语一",m:"阅读理解（四选一）",en:"Officials should issue heat warnings.",zh:"官员应发布高温预警。",s:"发布",pos:"v."},
    {y:"2023",p:"英语一",m:"段落小标题（7选5）",en:"Every article in an issue is a milk cow.",zh:"一期里的每篇文章都是摇钱树。",s:"期号",pos:"n."}
  ],
  "commission": [
    {y:"2024",p:"英语二",m:"完形填空（四选一）",en:"They commissioned a study.",zh:"他们委托了一项研究。",s:"委托",pos:"v."}
  ]
}};
require("./src/sent.js");
const S = globalThis.KY.sent;

function show(t, v){ console.log((v?"  ok  ":"  FAIL")+"  "+t); }

// 1 收藏句在第一位 + 同句去重
let r = S.pick({w:"issue", ex:"This is a critical issue for restoration."});
show("第一格是收藏句", r[0].mine === true);
show("同句不重复", r.length === 3);
show("同句补上翻译", r[0].zh === "这是一个关键问题。");

// 2 收藏句不同句时全保留
r = S.pick({w:"issue", ex:"Another issue appeared.", exSrc:"2026 英语二 · Text 2 · 第3段"});
show("不同句保留 4 条", r.length === 4);
show("来源标签在", r[0].src.indexOf("2026")>=0);

// 3 屈折形回退
r = S.pick({w:"commissioned"});
show("commissioned -> commission", r.length === 1 && r[0].tag === "委托");

// 4 高亮含屈折
show("mark 高亮 issues", S.mark("Several issues arise.", "issue").indexOf("<mark>issues</mark>") >= 0);
show("mark 高亮 issued", S.mark("They issued a warning.", "issue").indexOf("<mark>issued</mark>") >= 0);
show("mark 不误伤", S.mark("The tissue sample.", "issue").indexOf("<mark>") < 0);

// 5 分页
show("4 条 = 2 组", S.pages(4) === 2);
show("3 条 = 1 组", S.pages(3) === 1);
show("空词库落空", S.pick({w:"zzz"}).length === 0);

// 6 无收藏句时不崩
r = S.pick({w:"issue"});
show("无收藏句 3 条", r.length === 3 && !r[0].mine);

// 7 XSS
show("转义", S.mark("<script>x</script> issue", "issue").indexOf("&lt;script&gt;") >= 0);
