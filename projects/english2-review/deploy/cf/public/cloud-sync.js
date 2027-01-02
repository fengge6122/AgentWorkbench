/* cloud-sync.js —— 登录态 + 云端进度（Cloudflare Pages）
 *
 * 用户视角（全自动，不需要按任何按钮）：
 *  1. 打开页面 → 先去云端拿进度 → 比本机新就合并 → 再显示题目
 *  2. 每次作答/评级 → 本机立刻存 → 5 秒后自动推云端
 *  3. 切后台 / 关页面 / 断网重连 → 立刻补推
 *  4. 推送失败 → 1s、3s、9s、27s 自动重试，最长到 30s
 *  5. 两台设备同时改 → 服务端返回 409 → 自动合并两边的进度再推一次
 *
 * 右下角常驻状态条：☁ 已同步 09:31 / ⟳ 同步中 / ⚠ 离线（进度已存本机）
 * 点一下状态条可手动立即同步（日常不用点）。
 */
(function () {
  "use strict";

  var baseRev = 0;
  var timer = null;
  var pushing = false;
  var dirty = false;
  var dead = false;
  var retryTimer = null;
  var retryDelay = 1000;
  var persistText = "☁ 连接中";
  var persistKind = "";

  function $(s) { return document.querySelector(s); }

  function hhmm() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function el() {
    var e = $("#cloud-badge");
    if (!e) {
      e = document.createElement("div");
      e.id = "cloud-badge";
      e.style.cssText =
        "position:fixed;z-index:9999;left:10px;bottom:calc(10px + env(safe-area-inset-bottom));" +
        "font:12px/1.4 system-ui,-apple-system,sans-serif;padding:5px 10px;border-radius:99px;" +
        "background:rgba(255,255,255,.94);border:1px solid rgba(0,0,0,.12);color:#5f5e5a;" +
        "box-shadow:0 1px 5px rgba(0,0,0,.08);cursor:pointer;user-select:none;transition:opacity .3s";
      e.addEventListener("click", function () { flush(true); });
      document.body.appendChild(e);
    }
    return e;
  }

  /* 常驻状态：用户随时能看见「我的进度到底存没存」 */
  function status(text, kind) {
    persistText = text;
    persistKind = kind || "";
    paint();
  }

  function paint() {
    var e = el();
    e.textContent = persistText;
    e.style.color = persistKind === "err" ? "#a32d2d" : persistKind === "ok" ? "#0f6e56" : "#5f5e5a";
    e.style.opacity = "1";
  }

  /* 临时提示：1.8 秒后回到常驻状态 */
  function toast(text, kind) {
    var e = el();
    e.textContent = text;
    e.style.color = kind === "err" ? "#a32d2d" : kind === "ok" ? "#0f6e56" : "#5f5e5a";
    e.style.opacity = "1";
    clearTimeout(e.__t);
    e.__t = setTimeout(paint, 1800);
  }

  function redirectLogin() {
    dead = true;
    location.replace("/login?next=" + encodeURIComponent(location.pathname + location.search));
    return new Promise(function () {});
  }

  function retry() {
    if (retryTimer) clearTimeout(retryTimer);
    retryDelay = Math.min(retryDelay * 3, 30000);
    retryTimer = setTimeout(function () { retryTimer = null; flush(true); }, retryDelay);
  }

  function saved() {
    retryDelay = 1000;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    status("☁ 已同步 " + hhmm(), "ok");
  }

  async function pull() {
    status("⟳ 读取云端");
    try {
      var r = await fetch("/api/state", { credentials: "same-origin" });
      if (r.status === 401) return redirectLogin();
      if (!r.ok) { status("⚠ 离线 · 已存本机", "err"); return; }
      var j = await r.json();
      baseRev = j.rev || 0;
      var local = window.KY && KY.store ? KY.store.snapshot() : null;
      if (j.doc && local) {
        var remote = JSON.parse(j.doc);
        if ((remote.updatedAt || 0) > (local.updatedAt || 0) + 1000) {
          KY.store.adoptMerged(remote);
          toast("已合并云端进度", "ok");
          saved();
        } else if ((local.updatedAt || 0) > (remote.updatedAt || 0) + 1000) {
          dirty = true;
          setTimeout(function () { flush(true); }, 800);
        } else saved();
      } else if (!j.doc && local && (local.updatedAt || 0) > 0) {
        dirty = true;              // 账号是空的：把本机已有进度认领上去
        setTimeout(function () { flush(true); }, 800);
      } else saved();
    } catch (e) {
      status("⚠ 离线 · 已存本机", "err");
      retry();
    }
  }

  async function flush(force) {
    if (dead || pushing) return;
    if (!dirty && !force) return;
    if (!window.KY || !KY.store) return;
    pushing = true;
    status("⟳ 同步中");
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
        toast("已合并另一台设备的进度", "ok");
        return flush(true);
      }
      if (!r.ok) { status("⚠ 同步失败 · 重试中", "err"); retry(); return; }
      var j = await r.json();
      baseRev = j.rev;
      dirty = false;
      saved();
    } catch (e) {
      status("⚠ 离线 · 已存本机", "err");
      retry();
    } finally {
      pushing = false;
    }
  }

  function schedule() {
    dirty = true;
    status("● 待同步");
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; flush(); }, 5000);
  }

  window.KY = window.KY || {};
  window.KY.cloud = {
    schedule: schedule,
    flush: flush,
    get rev() { return baseRev; },
    get dirty() { return dirty; },
  };

  window.addEventListener("online", function () { flush(true); });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) flush(true);
  });
  window.addEventListener("pagehide", function () { if (dirty) flush(true); });

  // boot() 等这个 Promise，确保云端进度先于首屏渲染；网络卡住最多等 10 秒。
  window.__KY_GATE__ = Promise.race([
    pull(),
    new Promise(function (r) { setTimeout(r, 10000); }),
  ]);
})();
