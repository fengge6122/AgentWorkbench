/* tts.js —— 发音封装（SpeechSynthesis），专治"点了没声音"
 *
 * 本地实测踩到的三个静音原因（都会静默失败，控制台连报错都没有）：
 *  1) utterance 被 GC：`new SpeechSynthesisUtterance()` 用完即丢，Chrome 在语音真正
 *     出队前可能已经把它回收掉 → 什么都不播。必须持有强引用（current/KEEP）。
 *  2) cancel() 与 speak() 在同一 tick：Chrome 会把刚入队的新 utterance 一起取消。
 *     中间必须隔一个 tick（这里留 80ms）。
 *  3) getVoices() 首次返回空数组（voiceschanged 尚未触发）：此时若强行按 lang 选，
 *     某些版本会选到不支持该语言的音色而静音。要等一次 voiceschanged，并优先本地音色。
 *
 * 另外加了看门狗：如果既没有 onend 也没有 onerror（Chrome 偶尔会这样卡住），
 * 超时后记为 timeout 并继续队列，不会让后面的词全部哑掉。
 */
(function (root) {
  "use strict";

  var synth = root.speechSynthesis || null;
  var U = root.SpeechSynthesisUtterance || null;

  var voices = [];
  var voicesAsked = false;
  var current = null;          // 当前 utterance 的强引用（防 GC）
  var keep = [];               // 最近几条也留个引用，双保险
  var timer = null;            // 重复朗读的间隔计时
  var watchdog = null;
  var gen = 0;                 // 每次 stop/新任务自增，旧回调直接作废
  var lastError = "";
  var speakingCount = 0;
  var mode = "auto";        /* auto=先用系统语音；audio=改用有道发音（系统语音失败/只露出在线 Google 音色时） */
  var audioEl = null;

  function clamp(n, a, b) { n = Number(n); if (!isFinite(n)) n = a; return n < a ? a : (n > b ? b : n); }

  function loadVoices() {
    if (!synth) return voices;
    try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
    if (!voices.length && !voicesAsked) {
      voicesAsked = true;
      try {
        synth.addEventListener("voiceschanged", function () {
          try { voices = synth.getVoices() || []; } catch (e) {}
        });
      } catch (e) {
        try { synth.onvoiceschanged = function () { voices = synth.getVoices() || []; }; } catch (e2) {}
      }
    }
    return voices;
  }

  /* 选音色：指定 uri > 本地英语 > 英语 > 第一个 */
  function pick(uri) {
    var list = loadVoices();
    if (!list.length) return null;
    var i, v;
    if (uri) {
      for (i = 0; i < list.length; i++) if (list[i].voiceURI === uri || list[i].name === uri) return list[i];
    }
    /* 优先"本地英语"（离线也能读），其次系统自带英语（Windows 的 Microsoft Zira/Aria），最后才是在线音色 */
    var en = [], localEn = [], local = [];
    for (i = 0; i < list.length; i++) {
      v = list[i];
      if (/^en([-_]|$)/i.test(v.lang || "")) {
        en.push(v);
        if (v.localService) localEn.push(v);
      }
      if (v.localService) local.push(v);
    }
    var nat = function (arr) {
      for (var j = 0; j < arr.length; j++) {
        if (/Microsoft|Zira|Aria|Guy|David|Mark|Huihui|Kangkang/i.test(arr[j].name || "")) return arr[j];
      }
      return null;
    };
    return nat(localEn) || localEn[0] || nat(en) || en[0] || local[0] || list[0] || null;
  }

  function clean(text) {
    var t = String(text == null ? "" : text);
    /* 只留英文与必要符号，避免中文/特殊符号让某些音色直接不读 */
    t = t.replace(/[^A-Za-z'\- ]+/g, " ").replace(/\s+/g, " ").trim();
    return t;
  }

  function alive(u) {
    var i = keep.indexOf(u);
    if (i >= 0) setTimeout(function () { var j = keep.indexOf(u); if (j >= 0) keep.splice(j, 1); }, 1500);
  }

  /* 兜底发音：有道词典的 mp3（国内直连通常比 Google TTS 稳） */
  function speakAudio(text, rate, done) {
    try {
      if (audioEl) { try { audioEl.pause(); } catch (e) {} audioEl = null; }
      if (!root.Audio) { done(false, "audio"); return; }
      var a = new root.Audio("https://dict.youdao.com/dictvoice?audio=" +
        encodeURIComponent(text) + "&type=2");
      try { a.playbackRate = clamp(rate, 0.5, 1.5); } catch (e) {}
      var fin = false;
      a.onended = function () { if (!fin) { fin = true; done(true); } };
      a.onerror = function () { if (!fin) { fin = true; done(false, "audio"); } };
      audioEl = a;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () { if (!fin) { fin = true; done(false, "audio"); } });
    } catch (e) { done(false, "audio"); }
  }

  function stop() {
    gen++;
    if (timer) { clearTimeout(timer); timer = null; }
    if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    speakingCount = 0;
    if (synth) { try { synth.cancel(); } catch (e) {} }
    if (audioEl) { try { audioEl.pause(); } catch (e) {} audioEl = null; }
    current = null;
  }

  function once(text, opt, done) {
    var g = gen;
    if (!synth || !U) { lastError = "unsupported"; done(false, "unsupported"); return; }
    var t = clean(text);
    if (!t) { done(false, ""); return; }
    /* 音色表还没加载好时，等一帧再试一次（Chrome 首次 getVoices() 常为空） */
    if (!opt._retried && !loadVoices().length) {
      opt._retried = 1;
      setTimeout(function () { if (g === gen) once(text, opt, done); }, 220);
      return;
    }
    var u;
    try { u = new U(t); } catch (e) { lastError = "ctor"; done(false, "ctor"); return; }
    var v = pick(opt.voice);
    if (v) { try { u.voice = v; } catch (e) {} }
    u.lang = (v && v.lang) || "en-US";
    u.rate = clamp(opt.rate, 0.5, 1.5);
    u.pitch = 1;
    u.volume = 1;

    var finished = false;
    function fin(ok, err) {
      if (finished) return;
      finished = true;
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      speakingCount = Math.max(0, speakingCount - 1);
      if (!ok && err) lastError = err;
      alive(u);
      if (g === gen) done(ok, err);
    }

    u.onend = function () { fin(true); };
    u.onerror = function (e) { fin(false, (e && e.error) || "error"); };
    u.onstart = function () { lastError = ""; };

    /* 关键 1：强引用 */
    current = u;
    keep.push(u);
    if (keep.length > 8) keep.shift();

    speakingCount++;
    try {
      if (synth.paused) synth.resume();
      synth.speak(u);
    } catch (e) {
      fin(false, String((e && e.message) || e));
      return;
    }

    /* 关键 2：看门狗 —— 真的一点动静都没有时不要卡死队列 */
    var ms = 2500 + t.length * 120;
    watchdog = setTimeout(function () {
      watchdog = null;
      if (!finished && g === gen) fin(false, "timeout");
    }, ms);
  }

  /* say(word, {times:2, gap:280, rate:0.9, voice:""}) */
  function say(text, opts) {
    opts = opts || {};
    var times = clamp(opts.times == null ? 1 : opts.times, 1, 10);
    var gap = clamp(opts.gap == null ? 280 : opts.gap, 60, 3000);
    var opt = { rate: opts.rate == null ? 0.9 : opts.rate, voice: opts.voice || "" };
    if (!synth || !U) { lastError = "unsupported"; return 0; }

    stop();                       /* 先清场（含 cancel），再进下一 tick 说话 */
    var my = gen;
    var i = 0;
    var reported = false;

    function fail(err) {
      if (reported) return;
      reported = true;
      lastError = err || "error";
      if (typeof opts.onError === "function") {
        try { opts.onError(lastError); } catch (e) {}
      }
    }

    function runOnce(cb) {
      if (mode === "audio") { speakAudio(clean(text), opt.rate, cb); return; }
      once(text, opt, function (ok, err) {
        /* 系统语音失败（常见：只有在线 Google 音色且网络不通）→ 自动切到音频兜底 */
        if (!ok && err && err !== "unsupported") {
          mode = "audio";
          speakAudio(clean(text), opt.rate, cb);
          return;
        }
        cb(ok, err);
      });
    }

    function next() {
      if (my !== gen) return;
      if (i >= times) return;
      i++;
      runOnce(function (ok, err) {
        if (my !== gen) return;
        if (!ok) fail(err);
        if (i >= times) return;
        timer = setTimeout(next, gap);
      });
    }
    /* 关键 3：cancel 与 speak 之间留一个 tick */
    timer = setTimeout(next, 80);
    return times;
  }

  function diag() {
    var list = loadVoices();
    var v = pick("");
    return {
      supported: !!(synth && U),
      count: list.length,
      en: list.filter(function (x) { return /^en([-_]|$)/i.test(x.lang || ""); }).length,
      voice: v ? (v.name + " (" + v.lang + (v.localService ? "·本地" : "·在线") + ")") : "无",
      lastError: lastError || "",
      mode: mode,
      speaking: speakingCount > 0
    };
  }

  function listVoices() {
    return loadVoices().map(function (v) {
      return { uri: v.voiceURI, name: v.name, lang: v.lang, local: !!v.localService };
    });
  }

  root.KY = root.KY || {};
  root.KY.tts = {
    say: say, stop: stop, pick: pick, voices: listVoices, diag: diag,
    supported: function () { return !!(synth && U); },
    _clean: clean
  };
})(typeof window !== "undefined" ? window : globalThis);
