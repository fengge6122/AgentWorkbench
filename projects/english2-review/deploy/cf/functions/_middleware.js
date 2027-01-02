/**
 * 访问门禁：没登录不许看正文。
 * 只校验 Cookie 的 HMAC 签名与有效期，不查 D1 —— 静态资源每次都要过这层，
 * 查库会把免费额度耗在读操作上，也没必要。
 */

const COOKIE = "ky2";
const enc = new TextEncoder();

function b64u(buf) {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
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

async function valid(req, env) {
  const c = getCookie(req, COOKIE);
  if (!c) return false;
  const [uid, exp, sig] = c.split(".");
  if (!uid || !exp || !sig) return false;
  if (!(Date.now() < Number(exp))) return false;
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(env.SESSION_SECRET || "dev-secret"),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const want = b64u(await crypto.subtle.sign("HMAC", key, enc.encode(`${uid}.${exp}`)));
  return safeEqual(want, sig);
}

const PUBLIC = new Set([
  "/login",
  "/login.html",
  "/robots.txt",
  "/favicon.ico",
  "/favicon.svg",
  "/manifest.webmanifest",
  "/icon.svg",
]);

export async function onRequest(ctx) {
  const { request, next, env } = ctx;
  const url = new URL(request.url);

  if (url.pathname.startsWith("/api/")) return next();
  if (PUBLIC.has(url.pathname)) return next();
  if (request.method === "OPTIONS" || request.method === "HEAD") return next();

  if (await valid(request, env)) return next();

  const to = new URL("/login", url.origin);
  to.searchParams.set("next", url.pathname + url.search);
  return Response.redirect(to.toString(), 302);
}
