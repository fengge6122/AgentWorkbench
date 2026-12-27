/**
 * 英语二复盘系统 · Cloudflare Pages Functions API
 * 路由：/api/health /api/register /api/login /api/logout /api/me /api/state
 *      /api/admin/invite /api/admin/invites /api/admin/reset
 *
 * 说明：
 *  - 密码：HMAC-SHA256(Pepper) → PBKDF2-SHA256 5 万次加盐。
 *    免费版 Worker 单请求只有 10ms CPU，PBKDF2 10 万次约 23ms 会报 1102；
 *    Pepper 由 env.PASSWORD_PEPPER 提供（不进库），用 5 万次即可兼顾强度与配额。
 *  - 登录态是 HMAC 签名的 Cookie（无服务端 session 表），静态资源不查库
 *  - 进度 doc 以 gzip BLOB 存 D1，规避单行体积上限；rev 做乐观并发控制
 */

const ITER = 50000;
const MAX_DOC = 8 * 1024 * 1024;
const COOKIE = "ky2";
const TTL_MS = 30 * 24 * 3600 * 1000;

const enc = new TextEncoder();

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

function b64(buf) {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function b64u(buf) {
  return b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64u(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s + "=".repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
}

async function hmac(data, secret) {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function pepperOf(pw, pepper) {
  if (!pepper) return enc.encode(pw);
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(pw)));
}

async function hashPassword(pw, saltB64, pepper, iter = ITER) {
  const salt = unb64u(saltB64);
  const material = await pepperOf(pw, pepper);
  const key = await crypto.subtle.importKey(
    "raw", material, { name: "PBKDF2" }, false, ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, key, 256
  );
  return b64u(bits);
}

async function makePass(pw, pepper) {
  const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const h = await hashPassword(pw, salt, pepper);
  return `pbkdf2p$${ITER}$${salt}$${h}`;
}

async function verifyPass(pw, stored, pepper) {
  try {
    const [algo, iter, salt, hash] = String(stored).split("$");
    if (algo !== "pbkdf2p" && algo !== "pbkdf2") return false;
    const h = await hashPassword(pw, salt, algo === "pbkdf2p" ? pepper : "", +iter || ITER);
    return safeEqual(h, hash);
  } catch (e) {
    return false;
  }
}

function getCookie(req, name) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

function setCookie(req, value, maxAge = TTL_MS / 1000) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function currentUser(ctx) {
  const c = getCookie(ctx.request, COOKIE);
  if (!c) return null;
  const [uid, exp, sig] = c.split(".");
  if (!uid || !exp || !sig) return null;
  if (!(Date.now() < +exp)) return null;
  const want = await hmac(`${uid}.${exp}`, ctx.env.SESSION_SECRET);
  if (!safeEqual(want, sig)) return null;
  return Number(uid);
}

async function makeSession(uid, env) {
  const exp = Date.now() + TTL_MS;
  const sig = await hmac(`${uid}.${exp}`, env.SESSION_SECRET);
  return `${uid}.${exp}.${sig}`;
}

async function gzipStr(str) {
  const cs = new CompressionStream("gzip");
  const w = cs.writable.getWriter();
  w.write(enc.encode(str));
  await w.close();
  return await new Response(cs.readable).arrayBuffer();
}

async function gunzipText(buf) {
  const ds = new DecompressionStream("gzip");
  const w = ds.writable.getWriter();
  w.write(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
  await w.close();
  return await new Response(ds.readable).text();
}

function validName(s) {
  return typeof s === "string" && /^[A-Za-z0-9_-]{3,32}$/.test(s);
}
function validPass(s) {
  return typeof s === "string" && s.length >= 8 && s.length <= 200;
}

async function readBody(req) {
  const ct = req.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return null;
  try {
    return await req.json();
  } catch (e) {
    return null;
  }
}

async function rateLimited(env, ip) {
  const now = Date.now();
  const win = now - 10 * 60 * 1000;
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM login_attempts WHERE ip = ? AND at > ?"
  ).bind(ip, win).first();
  return (row?.c || 0) >= 8;
}

async function noteFail(env, ip) {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO login_attempts (ip, at) VALUES (?, ?)").bind(ip, now).run();
  if (Math.random() < 0.05) {
    await env.DB.prepare("DELETE FROM login_attempts WHERE at < ?").bind(now - 86400000).run();
  }
}

function adminOk(ctx) {
  const secret = ctx.env.ADMIN_SECRET || "";
  const given = ctx.request.headers.get("x-admin-secret") || "";
  return !!secret && safeEqual(given, secret);
}

function randCode(n = 8) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
}

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = "/api/" + (ctx.params.path || []).join("/");
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.SESSION_SECRET || !env.PASSWORD_PEPPER) {
    return json({ error: "服务端未配置 SESSION_SECRET / PASSWORD_PEPPER" }, 500);
  }

  try {
    if (path === "/api/health") return json({ ok: true, t: Date.now() });

    if (path === "/api/register" && method === "POST") {
      const b = await readBody(request);
      if (!b || !validName(b.username) || !validPass(b.password)) {
        return json({ error: "用户名 3–32 位字母数字下划线，密码至少 8 位" }, 400);
      }
      const uname = String(b.username).toLowerCase();
      const cnt = await env.DB.prepare("SELECT COUNT(*) AS c FROM users").first();
      const bootstrap = (cnt?.c || 0) === 0;
      let invite = null;
      if (!bootstrap) {
        const code = String(b.invite || "").trim().toUpperCase();
        if (!code) return json({ error: "需要邀请码" }, 400);
        invite = await env.DB.prepare(
          "SELECT code, used_by, expires_at FROM invites WHERE code = ?"
        ).bind(code).first();
        if (!invite) return json({ error: "邀请码无效" }, 400);
        if (invite.used_by) return json({ error: "邀请码已被使用" }, 400);
        if (invite.expires_at && Date.now() > invite.expires_at) return json({ error: "邀请码已过期" }, 400);
      }
      const exists = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(uname).first();
      if (exists) return json({ error: "用户名已存在" }, 409);

      const pass = await makePass(String(b.password), env.PASSWORD_PEPPER);
      const now = Date.now();
      const r = await env.DB.prepare(
        "INSERT INTO users (username, pass, created_at) VALUES (?, ?, ?)"
      ).bind(uname, pass, now).run();
      const uid = r.meta?.last_row_id;
      if (invite) {
        await env.DB.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?")
          .bind(uid, now, invite.code).run();
      }
      const s = await makeSession(uid, env);
      return json({ ok: true, bootstrap, user: { id: uid, username: uname } }, 200, {
        "set-cookie": setCookie(request, s),
      });
    }

    if (path === "/api/login" && method === "POST") {
      const ip = request.headers.get("cf-connecting-ip") || "local";
      if (await rateLimited(env, ip)) return json({ error: "尝试过于频繁，请 10 分钟后再试" }, 429);
      const b = await readBody(request);
      if (!b || !b.username || !b.password) return json({ error: "请填写用户名和密码" }, 400);
      const uname = String(b.username).toLowerCase();
      const u = await env.DB.prepare(
        "SELECT id, username, pass FROM users WHERE username = ?"
      ).bind(uname).first();
      if (!u || !(await verifyPass(String(b.password), u.pass, env.PASSWORD_PEPPER))) {
        await noteFail(env, ip);
        return json({ error: "用户名或密码不对" }, 401);
      }
      await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(Date.now(), u.id).run();
      const s = await makeSession(u.id, env);
      return json({ ok: true, user: { id: u.id, username: u.username } }, 200, {
        "set-cookie": setCookie(request, s),
      });
    }

    if (path === "/api/logout" && method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": setCookie(request, "", 0) });
    }

    if (path === "/api/me" && method === "GET") {
      const uid = await currentUser(ctx);
      if (!uid) return json({ error: "未登录" }, 401);
      const u = await env.DB.prepare("SELECT id, username, created_at FROM users WHERE id = ?").bind(uid).first();
      if (!u) return json({ error: "未登录" }, 401);
      return json({ ok: true, user: { id: u.id, username: u.username, created_at: u.created_at } });
    }

    if (path === "/api/state" && method === "GET") {
      const uid = await currentUser(ctx);
      if (!uid) return json({ error: "未登录" }, 401);
      const row = await env.DB.prepare(
        "SELECT rev, updated_at, doc FROM states WHERE user_id = ?"
      ).bind(uid).first();
      if (!row) return json({ ok: true, rev: 0, updatedAt: 0, doc: null });
      let doc = null;
      if (row.doc) {
        try { doc = await gunzipText(row.doc); } catch (e) { doc = null; }
      }
      return json({ ok: true, rev: row.rev, updatedAt: row.updated_at, doc });
    }

    if (path === "/api/state" && method === "POST") {
      const uid = await currentUser(ctx);
      if (!uid) return json({ error: "未登录" }, 401);
      const b = await readBody(request);
      if (!b || typeof b.doc !== "string") return json({ error: "缺少 doc" }, 400);
      if (b.doc.length > MAX_DOC) return json({ error: "数据过大" }, 413);
      try { JSON.parse(b.doc); } catch (e) { return json({ error: "doc 不是合法 JSON" }, 400); }

      const baseRev = Number.isInteger(b.baseRev) ? b.baseRev : -1;
      const now = Date.now();
      const blob = await gzipStr(b.doc);

      const cur = await env.DB.prepare(
        "SELECT rev, updated_at, doc FROM states WHERE user_id = ?"
      ).bind(uid).first();

      if (!cur) {
        if (baseRev > 0) return json({ error: "rev 冲突", rev: 0 }, 409);
        try {
          await env.DB.prepare(
            "INSERT INTO states (user_id, rev, updated_at, doc) VALUES (?, 1, ?, ?)"
          ).bind(uid, now, blob).run();
        } catch (e) {
          return json({ error: "并发写入，请重试" }, 409);
        }
        await env.DB.prepare(
          "INSERT INTO state_history (user_id, rev, doc, created_at) VALUES (?, 1, ?, ?)"
        ).bind(uid, blob, now).run();
        return json({ ok: true, rev: 1, updatedAt: now });
      }

      if ((cur.rev || 0) !== baseRev) {
        let latest = null;
        try { latest = cur.doc ? await gunzipText(cur.doc) : null; } catch (e) {}
        return json({ error: "rev 冲突", rev: cur.rev, updatedAt: cur.updated_at, doc: latest }, 409);
      }

      const upd = await env.DB.prepare(
        "UPDATE states SET rev = rev + 1, updated_at = ?, doc = ? WHERE user_id = ? AND rev = ?"
      ).bind(now, blob, uid, baseRev).run();

      if ((upd.meta?.changes || 0) === 0) {
        const again = await env.DB.prepare(
          "SELECT rev, updated_at, doc FROM states WHERE user_id = ?"
        ).bind(uid).first();
        let latest = null;
        try { latest = again?.doc ? await gunzipText(again.doc) : null; } catch (e) {}
        return json({ error: "rev 冲突", rev: again?.rev || 0, updatedAt: again?.updated_at || 0, doc: latest }, 409);
      }

      const newRev = baseRev + 1;
      await env.DB.prepare(
        "INSERT INTO state_history (user_id, rev, doc, created_at) VALUES (?, ?, ?, ?)"
      ).bind(uid, newRev, blob, now).run();
      await env.DB.prepare(
        "DELETE FROM state_history WHERE user_id = ? AND id NOT IN (" +
        "SELECT id FROM state_history WHERE user_id = ? ORDER BY id DESC LIMIT 30)"
      ).bind(uid, uid).run();

      return json({ ok: true, rev: newRev, updatedAt: now });
    }

    if (path === "/api/admin/invite" && method === "POST") {
      if (!adminOk(ctx)) return json({ error: "无权限" }, 403);
      const b = (await readBody(request)) || {};
      const n = Math.min(Math.max(parseInt(b.count || 1, 10) || 1, 1), 20);
      const days = Math.min(Math.max(parseInt(b.days || 30, 10) || 30, 1), 365);
      const now = Date.now();
      const codes = [];
      for (let i = 0; i < n; i++) {
        const code = randCode(8);
        try {
          await env.DB.prepare(
            "INSERT INTO invites (code, created_by, expires_at) VALUES (?, NULL, ?)"
          ).bind(code, now + days * 86400000).run();
          codes.push(code);
        } catch (e) {}
      }
      return json({ ok: true, codes, days });
    }

    if (path === "/api/admin/invites" && method === "GET") {
      if (!adminOk(ctx)) return json({ error: "无权限" }, 403);
      const rows = await env.DB.prepare(
        "SELECT code, used_by, used_at, expires_at FROM invites ORDER BY expires_at DESC LIMIT 50"
      ).all();
      return json({ ok: true, invites: rows.results || [] });
    }

    if (path === "/api/admin/reset" && method === "POST") {
      if (!adminOk(ctx)) return json({ error: "无权限" }, 403);
      const b = await readBody(request);
      if (!b || !b.username || !validPass(b.password)) return json({ error: "参数不对" }, 400);
      const uname = String(b.username).toLowerCase();
      const pass = await makePass(String(b.password), env.PASSWORD_PEPPER);
      const r = await env.DB.prepare("UPDATE users SET pass = ? WHERE username = ?").bind(pass, uname).run();
      if (!(r.meta?.changes || 0)) return json({ error: "用户不存在" }, 404);
      return json({ ok: true });
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
}
