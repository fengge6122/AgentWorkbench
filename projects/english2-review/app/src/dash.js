/* dash.js —— 标注仪表盘 + 自由画笔（纯 DOM / Canvas，不依赖 app.js）
 *
 * 交互：
 *   点「B / U」后保持该工具激活，随后每点一个单词就加粗 / 划线（再点一次同一个词=取消）。
 *   点「画笔」可在正文上自由书写；「橡皮」划到哪一笔就整笔擦掉。
 *   撤销 / 还原走同一个历史栈（Ctrl+Z / Ctrl+Shift+Z），加粗、下划线、笔迹都算一步。
 *   仪表盘可拖动，位置与画笔颜色/粗细存在 localStorage。
 *
 * 数据：S.ink = [{ c: 颜色, w: 粗细, p: [[x, y], ...] }]，坐标相对 #paper 左上角。
 */
(function (root) {
  "use strict";

  var KB = "ky2:";
  var LS_POS = KB + "dashPos", LS_CFG = KB + "dashCfg";

  function ls(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function ss(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function init(hooks) {
    var H = hooks || {};
    var el = document.getElementById("dash");
    var fab = document.getElementById("dash-fab");
    var $ = function (s, r) { return (r || document).querySelector(s); };
    var canvas = null, g = null;
    var tool = "select";
    var hist = [], future = [];
    var cfg = Object.assign({ color: "#d0493f", width: 3 }, ls(LS_CFG, {}));
    var drawing = null, erasing = false;

    /* ---------------- 历史栈 ---------------- */
    function push(entry, opts) {
      if (!entry) return;
      hist.push(entry);
      if (hist.length > 120) hist.shift();
      if (!(opts && opts.keepRedo)) future = [];
      refreshUndo();
    }
    function undo() {
      var e = hist.pop();
      if (!e) { toast("没有可撤销的操作"); return; }
      try { e.undo(); } catch (err) {}
      future.push(e);
      refreshUndo();
    }
    function redo() {
      var e = future.pop();
      if (!e) { toast("没有可还原的操作"); return; }
      try { e.redo(); } catch (err) {}
      hist.push(e);
      refreshUndo();
    }
    function refreshUndo() {
      var u = $('[data-dash="undo"]', el), r = $('[data-dash="redo"]', el);
      if (u) u.style.opacity = hist.length ? "" : ".4";
      if (r) r.style.opacity = future.length ? "" : ".4";
    }
    function toast(m) { if (H.toast) H.toast(m); }

    /* ---------------- 画布 ----------------
     * 画布只覆盖「当前视口里的正文区域」，滚动时按 paper 坐标重绘。
     * 不把整篇 3 万像素高的正文铺一张大 canvas（那样要 100MB 内存，滚动还容易错位）。 */
    function ensure() {
      var paper = H.getPaper && H.getPaper();
      if (!paper) return null;
      if (canvas && canvas.parentNode !== paper) canvas = null;
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.id = "ink";
        paper.appendChild(canvas);
      }
      if (!canvas.__bound) {
        canvas.__bound = 1;
        canvas.addEventListener("pointerdown", onDown);
        canvas.addEventListener("pointermove", onMove);
        canvas.addEventListener("pointerup", onUp);
        canvas.addEventListener("pointercancel", onUp);
        canvas.addEventListener("pointerleave", function (e) { if (drawing || erasing) onUp(e); });
      }
      var r = paper.getBoundingClientRect();
      var vh = window.innerHeight || 900;
      var top = Math.max(0, Math.min(vh, r.top));
      var bottom = Math.max(0, Math.min(vh, r.bottom));
      var w = Math.max(1, Math.round(r.width));
      var h = Math.max(1, Math.round(bottom - top));
      var dpr = window.devicePixelRatio || 1;
      canvas.style.position = "fixed";
      canvas.style.left = Math.round(r.left) + "px";
      canvas.style.top = Math.round(top) + "px";
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      canvas.__off = r.top - top;     /* paper 坐标 → canvas 坐标的 y 偏移 */
      g = canvas.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvas.classList.toggle("on", tool === "pen" || tool === "eraser");
      canvas.classList.toggle("erase", tool === "eraser");
      return canvas;
    }

    function draw() {
      if (!ensure()) return;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.save();
      g.translate(0, canvas.__off || 0);
      var ink = (H.getInk && H.getInk()) || [];
      ink.forEach(function (s) {
        var pts = s.p || [];
        if (!pts.length) return;
        g.strokeStyle = s.c || "#d0493f";
        g.fillStyle = s.c || "#d0493f";
        g.lineWidth = s.w || 3;
        g.lineCap = "round";
        g.lineJoin = "round";
        if (pts.length === 1) {
          g.beginPath();
          g.arc(pts[0][0], pts[0][1], Math.max(1, (s.w || 3) / 2), 0, Math.PI * 2);
          g.fill();
          return;
        }
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.stroke();
      });
      if (drawing) {
        g.strokeStyle = drawing.c;
        g.lineWidth = drawing.w;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        g.moveTo(drawing.p[0][0], drawing.p[0][1]);
        for (var k = 1; k < drawing.p.length; k++) g.lineTo(drawing.p[k][0], drawing.p[k][1]);
        g.stroke();
      }
      g.restore();
    }

    var rafPending = false;
    function scheduleDraw() {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(function () { rafPending = false; draw(); });
    }
    window.addEventListener("scroll", scheduleDraw, { passive: true });
    window.addEventListener("resize", scheduleDraw);

    function pos(e) {
      var paper = H.getPaper();
      var r = paper.getBoundingClientRect();
      return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)];
    }

    function segDist(px, py, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var l2 = dx * dx + dy * dy;
      var t = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      var x = a[0] + t * dx, y = a[1] + t * dy;
      return Math.hypot(px - x, py - y);
    }

    function hit(x, y) {
      var ink = (H.getInk && H.getInk()) || [];
      for (var i = ink.length - 1; i >= 0; i--) {
        var st = ink[i], pts = st.p || [], tol = 8 + (st.w || 3) / 2;
        for (var j = 1; j < pts.length; j++) {
          if (segDist(x, y, pts[j - 1], pts[j]) <= tol) return i;
        }
        if (pts.length === 1 && Math.hypot(x - pts[0][0], y - pts[0][1]) <= tol) return i;
      }
      return -1;
    }

    function eraseAt(x, y) {
      var ink = H.getInk() || [];
      var i = hit(x, y);
      if (i < 0) return false;
      var removed = ink.splice(i, 1)[0];
      draw();
      if (H.save) H.save();
      push({
        undo: function () { H.getInk().splice(i, 0, removed); draw(); H.save && H.save(); },
        redo: function () { var arr = H.getInk(); var k = arr.indexOf(removed); if (k >= 0) arr.splice(k, 1); draw(); H.save && H.save(); }
      });
      return true;
    }

    /* ---------------- 指针：画笔 / 橡皮 ---------------- */
    function onDown(e) {
      if (tool !== "pen" && tool !== "eraser") return;
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      var p = pos(e);
      if (tool === "eraser") { erasing = true; eraseAt(p[0], p[1]); return; }
      drawing = { c: cfg.color, w: cfg.width, p: [p] };
      draw();
      if (canvas && canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (err) {} }
    }
    function onMove(e) {
      if (tool !== "pen" && tool !== "eraser") return;
      if (!drawing && !erasing) return;
      e.preventDefault();
      var p = pos(e);
      if (erasing) { eraseAt(p[0], p[1]); return; }
      var last = drawing.p[drawing.p.length - 1];
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) return;
      drawing.p.push(p);
      draw();
    }
    function onUp(e) {
      if (erasing) { erasing = false; return; }
      if (!drawing) return;
      var st = drawing;
      drawing = null;
      if (st.p.length === 1) st.p.push([st.p[0][0] + 0.6, st.p[0][1] + 0.6]);
      H.getInk().push(st);
      draw();
      if (H.save) H.save();
      push({
        undo: function () { var a = H.getInk(); var i = a.indexOf(st); if (i >= 0) a.splice(i, 1); draw(); H.save && H.save(); },
        redo: function () { H.getInk().push(st); draw(); H.save && H.save(); }
      });
      if (canvas && canvas.releasePointerCapture && e && e.pointerId != null) {
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      }
    }

    /* ---------------- 工具 ---------------- */
    function setTool(t) {
      tool = t || "select";
      Array.prototype.forEach.call(el.querySelectorAll('[data-dash^="tool:"]'), function (b) {
        b.classList.toggle("on", b.dataset.dash === "tool:" + tool);
      });
      var c = ensure();
      if (c) {
        c.classList.toggle("on", tool === "pen" || tool === "eraser");
        c.classList.toggle("erase", tool === "eraser");
      }
      document.body.classList.toggle("ink-tool", tool === "pen" || tool === "eraser");
      if (H.onTool) H.onTool(tool);
    }
    function currentTool() { return tool; }

    /* ---------------- 显示 / 隐藏 ---------------- */
    function place() {
      var p = ls(LS_POS, null);
      if (p && typeof p.x === "number") {
        el.style.left = Math.max(4, Math.min(window.innerWidth - 80, p.x)) + "px";
        el.style.top = Math.max(4, Math.min(window.innerHeight - 40, p.y)) + "px";
        el.style.right = "auto"; el.style.bottom = "auto";
      } else {
        el.style.left = "auto"; el.style.right = "22px";
        el.style.bottom = "24px"; el.style.top = "auto";
      }
    }
    function show() {
      el.hidden = false;
      if (fab) fab.hidden = true;
      el.classList.remove("min");
      place();
      ensure(); draw();
    }
    function hide() {
      el.hidden = true;
      if (fab) fab.hidden = false;
      setTool("select");
    }
    function toggle() { if (el.hidden) show(); else hide(); }
    function min() {
      el.classList.add("min");
      ensure(); draw();
    }
    function openFull() { el.classList.remove("min"); show(); }

    /* ---------------- 拖动 ---------------- */
    var drag = null;
    el.addEventListener("pointerdown", function (e) {
      var grip = e.target.closest('[data-dash="drag"]');
      if (!grip) return;
      e.preventDefault();
      var r = el.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      el.classList.add("dragging");
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener("pointermove", function (e) {
      if (!drag) return;
      e.preventDefault();
      var x = Math.max(4, Math.min(window.innerWidth - el.offsetWidth - 4, e.clientX - drag.dx));
      var y = Math.max(4, Math.min(window.innerHeight - el.offsetHeight - 4, e.clientY - drag.dy));
      el.style.left = x + "px"; el.style.top = y + "px";
      el.style.right = "auto"; el.style.bottom = "auto";
    });
    el.addEventListener("pointerup", function () {
      if (!drag) return;
      drag = null;
      el.classList.remove("dragging");
      ss(LS_POS, { x: parseInt(el.style.left, 10) || 0, y: parseInt(el.style.top, 10) || 0 });
    });

    /* ---------------- 点击 ---------------- */
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-dash]");
      if (!b) return;
      var act = b.dataset.dash;
      if (act === "drag") return;
      if (act === "min") { min(); return; }
      if (act === "open") { openFull(); return; }
      if (act === "close") { hide(); return; }
      if (act === "undo") { undo(); return; }
      if (act === "redo") { redo(); return; }
      if (act === "clear") {
        var ink = H.getInk() || [];
        if (!ink.length) { toast("还没有画东西"); return; }
        if (!window.confirm("清空所有画笔笔迹？（加粗/下划线不受影响）")) return;
        var old = ink.slice();
        ink.length = 0;
        H.setInk && H.setInk(ink);
        draw(); H.save && H.save();
        push({
          undo: function () { var a = H.getInk(); a.length = 0; old.forEach(function (s) { a.push(s); }); draw(); H.save && H.save(); },
          redo: function () { var a = H.getInk(); a.length = 0; draw(); H.save && H.save(); }
        });
        return;
      }
      if (act.indexOf("tool:") === 0) { setTool(act.slice(5)); return; }
      if (act.indexOf("color:") === 0) {
        cfg.color = act.slice(6);
        ss(LS_CFG, cfg);
        Array.prototype.forEach.call(el.querySelectorAll(".dash-dot"), function (d) {
          d.classList.toggle("on", d.dataset.dash === act);
        });
        return;
      }
    });

    var range = el.querySelector('[data-dash="width"]');
    if (range) {
      range.value = cfg.width;
      range.addEventListener("input", function () {
        cfg.width = Math.max(1, Math.min(8, +range.value || 3));
        ss(LS_CFG, cfg);
      });
    }
    /* 恢复颜色选中态 */
    Array.prototype.forEach.call(el.querySelectorAll(".dash-dot"), function (d) {
      d.classList.toggle("on", d.dataset.dash === "color:" + cfg.color);
    });

    if (fab) fab.addEventListener("click", show);
    refreshUndo();
    /* 手机上整条仪表盘会盖住正文，默认只留右下角小圆钮（✎），点开才铺成底部工具条 */
    if (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) hide();
    else show();   /* 桌面默认放在右下角；「退出」后缩成小圆钮，Alt+Z 随时召回 */

    /* ---------------- 对外 ---------------- */
    return {
      show: show, hide: hide, toggle: toggle, min: min, setTool: setTool,
      tool: currentTool, undo: undo, redo: redo, push: push,
      sync: function () { ensure(); draw(); },
      draw: draw,
      clearHistory: function () { hist = []; future = []; refreshUndo(); },
      canvas: function () { return canvas; }
    };
  }

  root.KY = root.KY || {};
  root.KY.dash = { init: init };
})(typeof window !== "undefined" ? window : globalThis);
