# -*- coding: utf-8 -*-
"""test_hfhalf.py —— 高频词书「只背最高频的一半」开关验收（真浏览器 headless）

    python test_hfhalf.py

初始种 4 张高频卡：would(第1) / neighborhood(第600，边界内) / norm(第601，边界外) / military(第901，边界外)
"""
import html as H
import io
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = [
    r"C:/Program Files/Google/Chrome/Application/chrome.exe",
    r"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
]

PRE = r"""<script>
try { localStorage.setItem("ky2:askedDir", "1"); } catch (e) {}
try { Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true }); } catch (e) {}
(function () {
  var NOW = Date.now(), DAY = 86400000;
  function card(w, g, st, dueAgo, reps) {
    return { w: w, g: g, cefr: "", freq: 0, url: "", ex: "", exSrc: "", src: "",
      st: st, s: st === 3 ? 10 : 5, d: 5, ivl: 2, due: st === 3 ? null : NOW - dueAgo,
      last: NOW - 2 * DAY, lastG: 3, reps: reps, lapses: 0, added: NOW - 3 * DAY, hist: [] };
  }
  try {
    localStorage.setItem("ky2:srs:hf", JSON.stringify({
      v: 1,
      cards: {
        would: card("would", "aux. 将要", 2, 3600000, 2),
        neighborhood: card("neighborhood", "n. 街区", 3, 0, 1),
        norm: card("norm", "n. 规范", 2, 3600000, 2),
        military: card("military", "adj. 军事的", 2, 7200000, 2)
      },
      day: {},
      cfg: { newPerDay: 20, revPerDay: 100, mix: 4 }
    }));
    localStorage.removeItem("ky2:srs");
    localStorage.removeItem("ky2:roots");
    localStorage.removeItem("ky2:srsBook");
  } catch (e) {}
})();
window.__ERRS = [];
window.addEventListener("error", function (e) { window.__ERRS.push(String((e && e.message) || e)); });
</script>"""

POST = r"""<script>
(async function () {
  var T = [];
  function t(ok, m) { T.push((ok ? "OK  " : "NG  ") + m); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function click(el) {
    if (el) el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  }
  function waitFor(fn, n) {
    return (async function () {
      for (var i = 0; i < (n || 100); i++) { if (fn()) return true; await sleep(50); }
      return false;
    })();
  }
  function hfStore() { try { return JSON.parse(localStorage.getItem("ky2:srs:hf") || "{}"); } catch (e) { return {}; } }
  function done() {
    var bad = T.filter(function (x) { return x.indexOf("NG") === 0; }).length;
    document.documentElement.setAttribute("data-result", JSON.stringify({ t: T, errs: window.__ERRS || [], fails: bad }));
    document.title = "DONE fails=" + bad;
  }
  function tabText(id) {
    var b = document.querySelector('#srs-books .sb[data-srs="book:' + id + '"]');
    return b ? b.textContent.replace(/\s+/g, " ").trim() : "(none)";
  }

  try {
    await waitFor(function () { return !!window.__booted; }, 160);
    t(!!window.__booted, "boot 完成");

    /* 进背诵中心 → 背单词 → 高频词汇 */
    click($("#btn-memo")); await sleep(250);
    click($("#memo-body .memo-card [data-memo]")); await sleep(400);
    t($("#srs").hidden === false, "背单词面板打开");
    click($('#srs-books .sb[data-srs="book:hf"]')); await sleep(300);
    t($("#srs-title").textContent.indexOf("高频词汇") >= 0, "停在高频词汇：" + $("#srs-title").textContent);

    /* 开关默认关：显示条可见，数字是 1199 全量 */
    var scope = $("#hf-scope");
    t(scope && scope.hidden === false, "高频词汇下出现开关条");
    t(scope && /前 600 \/ 1199/.test(scope.textContent), "开关写明 前 600 / 1199：" + (scope ? scope.textContent.replace(/\s+/g, " ").slice(0, 60) : ""));
    t(scope && !!scope.querySelector(".hf-tg:not(.on)"), "开关默认是关的");
    t(/待复习 3/.test(tabText("hf")) && /未学 1195 \/ 1199/.test(tabText("hf")), "关：待复习 3 · 未学 1195 / 1199 → " + tabText("hf"));
    t(!$("#srs-books .hf-badge"), "关：词书条上没有「前600」角标");

    /* 打开开关 */
    click($("#hf-scope .hf-tg")); await sleep(350);
    t($("#hf-scope .hf-tg.on") !== null, "点一下开关变为开启态");
    t($("#srs-title").textContent.indexOf("前 600") >= 0, "标题带（前 600）：" + $("#srs-title").textContent);
    t(/待复习 1/.test(tabText("hf")) && /未学 598 \/ 600/.test(tabText("hf")), "开：待复习 1 · 未学 598 / 600 → " + tabText("hf"));
    var badge = $("#srs-books .hf-badge");
    t(badge && badge.textContent === "前600", "词书条角标 前600");
    t(/已开启/.test($("#hf-scope").textContent) && /其余 599 个/.test($("#hf-scope").textContent), "开关文案标明其余 599 个进度还在");

    /* 数据没丢：localStorage 里 4 张卡都在，只多了 cfg.topHalf */
    var s1 = hfStore();
    var keys1 = Object.keys(s1.cards || {}).sort().join(",");
    t(keys1 === "military,neighborhood,norm,would", "开关打开后 4 张卡原样都在：" + keys1);
    t(s1.cfg && s1.cfg.topHalf === true, "开关状态写进词书 cfg（随本地与云同步持久化）");
    t(s1.cards.norm.st === 2 && s1.cards.norm.reps === 2 && s1.cards.military.due, "范围外的卡数据未被改动");

    /* 排期只走前 600：当前卡是 would（范围内到期），不是 norm/military */
    var w0 = ($(".srs-word") || {}).textContent || "";
    t(/would/.test(w0), "第一张是范围内到期的 would：" + w0.replace(/\s+/g, " ").slice(0, 20));

    /* 背掉这张 → 下一张必须还在前 600 里（新词从表头开始：author） */
    click($(".srs-blank")); await sleep(120);
    click($('.sg.g3')); await sleep(200);
    var w1 = ($(".srs-word") || {}).textContent || "";
    t(/author/.test(w1) && !/norm/.test(w1), "背完 would 后下一张是范围内新词 author：" + w1.replace(/\s+/g, " ").slice(0, 20));
    var s2 = hfStore();
    t((s2.cards.would.reps || 0) > 2 && !!s2.cards.would.last, "这一背记进了 would 的卡（reps>" + 2 + "）");

    /* 词表（列表）只列范围内背过的 2 个 */
    click($("#srs-listbtn")); await sleep(200);
    var rows = $$(".srs-row");
    var rowTxt = rows.map(function (r) { return r.textContent; }).join(" | ");
    t(rows.length === 2 && /would/.test(rowTxt) && /neighborhood/.test(rowTxt) && !/norm|military/.test(rowTxt),
      "开：词表只列范围内 2 张（" + rows.length + "）");

    /* 关掉开关：回到 1199 全量，4 张卡 + 刚才的进度都在 */
    click($("#hf-scope .hf-tg")); await sleep(350);
    t($("#srs-title").textContent.indexOf("高频词汇") >= 0 && $("#srs-title").textContent.indexOf("前 600") < 0, "关：标题回到高频词汇");
    t(/待复习 2/.test(tabText("hf")) && /未学 1195 \/ 1199/.test(tabText("hf")), "关：待复习 2 · 未学 1195 / 1199 → " + tabText("hf"));
    t(!$("#srs-books .hf-badge"), "关：角标消失");
    var s3 = hfStore();
    var keys3 = Object.keys(s3.cards || {}).sort().join(",");
    t(keys3 === "military,neighborhood,norm,would", "关：4 张卡一个不少：" + keys3);
    t((s3.cards.would.reps || 0) > 2, "关：would 在开关打开期间背的进度仍在（reps=" + (s3.cards.would.reps || 0) + "）");
    t(s3.cards.norm.reps === 2 && s3.cards.military.reps === 2, "关：范围外两张卡原样回来");
    t(s3.cfg && s3.cfg.topHalf === false, "关：开关状态也落盘");

    /* 再开一次后列表可见 4 张（先把范围外卡也计回来验证 list 过滤） */
    click($("#srs-listbtn")); await sleep(200);
    var rows3 = $$(".srs-row");
    t(rows3.length === 4, "关：词表列全部 4 张（" + rows3.length + "）");

  } catch (e) {
    T.push("NG  异常：" + (e && e.message || e));
  }
  done();
})();
</script>"""


def main():
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome，跳过")
        return 2
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    assert "<body>" in src and "</body>" in src, "index.html 结构变了"
    page_html = src.replace("<body>", "<body>\n" + PRE, 1).replace("</body>", POST + "\n</body>", 1)
    tmp = os.path.join(os.environ.get("TEMP", HERE), "ky2hfhalf")
    os.makedirs(tmp, exist_ok=True)
    page = os.path.join(tmp, "t.html")
    io.open(page, "w", encoding="utf-8").write(page_html)
    dom = os.path.join(tmp, "dom.html")
    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"), "--virtual-time-budget=30000",
           "--window-size=1440,900", "--dump-dom", "file:///" + page.replace("\\", "/")]
    with io.open(dom, "w", encoding="utf-8") as f:
        subprocess.call(cmd, stdout=f, stderr=subprocess.DEVNULL)
    out = io.open(dom, encoding="utf-8", errors="replace").read()
    m = re.search(r'data-result="(.*?)"', out, re.S)
    if not m:
        print("没有拿到测试结果（页面可能没跑起来）")
        print(out[-600:])
        return 1
    d = json.loads(H.unescape(m.group(1)))
    fails = 0
    for line in d["t"]:
        print("  " + ("✓ " if line.startswith("OK") else "✗ ") + line[4:])
        if line.startswith("NG"):
            fails += 1
    if d.get("errs"):
        print("  JS 错误：" + " | ".join(d["errs"]))
    print("\n%s  %d 项，失败 %d 项" % ("✅ 全部通过" if not fails else "❌ 有失败", len(d["t"]), fails))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
