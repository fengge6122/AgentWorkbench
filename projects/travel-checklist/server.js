'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const MAX_BODY = 64 * 1024;
const LIMITS = {
  categories: 30,
  itemsPerCategory: 100,
  categoryName: 20,
  itemName: 40,
  batchLines: 60,
};

const PALETTE = ['#4F8270', '#CF7A56', '#6788AB', '#9D7B98', '#B58B44', '#548F8F'];
const OWNER_KEYS = ['a', 'b'];
const DEFAULT_OWNERS = { a: '小狗', b: '小曾' };
const OWNER_NAME_MAX = 12;

const SEED = [
  {
    name: '证件与财物',
    items: ['身份证', '银行卡与现金', '车票 / 机票信息', '家门钥匙'],
  },
  {
    name: '衣物',
    items: ['换洗衣物', '外套', '睡衣', '内衣与袜子', '舒服的鞋'],
  },
  {
    name: '洗护用品',
    items: ['牙刷牙膏', '洗面奶', '护肤品', '防晒霜', '纸巾与湿巾'],
  },
  {
    name: '电子设备',
    items: ['手机充电器', '充电宝', '数据线', '耳机'],
  },
  {
    name: '药品',
    items: ['创可贴', '肠胃药', '感冒药', '晕车药'],
  },
  {
    name: '其他',
    items: ['雨伞', '水杯', '口罩', '便携洗衣袋'],
  },
];

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' https:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
  ].join('; '),
};

function nowIso() {
  return new Date().toISOString();
}

function newId() {
  return crypto.randomUUID();
}

function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function textLength(value) {
  return Array.from(value).length;
}

function sameName(a, b) {
  return a.toLocaleLowerCase() === b.toLocaleLowerCase();
}

function normalizeOwner(value) {
  return value === 'a' || value === 'b' || value === 'both' ? value : null;
}

function normalizeOwners(raw) {
  const owners = { ...DEFAULT_OWNERS };
  if (raw && typeof raw === 'object') {
    for (const key of OWNER_KEYS) {
      const name = normalizeText(raw[key]);
      if (name && textLength(name) <= OWNER_NAME_MAX) owners[key] = name;
    }
  }
  if (sameName(owners.a, owners.b)) return { ...DEFAULT_OWNERS };
  return owners;
}

function makeItem(name, done, owner) {
  const stamp = nowIso();
  return {
    id: newId(),
    name,
    done: done === true,
    owner: normalizeOwner(owner),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function createSeedDb() {
  const stamp = nowIso();
  return {
    version: 1,
    updatedAt: stamp,
    owners: { ...DEFAULT_OWNERS },
    categories: SEED.map((category, index) => ({
      id: newId(),
      name: category.name,
      color: PALETTE[index % PALETTE.length],
      createdAt: stamp,
      items: category.items.map((name) => makeItem(name, false)),
    })),
  };
}

function normalizeLoadedDb(parsed) {
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.categories)) {
    throw new Error('数据库结构不正确');
  }
  const categories = [];
  const seenCategoryIds = new Set();
  for (const rawCategory of parsed.categories) {
    if (!rawCategory || typeof rawCategory !== 'object') continue;
    const name = normalizeText(rawCategory.name);
    if (!name) continue;
    let id = typeof rawCategory.id === 'string' && rawCategory.id ? rawCategory.id : newId();
    if (seenCategoryIds.has(id)) id = newId();
    seenCategoryIds.add(id);
    const color = PALETTE.includes(rawCategory.color)
      ? rawCategory.color
      : PALETTE[categories.length % PALETTE.length];
    const items = [];
    const seenItemIds = new Set();
    if (Array.isArray(rawCategory.items)) {
      for (const rawItem of rawCategory.items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const itemName = normalizeText(rawItem.name);
        if (!itemName) continue;
        let itemId = typeof rawItem.id === 'string' && rawItem.id ? rawItem.id : newId();
        if (seenItemIds.has(itemId)) itemId = newId();
        seenItemIds.add(itemId);
        items.push({
          id: itemId,
          name: itemName,
          done: rawItem.done === true,
          owner: normalizeOwner(rawItem.owner),
          createdAt: typeof rawItem.createdAt === 'string' ? rawItem.createdAt : nowIso(),
          updatedAt: typeof rawItem.updatedAt === 'string' ? rawItem.updatedAt : nowIso(),
        });
      }
    }
    categories.push({
      id,
      name,
      color,
      createdAt: typeof rawCategory.createdAt === 'string' ? rawCategory.createdAt : nowIso(),
      items,
    });
  }
  return {
    version: Number.isFinite(parsed.version) && parsed.version > 0 ? Math.floor(parsed.version) : 1,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : nowIso(),
    owners: normalizeOwners(parsed.owners),
    categories,
  };
}

function persist(db) {
  const tempFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, DB_FILE);
}

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      return normalizeLoadedDb(parsed);
    } catch (error) {
      const backupFile = `${DB_FILE}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(DB_FILE, backupFile);
      } catch {
        // Ignore backup failures and continue with a fresh seed.
      }
      console.error(`[data] 无法读取已有数据，已另存为 ${path.basename(backupFile)} 并重新初始化：${error.message}`);
    }
  }
  const fresh = createSeedDb();
  persist(fresh);
  return fresh;
}

let db = loadDb();

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function bump(dbRef) {
  dbRef.version += 1;
  dbRef.updatedAt = nowIso();
}

function findCategory(dbRef, categoryId) {
  return dbRef.categories.find((category) => category.id === categoryId) || null;
}

function findItem(dbRef, itemId) {
  for (const category of dbRef.categories) {
    const index = category.items.findIndex((item) => item.id === itemId);
    if (index !== -1) return { category, item: category.items[index], index };
  }
  return null;
}

function listHasItemName(category, name, exceptId) {
  return category.items.some((item) => item.id !== exceptId && sameName(item.name, name));
}

function validateName(raw, maxLength, label) {
  const name = normalizeText(raw);
  if (!name) throw httpError(400, `${label}不能为空`);
  if (textLength(name) > maxLength) throw httpError(400, `${label}不能超过 ${maxLength} 个字`);
  return name;
}

function validateCategoryName(dbRef, raw, exceptId) {
  const name = validateName(raw, LIMITS.categoryName, '分类名称');
  if (dbRef.categories.some((category) => category.id !== exceptId && sameName(category.name, name))) {
    throw httpError(409, `已经有「${name}」这个分类了`);
  }
  return name;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(httpError(413, '请求内容太大了'));
        return;
      }
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('not an object');
        }
        resolve(parsed);
      } catch {
        reject(httpError(400, '请求内容格式不正确'));
      }
    });
    req.on('error', (error) => reject(error));
  });
}

function etagFor(dbRef) {
  return `"v${dbRef.version}"`;
}

async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, { ok: true, version: db.version, updatedAt: db.updatedAt, storage: 'local-json' });
    return;
  }

  if (pathname === '/api/list' && method === 'GET') {
    const etag = etagFor(db);
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ...SECURITY_HEADERS, ETag: etag, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    sendJson(res, 200, db, { ETag: etag });
    return;
  }

  if (pathname === '/api/categories' && method === 'POST') {
    const body = await readJson(req);
    const backup = structuredClone(db);
    try {
      if (db.categories.length >= LIMITS.categories) {
        throw httpError(400, `分类最多 ${LIMITS.categories} 个，先删掉不用的分类吧`);
      }
      const name = validateCategoryName(db, body.name, null);
      const color = PALETTE.includes(body.color)
        ? body.color
        : PALETTE[db.categories.length % PALETTE.length];
      db.categories.push({ id: newId(), name, color, createdAt: nowIso(), items: [] });
      bump(db);
      persist(db);
    } catch (error) {
      db = backup;
      throw error;
    }
    sendJson(res, 201, db, { ETag: etagFor(db) });
    return;
  }

  let match = pathname.match(/^\/api\/categories\/([^/]+)\/items\/batch$/);
  if (match && method === 'POST') {
    const categoryId = match[1];
    const body = await readJson(req);
    const backup = structuredClone(db);
    let added = 0;
    let skipped = 0;
    try {
      const category = findCategory(db, categoryId);
      if (!category) throw httpError(404, '这个分类已经不存在了');
      if (!Array.isArray(body.names)) throw httpError(400, '请提供要添加的物品列表');
      if (body.names.length === 0) throw httpError(400, '没有可以添加的内容');
      if (body.names.length > LIMITS.batchLines) {
        throw httpError(400, `一次最多粘贴 ${LIMITS.batchLines} 行，请分批添加`);
      }
      const accepted = new Set();
      for (const rawName of body.names) {
        if (category.items.length + added >= LIMITS.itemsPerCategory) {
          skipped += 1;
          continue;
        }
        const normalized = normalizeText(rawName);
        const len = textLength(normalized);
        if (!normalized || len > LIMITS.itemName) {
          skipped += 1;
          continue;
        }
        const key = normalized.toLocaleLowerCase();
        if (accepted.has(key) || listHasItemName(category, normalized, null)) {
          skipped += 1;
          continue;
        }
        accepted.add(key);
        category.items.push(makeItem(normalized, false));
        added += 1;
      }
      if (added > 0) {
        bump(db);
        persist(db);
      }
    } catch (error) {
      db = backup;
      throw error;
    }
    sendJson(res, 200, { ...db, meta: { added, skipped } }, { ETag: etagFor(db) });
    return;
  }

  match = pathname.match(/^\/api\/categories\/([^/]+)\/items$/);
  if (match && method === 'POST') {
    const categoryId = match[1];
    const body = await readJson(req);
    const backup = structuredClone(db);
    let item;
    try {
      const category = findCategory(db, categoryId);
      if (!category) throw httpError(404, '这个分类已经不存在了');
      if (category.items.length >= LIMITS.itemsPerCategory) {
        throw httpError(400, `每个分类最多 ${LIMITS.itemsPerCategory} 件物品`);
      }
      const name = validateName(body.name, LIMITS.itemName, '物品名称');
      if (listHasItemName(category, name, null)) {
        throw httpError(409, `「${category.name}」里已经有「${name}」了`);
      }
      if (Object.prototype.hasOwnProperty.call(body, 'owner') && body.owner !== null && !normalizeOwner(body.owner)) {
        throw httpError(400, '负责人格式不正确');
      }
      item = makeItem(name, body.done === true, body.owner);
      category.items.push(item);
      bump(db);
      persist(db);
    } catch (error) {
      db = backup;
      throw error;
    }
    sendJson(res, 201, { ...db, meta: { itemId: item.id } }, { ETag: etagFor(db) });
    return;
  }

  if (pathname === '/api/owners' && method === 'PATCH') {
    const body = await readJson(req);
    const backup = structuredClone(db);
    try {
      const next = { ...db.owners };
      let changed = false;
      for (const key of OWNER_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
        const name = validateName(body[key], OWNER_NAME_MAX, '称呼');
        const otherKey = key === 'a' ? 'b' : 'a';
        if (sameName(next[otherKey], name)) {
          throw httpError(409, `两边不能都叫「${name}」，换个称呼吧`);
        }
        next[key] = name;
        changed = true;
      }
      if (!changed) throw httpError(400, '没有需要修改的称呼');
      db.owners = next;
      bump(db);
      persist(db);
    } catch (error) {
      db = backup;
      throw error;
    }
    sendJson(res, 200, db, { ETag: etagFor(db) });
    return;
  }

  match = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (match) {
    const categoryId = match[1];

    if (method === 'PATCH') {
      const body = await readJson(req);
      const backup = structuredClone(db);
      try {
        const category = findCategory(db, categoryId);
        if (!category) throw httpError(404, '这个分类已经不存在了');
        category.name = validateCategoryName(db, body.name, categoryId);
        bump(db);
        persist(db);
      } catch (error) {
        db = backup;
        throw error;
      }
      sendJson(res, 200, db, { ETag: etagFor(db) });
      return;
    }

    if (method === 'DELETE') {
      const backup = structuredClone(db);
      try {
        const index = db.categories.findIndex((category) => category.id === categoryId);
        if (index === -1) throw httpError(404, '这个分类已经不存在了');
        db.categories.splice(index, 1);
        bump(db);
        persist(db);
      } catch (error) {
        db = backup;
        throw error;
      }
      sendJson(res, 200, db, { ETag: etagFor(db) });
      return;
    }
  }

  match = pathname.match(/^\/api\/items\/([^/]+)$/);
  if (match) {
    const itemId = match[1];

    if (method === 'PATCH') {
      const body = await readJson(req);
      const backup = structuredClone(db);
      try {
        const found = findItem(db, itemId);
        if (!found) throw httpError(404, '这件物品已经不存在了');
        const hasName = Object.prototype.hasOwnProperty.call(body, 'name');
        const hasDone = Object.prototype.hasOwnProperty.call(body, 'done');
        const hasOwner = Object.prototype.hasOwnProperty.call(body, 'owner');
        if (!hasName && !hasDone && !hasOwner) throw httpError(400, '没有需要修改的内容');
        if (hasDone && typeof body.done !== 'boolean') throw httpError(400, '准备状态格式不正确');
        if (hasOwner) {
          if (body.owner !== null && !normalizeOwner(body.owner)) {
            throw httpError(400, '负责人格式不正确');
          }
          found.item.owner = normalizeOwner(body.owner);
        }
        if (hasName) {
          const name = validateName(body.name, LIMITS.itemName, '物品名称');
          if (listHasItemName(found.category, name, itemId)) {
            throw httpError(409, `「${found.category.name}」里已经有「${name}」了`);
          }
          found.item.name = name;
        }
        if (hasDone) found.item.done = body.done;
        found.item.updatedAt = nowIso();
        bump(db);
        persist(db);
      } catch (error) {
        db = backup;
        throw error;
      }
      sendJson(res, 200, db, { ETag: etagFor(db) });
      return;
    }

    if (method === 'DELETE') {
      const backup = structuredClone(db);
      try {
        const found = findItem(db, itemId);
        if (!found) throw httpError(404, '这件物品已经不存在了');
        found.category.items.splice(found.index, 1);
        bump(db);
        persist(db);
      } catch (error) {
        db = backup;
        throw error;
      }
      sendJson(res, 200, db, { ETag: etagFor(db) });
      return;
    }
  }

  if (pathname === '/api/reset' && method === 'POST') {
    const backup = structuredClone(db);
    let changed = false;
    try {
      const stamp = nowIso();
      for (const category of db.categories) {
        for (const item of category.items) {
          if (item.done) {
            item.done = false;
            item.updatedAt = stamp;
            changed = true;
          }
        }
      }
      if (changed) {
        bump(db);
        persist(db);
      }
    } catch (error) {
      db = backup;
      throw error;
    }
    sendJson(res, 200, db, { ETag: etagFor(db) });
    return;
  }

  throw httpError(404, '接口不存在');
}

function serveStatic(req, res, pathname) {
  const entry = STATIC_FILES[pathname];
  if (!entry) {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('页面不存在');
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    res.end('请求方式不支持');
    return;
  }
  const [filename, contentType] = entry;
  fs.readFile(path.join(PUBLIC_DIR, filename), (error, data) => {
    if (error) {
      res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('页面读取失败');
      return;
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'Content-Length': data.length,
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    if (!pathname) pathname = '/';
  } catch {
    sendJson(res, 400, { error: '请求地址不正确' });
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) console.error('[api]', error);
      if (!res.headersSent) {
        sendJson(res, status, { error: status >= 500 ? '服务暂时开小差了，请稍后再试' : error.message });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`同行清单已启动：http://${HOST}:${PORT}`);
  console.log(`数据文件：${DB_FILE}`);
});
