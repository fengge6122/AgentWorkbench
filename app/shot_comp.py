# -*- coding: utf-8 -*-
"""shot_comp.py —— 作文模块验收截图（PC 1440×900 / 手机 390×844）

用法：python app/shot_comp.py
产出：docs/screenshots/作文_*.png
"""
import io
import json
import os
import subprocess
import tempfile

import tmpclean

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "docs", "screenshots")
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]

PRE = io.open(os.path.join(HERE, "test_ui_pre.html"), encoding="utf-8").read()

SAMPLE = ("As is shown in the bar chart, a survey on students' main gains from a university's "
          "labor practice course lists four benefits. Learning relevant knowledge tops the list "
          "at 91.3%, closely followed by improved hands-on ability at 84.8%. Feeling relaxed "
          "accounts for 54.4%, while enhanced cooperation ranks lowest, at only 32.6%.\\n\\n"
          "Behind these figures lies a clear message. That knowledge and practical skills score "
          "so high suggests such courses effectively combine theory with practice. The low figure "
          "for cooperation, however, may indicate that most tasks are completed individually.")


GRADE_JSON = {
  "schema_version": "1.0",
  "estimated_score": {"min": 7, "max": 8, "max_score": 15, "note": "AI估分，仅供参考"},
  "dimensions": {
    "content_completion": {"score": 7, "note": "两项任务都写了，但数据读得不够具体"},
    "language_accuracy": {"score": 6, "note": "主谓一致与拼写各错一处"},
    "grammar_spelling": {"score": 6, "note": ""},
    "vocabulary_expression": {"score": 7, "note": ""},
    "structure_coherence": {"score": 8, "note": "三段结构清楚"}
  },
  "grammar_corrections": [
    {"id": "G001", "original": "more and more people chooses", "corrected": "more and more people choose",
     "error_type": "grammar", "explanation_zh": "people 是复数，谓语用原形 choose。", "severity": "major", "confidence": 0.98},
    {"id": "G002", "original": "In my opion", "corrected": "In my opinion",
     "error_type": "spelling", "explanation_zh": "opinion 漏了一个 i。", "severity": "major", "confidence": 0.99},
    {"id": "G003", "original": "the number of students who choose", "corrected": "the number of students choosing",
     "error_type": "expression", "explanation_zh": "定语从句可压缩成分词短语，更紧凑。", "severity": "minor", "confidence": 0.7}
  ],
  "content_review": {
    "requirements": [
      {"index": 1, "requirement": "describe and interpret the chart", "status": "partial",
       "evidence": "Learning relevant knowledge tops the list at 91.3%.",
       "problem": "只念了最高一项，没有读出最高与最低之间的一升一降对比。",
       "suggestion": "补一句：cooperation ranks lowest at 32.6%, nearly 60 points below knowledge."},
      {"index": 2, "requirement": "give your comments", "status": "done",
       "evidence": "In my view, such courses deserve more attention.", "problem": "", "suggestion": ""}
    ],
    "missing_points": [], "off_topic_points": [], "redundant_points": [],
    "overall_comment": "结构完整、语句基本可读，主要问题在数据解读偏浅与两处硬伤。"
  },
  "content_improvements": [],
  "minimal_corrected_essay": "As is shown in the bar chart, a survey lists four benefits. Learning relevant knowledge tops the list at 91.3%, followed by hands-on ability at 84.8%. In my opinion, such courses are valuable.",
  "polished_reference_essay": "As the bar chart indicates, a survey on students' gains from a labor practice course reveals a clear ranking. Knowledge comes first at 91.3%, while cooperation lags far behind at 32.6%. This gap suggests that such courses should add more group tasks.",
  "template_candidates": [{"category_path": ["大作文", "第一段", "细节描述"], "cue_zh": "最高项｜紧随其后｜最低项",
    "english": "Learning relevant knowledge tops the list at 91.3%, followed by hands-on ability at 84.8%, while cooperation ranks lowest at 32.6%.",
    "translation_zh": "相关知识以 91.3% 居首，动手能力 84.8% 紧随其后，合作能力以 32.6% 垫底。",
    "usage_notes": "静态图排名描述，三项并列", "priority": "core"}],
  "vocabulary_candidates": [],
  "summary": "内容切题但读图偏浅；语法两处硬伤，已逐条列出。",
  "needs_human_review": True
}

REVIEW_JSON = {
  "schema_version": "1.0",
  "error_verdicts": [
    {"id": "G001", "verdict": "keep", "reason_zh": "主谓一致确实错"},
    {"id": "G002", "verdict": "keep", "reason_zh": "拼写错"},
    {"id": "G003", "verdict": "keep", "reason_zh": "表达可优化，保留为建议"}
  ],
  "missed_errors": [], "requirement_verdicts": [], "essay_notes": {}, "summary": ""
}

GRADE_JS = """
<script>
(function(){
  var G = __GRADE__, R = __REVIEW__;
  window.__G = G;
  window.confirm = function(){ return true; };
  try { localStorage.setItem("ky2:settings", JSON.stringify({apiKey:"sk-shot", baseUrl:"https://api.deepseek.com", modelWord:"deepseek-chat"})); } catch(e){}
  window.__ERRS = [];
  window.addEventListener("error", function(e){ window.__ERRS.push(String(e.message||e)); });
  window.fetch = function(url, opt){
    var body = {}; try { body = JSON.parse((opt&&opt.body)||'{}'); } catch(e){}
    var sys = ((body.messages||[])[0]||{}).content||'';
    var payload = /独立的复核教师/.test(sys) ? R : G;
    return Promise.resolve({ ok:true, status:200, text:function(){return Promise.resolve('');},
      json:function(){ return Promise.resolve({choices:[{message:{content:JSON.stringify(payload)}}],usage:{}}); }});
  };
})();
</script>
""".replace("__GRADE__", json.dumps(GRADE_JSON, ensure_ascii=False)).replace("__REVIEW__", json.dumps(REVIEW_JSON, ensure_ascii=False))

STATE_GRADE = """
  document.getElementById('btn-comp').click();
  await sleep(120);
  document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
  await sleep(200);
  var ta = document.getElementById('cw-text');
  ta.value = "As is shown in the bar chart, a survey on students' main gains from a labor practice course lists four benefits. "
    + "Learning relevant knowledge tops the list at 91.3%, closely followed by improved hands-on ability at 84.8%. "
    + "In my opion, more and more people chooses such courses because they are useful.";
  ta.dispatchEvent(new Event('input', {bubbles:true}));
  await sleep(200);
  document.querySelector('#comp [data-c="startpause"]').click();
  await sleep(500);
  document.querySelector('#comp [data-c="submit"]').click();
  await sleep(300);
  var gb = document.querySelector('#comp [data-c="grade"]');
  if (gb) gb.click();
  for (var k=0;k<80;k++){ if (document.querySelector('#comp .cw-ghead')) break; await sleep(100); }
  await sleep(300);
  window.scrollTo(0,0);
"""

JS = {
    # 列表
    "list": """document.getElementById('btn-comp').click();""",
    # 写作页（2024 大作文，含配图，写了半篇）
    # 首页（只为看顶栏入口）
    "home": "",
    "write": """
      document.getElementById('btn-comp').click();
      await sleep(120);
      document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
      await sleep(200);
      var ta = document.getElementById('cw-text');
      ta.value = "%s";
      ta.dispatchEvent(new Event('input', {bubbles:true}));
      await sleep(200);
      document.querySelector('#comp [data-c="startpause"]').click();
      await sleep(600);
    """ % SAMPLE,
    # 手机上把题目收起来之后（整屏写作）
    "writefold": """
      document.getElementById('btn-comp').click();
      await sleep(120);
      document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
      await sleep(200);
      var ta = document.getElementById('cw-text');
      ta.value = "%s";
      ta.dispatchEvent(new Event('input', {bubbles:true}));
      await sleep(150);
      document.querySelector('#comp [data-c="startpause"]').click();
      await sleep(200);
      KY.comp._fold(true);
      await sleep(400);
    """ % SAMPLE,
    "grade": STATE_GRADE,    # 历史（先造两条：交卷一次，再看历史）
    "hist": """
      document.getElementById('btn-comp').click();
      await sleep(120);
      document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
      await sleep(200);
      var ta = document.getElementById('cw-text');
      ta.value = "%s";
      ta.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('#comp [data-c="startpause"]').click();
      await sleep(400);
      window.confirm = function(){ return true; };
  try { localStorage.setItem("ky2:settings", JSON.stringify({apiKey:"sk-shot", baseUrl:"https://api.deepseek.com", modelWord:"deepseek-chat"})); } catch(e){}
      document.querySelector('#comp [data-c="submit"]').click();
      await sleep(200);
      document.querySelector('#comp [data-c="back"]').click();
      await sleep(100);
      document.querySelector('#comp [data-c="pick"][data-qid="2023-english-two-b"]').click();
      await sleep(150);
      var ta2 = document.getElementById('cw-text');
      ta2.value = "The chart above illustrates the changes in the number of museum visits in China.";
      ta2.dispatchEvent(new Event('input', {bubbles:true}));
      await sleep(150);
      document.querySelector('#comp [data-c="startpause"]').click();
      await sleep(300);
      document.querySelector('#comp [data-c="submit"]').click();
      await sleep(200);
      document.querySelector('#comp [data-c="back"]').click();
      await sleep(100);
      document.querySelector('#comp [data-c="history"]').click();
      await sleep(200);
    """ % SAMPLE,
    # 积累面板（四本账入口）
    "acc": STATE_GRADE + """
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(400);
    """,
    # 模板库
    "tpl": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(500);
    """,
    # 分类多级选择器（停在「大作文」这一层）
    "pick": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(400);
      document.querySelector('#comp [data-c="tpl-new"]').click();
      await sleep(250);
      document.querySelector('#comp [data-c="cat-open"]').click();
      await sleep(300);
      document.querySelector('#comp [data-c="cat-go"][data-i="0"]').click();
      await sleep(200);
      var picks = Array.prototype.slice.call(document.querySelectorAll('#cw-cat .cw-cat-i'));
      for (var i = 0; i < picks.length; i++) {
        var nm = picks[i].querySelector('.nm');
        if (nm && nm.textContent === '大作文') { picks[i].click(); break; }
      }
      await sleep(300);
    """,
    # 校验面板（导出 md / 让 DS 判）
    "verify": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(400);
      document.querySelector('#comp [data-c="verify-open"]').click();
      await sleep(350);
    """,
    # 默写结果：规则判错 → 标准答案下面列历史错点
    "memo2": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(400);
      for (var i = 0; i < 3; i++) {
        var o = document.querySelectorAll('#comp [data-c="tpl-ok"]');
        if (o[i]) o[i].click();
        await sleep(140);
      }
      document.querySelector('#comp [data-c="tpl-scope"][data-v="verified"]').click();
      await sleep(250);
      var one = document.querySelector('#comp [data-c="memo-one"]');
      if (one) one.click();
      await sleep(450);
      var ta = document.getElementById('memo-in');
      if (ta) {
        ta.value = "It gives me great pleasur to write to you";
        ta.dispatchEvent(new Event('input', {bubbles:true}));
      }
      await sleep(150);
      var ck = document.querySelector('#comp [data-c="memo-check"]');
      if (ck) ck.click();
      await sleep(450);
    """,
    # 模板库 · 手机抽屉展开（R1）
    "tpl2": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(500);
      var tb = document.querySelector('#comp [data-c="tree-open"]');
      if (tb) tb.click();
      await sleep(450);
    """,
    # 替换词组弹层（R3）：点第一条卡的「换 / DS / 自己加」
    "vars": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(500);
      var q = document.querySelector('#cat-q') || document.querySelector('.cw-sb input');
      var vb = document.querySelectorAll('#comp [data-c="var-open"]');
      if (vb.length) vb[0].click();
      await sleep(400);
    """,
    # 批改报告 · 人工编辑弹层（R6）
    "edit": STATE_GRADE + """
      var eb = document.querySelectorAll('#comp [data-c="err-edit"]');
      if (eb[0]) eb[0].click();
      await sleep(400);
    """,
    # 提示词中心（R7）
    "prompt": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="prompt-open"]').click();
      await sleep(500);
    """,
    # 错题本（先批改，再收 2 条）
    "err": STATE_GRADE + """
      /* 每次点击都会重渲染，节点会失效，所以每轮重新取 */
      for (var n=0;n<2;n++){
        var bs = document.querySelectorAll('#comp [data-c="err-take"]');
        if (bs[n]) bs[n].click();
        await sleep(160);
      }
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(150);
      document.querySelector('.cw-book-b[data-c="err"]').click();
      await sleep(400);
    """,
    # 默写（模板）
    "memo": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="more"]').click();
      await sleep(120);
      document.querySelector('.cw-book-b[data-c="tpl"]').click();
      await sleep(600);
      for (var i=0;i<4;i++){
        var okb = document.querySelectorAll('#comp [data-c="tpl-ok"]');
        if (!okb[i]) break;
        okb[i].click();
        await sleep(120);
      }
      await sleep(300);
      document.querySelector('#comp [data-c="memo-start"]').click();
      await sleep(500);
      var mi = document.getElementById('memo-in');
      if (mi) { mi.value = "It gives me great pleasure"; }
    """,
    # 全文默写（题干 + 中文提示）
    "full": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
      await sleep(250);
      document.querySelector('#comp [data-c="memo-full"]').click();
      await sleep(500);
      var fi = document.getElementById('memo-full-in');
      if (fi) { fi.value = "As is shown in the bar chart, a survey on students' gains from a labor practice course lists four benefits."; }
    """,
    # GPT 复核 JSON 导入预览（用一条还没批改的作答，展示新增条数）
    "gpt": """
      document.getElementById('btn-comp').click();
      await sleep(150);
      document.querySelector('#comp [data-c="pick"][data-qid="2024-english-two-b"]').click();
      await sleep(200);
      var ta = document.getElementById('cw-text');
      ta.value = "As is shown in the bar chart, a survey on students' main gains from a labor practice course lists four benefits. "
        + "Learning relevant knowledge tops the list at 91.3%, closely followed by improved hands-on ability at 84.8%. "
        + "In my opion, more and more people chooses such courses because they are useful.";
      ta.dispatchEvent(new Event('input', {bubbles:true}));
      await sleep(200);
      document.querySelector('#comp [data-c="startpause"]').click();
      await sleep(400);
      document.querySelector('#comp [data-c="submit"]').click();
      await sleep(300);
      document.querySelector('#comp [data-c="gpt-open"]').click();
      await sleep(300);
      var a = KY.comp.state().attempts.filter(function(x){ return x.status === "submitted"; }).slice(-1)[0];
      var o = JSON.parse(JSON.stringify(window.__G));
      o.attempt_id = a.id; o.question_id = a.qid;
      o.template_candidates[0].category_path = ["大作文", "第一段：总体描述＋细节描述＋社会现象", "总体描述｜单图表万能句"];
      document.getElementById('gpt-in').value = JSON.stringify(o, null, 2);
      await sleep(150);
      document.querySelector('#comp [data-c="gpt-parse"]').click();
      await sleep(500);
    """,
}


def page(state):
    return """<script>
(async function(){
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  for (var i=0;i<200;i++){ if(window.__booted) break; await sleep(50); }
  await sleep(200);
  %s
  await sleep(600);
})();
</script>""" % JS[state]


def shot(state, w, h, name, scale=1, mobile=False):
    """Chrome headless 在 Windows 上会把窗口宽度夹到约 491 DIP，
    --window-size=390 得到的截图会按 491 布局再裁到 390（右侧内容被切）。
    所以手机端改为「外套一层固定 390px 的 iframe」，再裁出 390×844。"""
    exe = next((p for p in CHROME if os.path.exists(p)), None)
    if not exe:
        print("找不到 Chrome")
        return
    tmp = tmpclean.mkdtemp("ky2shot")
    src = io.open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    body = src.replace("<body>", "<body>\n" + PRE + "\n" + GRADE_JS, 1).replace("</body>", page(state) + "\n</body>", 1)
    p = os.path.join(tmp, "s.html")
    io.open(p, "w", encoding="utf-8").write(body)
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, name)

    target = p
    win = (w, h)
    if mobile:
        wrap = os.path.join(tmp, "w.html")
        io.open(wrap, "w", encoding="utf-8").write(
            '<!doctype html><html><body style="margin:0;background:#fff">'
            '<iframe src="s.html" style="width:%dpx;height:%dpx;border:0;display:block"></iframe>'
            "</body></html>" % (w, h))
        target = wrap
        win = (w + 40, h + 40)

    cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=" + os.path.join(tmp, "prof"),
           "--virtual-time-budget=25000", "--hide-scrollbars",
           "--allow-file-access-from-files",
           "--force-device-scale-factor=%d" % scale,
           "--window-size=%d,%d" % win,
           "--screenshot=" + out, "file:///" + target.replace("\\", "/")]
    subprocess.call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    if mobile and os.path.exists(out):
        ff = r"D://360Downloads//Anaconda//Library//bin//ffmpeg.exe"
        if os.path.exists(ff):
            tmpout = out + ".crop.png"
            subprocess.call([ff, "-hide_banner", "-loglevel", "error", "-i", out,
                             "-vf", "crop=%d:%d:0:0" % (w * scale, h * scale),
                             tmpout, "-y"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if os.path.exists(tmpout):
                os.replace(tmpout, out)
    print(("  ok  " if os.path.exists(out) else "  FAIL ") + name,
          ("%.0f KB" % (os.path.getsize(out) / 1024)) if os.path.exists(out) else "")


if __name__ == "__main__":
    import sys
    only = [x for x in sys.argv[1:] if not x.startswith("-")]
    def want(k):
        return not only or k in only
    if want("list"):
        shot("list", 1440, 900, "作文_列表_PC.png")
        shot("list", 390, 844, "作文_列表_手机.png", 2, mobile=True)
    if want("home"):
        shot("home", 390, 844, "手机_首页顶栏.png", 2, mobile=True)
    if want("write"):
        shot("write", 1440, 900, "作文_写作_PC.png")
        shot("write", 390, 844, "作文_写作_手机.png", 2, mobile=True)
        shot("writefold", 390, 844, "作文_写作_手机_收起题目.png", 2, mobile=True)
    if want("hist"):
        shot("hist", 1440, 900, "作文_历史_PC.png")
        shot("hist", 390, 844, "作文_历史_手机.png", 2, mobile=True)
    if want("grade"):
        shot("grade", 1440, 1680, "作文_批改_PC.png")
        shot("grade", 390, 844, "作文_批改_手机.png", 2, mobile=True)
    if want("acc"):
        shot("acc", 1440, 900, "作文_积累面板_PC.png")
        shot("acc", 390, 844, "作文_积累面板_手机.png", 2, mobile=True)
    if want("tpl"):
        shot("tpl", 1440, 900, "作文_模板库_PC.png")
        shot("tpl", 390, 844, "作文_模板库_手机.png", 2, mobile=True)
    if want("err"):
        shot("err", 1440, 900, "作文_错题本_PC.png")
        shot("err", 390, 844, "作文_错题本_手机.png", 2, mobile=True)
    if want("memo"):
        shot("memo", 1440, 900, "作文_默写_PC.png")
        shot("memo", 390, 844, "作文_默写_手机.png", 2, mobile=True)
    if want("full"):
        shot("full", 1440, 900, "作文_全文默写_PC.png")
        shot("full", 390, 844, "作文_全文默写_手机.png", 2, mobile=True)
    if want("gpt"):
        shot("gpt", 1440, 1000, "作文_GPT导入_PC.png")
        shot("gpt", 390, 844, "作文_GPT导入_手机.png", 2, mobile=True)
    if want("pick"):
        shot("pick", 1440, 900, "作文_分类选择器_PC.png")
        shot("pick", 390, 844, "作文_分类选择器_手机.png", 2, mobile=True)
    if want("verify"):
        shot("verify", 1440, 900, "作文_校验面板_PC.png")
        shot("verify", 390, 844, "作文_校验面板_手机.png", 2, mobile=True)
    if want("memo2"):
        shot("memo2", 1440, 950, "作文_默写错点_PC.png")
        shot("memo2", 390, 844, "作文_默写错点_手机.png", 2, mobile=True)
    if want("tpl2"):
        shot("tpl2", 390, 844, "作文_模板库_手机_目录.png", 2, mobile=True)
        shot("tpl2", 1440, 900, "作文_模板库_收起目录.png")
    if want("vars"):
        shot("vars", 1440, 900, "作文_替换词组_PC.png")
        shot("vars", 390, 844, "作文_替换词组_手机.png", 2, mobile=True)
    if want("edit"):
        shot("edit", 1440, 900, "作文_报告编辑_PC.png")
        shot("edit", 390, 844, "作文_报告编辑_手机.png", 2, mobile=True)
    if want("prompt"):
        shot("prompt", 1440, 1000, "作文_提示词中心_PC.png")
        shot("prompt", 390, 844, "作文_提示词中心_手机.png", 2, mobile=True)
