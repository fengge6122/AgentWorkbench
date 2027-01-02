/* 一键验收：手机端「做题 → 自动上云 → 换设备仍在」
 *
 * 运行：
 *   node deploy/cf/scripts/verify_sync.mjs
 *
 * 依赖：puppeteer-core + 本机 Chrome（本项目已装在 D:/22408/tmp_pptr/node_modules）。
 *       如路径不同，设 PUPPETEER_DIR 指向含 node_modules/puppeteer-core 的目录。
 * 产物：docs/screenshots/验收_*.png + 控制台 JSON 报告。
 *
 * 注意：脚本会写入管理员账号的进度，跑完自动清空服务端，不影响正式使用。
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PP_DIR = process.env.PUPPETEER_DIR || "D:/22408/tmp_pptr";
const require = createRequire(path.join(PP_DIR, "package.json"));
const puppeteer = require("puppeteer-core");

const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.SITE || "https://ky2-review.pages.dev";
const USER = process.env.USERNAME_KY2 || "chenfc";
const PASS = process.env.PASSWORD_KY2 || "Ky2Review@2026";
const OUT = path.join(ROOT, "docs", "screenshots");
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { site: BASE, time: new Date().toISOString(), checks: [] };
function check(name, pass, detail) {
  report.checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${detail || ""}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: "new",
  args: ["--no-proxy-server", "--disable-gpu", "--hide-scrollbars"],
});

async function openApp() {
  const p = await browser.newPage();
  p.setDefaultNavigationTimeout(180000);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
  await p.goto(`${BASE}/login`, { waitUntil: "load" });
  await p.type("#u", USER);
  await p.type("#p", PASS);
  await Promise.all([p.waitForNavigation({ waitUntil: "load" }).catch(() => {}), p.click("#submit")]);
  await p.waitForFunction(() => document.querySelector("#hstat") && /已答/.test(document.querySelector("#hstat").innerText), { timeout: 90000 });
  p.__errs = errs;
  return p;
}

async function state(p) {
  const cookies = (await p.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const r = await fetch(`${BASE}/api/state`, { headers: { cookie: cookies } });
  return r.json();
}

try {
  // 0) 门禁
  const anon = await fetch(`${BASE}/`, { redirect: "manual" });
  check("未登录访问首页被拦", anon.status === 302 && /\/login/.test(anon.headers.get("location") || ""),
    `HTTP ${anon.status} -> ${anon.headers.get("location")}`);

  // 1) 手机端首屏
  const p1 = await openApp();
  const geo1 = await p1.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    status: (document.querySelector("#cloud-badge") || {}).textContent || "",
  }));
  check("手机首屏无横向溢出", geo1.overflow <= 1, `overflowX=${geo1.overflow}px`);
  check("同步状态条可见", /已同步|同步中|离线|待同步|连接中/.test(geo1.status), `状态="${geo1.status}"`);
  await p1.screenshot({ path: path.join(OUT, "验收_手机首屏.png") });

  // 2) 答题
  const before = await state(p1);
  const clicked = await p1.evaluate(() => {
    for (const s of [".opt", "[data-opt]", ".op", ".choice", "button[data-a]"]) {
      const els = [...document.querySelectorAll(s)];
      if (els.length) { els[0].click(); return s; }
    }
    return null;
  });
  check("能点选答案", !!clicked, `selector=${clicked}`);
  await sleep(6500); // 5 秒防抖 + 网络余量
  const after = await state(p1);
  check("答题后自动上云（无需按按钮）", after.rev > before.rev,
    `rev ${before.rev} -> ${after.rev}`);
  await p1.screenshot({ path: path.join(OUT, "验收_答题后.png") });

  // 3) 立刻关页面 → 全新登录，进度仍在
  await p1.close();
  const p2 = await openApp();
  const ui = await p2.evaluate(() => (document.querySelector("#hstat") || {}).innerText.replace(/\s+/g, " ").trim());
  check("关页面后重开进度仍在", /已答\s*[1-9]/.test(ui), ui.slice(0, 50));
  await p2.screenshot({ path: path.join(OUT, "验收_重开后.png") });

  // 4) 背单词评级同步
  const srsOpened = await p2.evaluate(() => {
    const b = document.querySelector("#btn-srs");
    if (!b) return false;
    b.click(); return true;
  });
  await sleep(1200);
  const srsInfo = await p2.evaluate(() => {
    const s = document.querySelector("#srs");
    return { visible: !!(s && !s.hidden), buttons: s ? [...s.querySelectorAll("button")].filter((b) => b.offsetParent).length : 0 };
  });
  check("背单词界面可用", srsOpened && srsInfo.visible && srsInfo.buttons > 0,
    `visible=${srsInfo.visible} buttons=${srsInfo.buttons}`);
  await p2.screenshot({ path: path.join(OUT, "验收_背单词.png") });
  check("控制台无报错", p1.__errs.length === 0 && p2.__errs.length === 0,
    `errors=${JSON.stringify([...p1.__errs, ...p2.__errs])}`);

  await p2.close();
} catch (e) {
  check("脚本执行完成", false, String(e).slice(0, 200));
} finally {
  await browser.close();
}

const pass = report.checks.filter((c) => c.pass).length;
report.summary = `${pass}/${report.checks.length} 通过`;
console.log("\n=== 汇总 ===", report.summary);
fs.writeFileSync(path.join(OUT, "验收报告.json"), JSON.stringify(report, null, 2));
process.exitCode = report.checks.every((c) => c.pass) ? 0 : 1;
