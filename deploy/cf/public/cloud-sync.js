/* cloud-sync.js —— 登录态 + 云端进度（Cloudflare Pages）
 *
 * 分工：
 *  - 启动前（__KY_GATE__）：拉远端进度，比本地新就合并进 localStorage，再让 app 启动
 *  - 运行中：store 每次落盘后防抖 3 秒推送；409 冲突则合并远端后重推一次
 *  - 断网：静默失败，dirty 保留，online / pagehide / 下次改动再推
 */
(function () {
  "use strict";

  var baseRev = 0;
  var timer = null;
  var pushing = false;
  var dirty = false;
  var dead = false;

  function $(s) { return document.querySelector(s); }

  function badge(text, kind) {
    var el = $("#cloud-badge");
    if (!el) {
      el = document.createElement("div");
      el.id = "cloud-badge";
      el.style.cssText =
        "position:fixed;z-index:9999;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));" +
        "font:12px/1.4 system-ui,-apple-system,sans-serif;padding:4px 9px;border-radius:99px;" +
        "background:rgba(255,255,255,.92);border:1px solid rgba(0,0,0,.12);color:#555;" +
        "box-shadow:0 1px 4px rgba(0,0,0,.06);pointer-events:none;transition:opacity .3s";
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.color = kind === "err" ? "#a32d2d" : kind === "ok" ? "#0f6e56" : "#5f5e5a";
    el.style.opacity = "1";
    clearTimeout(el.__t);
    if (kind === "ok") el.__t = setTimeout(function () { el.style.opacity = "0"; }, 1600);
  }

  function redirectLogin() {
    dead = true;
    location.replace("/login?next=" + encodeURIComponent(location.pathname + location.search));
    return new Promise(function () {}); // 永不 resolve，阻止 app 启动
  }

  async function pull() {
    try {
      var r = await fetch("/api/state", { credentials: "same-origin" });
      if (r.status === 401) return redirectLogin();
      if (!r.ok) return;
      var j = await r.json();
      baseRev = j.rev || 0;
      var local = window.KY && KY.store ? KY.store.snapshot() : null;
      if (j.doc && local) {
        var remote = JSON.parse(j.doc);
        if ((remote.updatedAt || 0) > (local.updatedAt || 0) + 1000) {
          KY.store.adoptMerged(remote);
          badge("已合并云端进度", "ok");
        } else if ((local.updatedAt || 0) > (remote.updatedAt || 0) + 1000) {
          dirty = true;          // 本机更新：登录后先推一次
          setTimeout(function () { flush(true); }, 800);
        }
      } else if (!j.doc && local && (local.updatedAt || 0) > 0) {
        dirty = true;            // 账号是空的：把本机已有进度认领上去
        setTimeout(function () { flush(true); }, 800);
      }
    } catch (e) {
      badge("离线模式", "err");
    }
  }

  async function flush(force) {
    if (dead || pushing) return;
    if (!dirty && !force) return;
    if (!window.KY || !KY.store) return;
    pushing = true;
    try {
      var r = await fetch("/api/state", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ baseRev: baseRev, doc: JSON.stringify(KY.store.snapshot()) }),
      });
      if (r.status === 401) { redirectLogin(); return; }
      if (r.status === 409) {
        var c = await r.json();
        if (c.doc) { try { KY.store.adoptMerged(JSON.parse(c.doc)); } catch (e) {} }
        baseRev = c.rev || baseRev;
        pushing = false;
        dirty = true;
        return flush(true);       // 合并后重推一次
      }
      if (!r.ok) { badge("同步失败，稍后重试", "err"); return; }
      var j = await r.json();
      baseRev = j.rev;
      dirty = false;
    } catch (e) {
      badge("离线，进度已存本机", "err");
    } finally {
      pushing = false;
    }
  }

  function schedule() {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; flush(); }, 15000);
  }

  window.KY = window.KY || {};
  window.KY.cloud = {
    schedule: schedule,
    flush: flush,
    get rev() { return baseRev; },
  };

  window.addEventListener("online", function () { flush(true); });
  /* 切到后台/锁屏：立刻推一次。不用 keepalive（进度 JSON 常有几百 KB，超过 keepalive 上限会静默失败） */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) flush(true);
  });

  // 关键：boot() 会等这个 Promise，确保云端进度先于首屏渲染。
  // 但网络卡住时不能让页面一直白屏：最多等 10 秒就放行，进度稍后再补同步。
  window.__KY_GATE__ = Promise.race([
    pull(),
    new Promise(function (r) { setTimeout(r, 10000); }),
  ]);
})();
