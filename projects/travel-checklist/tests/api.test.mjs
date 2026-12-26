import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(__dirname, '..', 'server.js');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'travel-checklist-test-'));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;

let child = null;

async function startServer() {
  child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start: ${stderr}`);
}

async function stopServer() {
  if (!child) return;
  const current = child;
  child = null;
  await new Promise((resolve) => {
    current.once('exit', resolve);
    current.kill();
  });
}

async function call(pathname, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  const init = { method: options.method || 'GET', headers };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }
  const res = await fetch(`${BASE}${pathname}`, init);
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { res, data };
}

function allItems(list) {
  return list.categories.flatMap((category) => category.items);
}

before(async () => {
  await startServer();
});

after(async () => {
  await stopServer();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('首次启动生成 6 个示例分类与 26 件物品', async () => {
  const { res, data } = await call('/api/list');
  assert.equal(res.status, 200);
  assert.equal(data.version, 1);
  assert.equal(data.categories.length, 6);
  assert.equal(allItems(data).length, 26);
  assert.ok(data.categories.every((category) => /^#[0-9A-F]{6}$/i.test(category.color)));
  assert.ok(allItems(data).every((item) => item.done === false));
  assert.deepEqual(data.owners, { a: '小狗', b: '小曾' });
  assert.ok(allItems(data).every((item) => item.owner === null));

  const health = await call('/api/health');
  assert.equal(health.res.status, 200);
  assert.equal(health.data.ok, true);

  const page = await fetch(`${BASE}/`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /同行清单/);
  assert.match(html, /workbuddy-analytics/);
  assert.match(page.headers.get('content-security-policy'), /cdn\.jsdelivr\.net/);
});

test('分类支持新增、改名、重名校验与空名校验', async () => {
  let result = await call('/api/categories', { method: 'POST', body: { name: '  测试分类  ', color: '#6788AB' } });
  assert.equal(result.res.status, 201);
  assert.equal(result.data.version, 2);
  const created = result.data.categories.find((category) => category.name === '测试分类');
  assert.ok(created);
  assert.equal(created.color, '#6788AB');
  assert.deepEqual(created.items, []);

  result = await call('/api/categories', { method: 'POST', body: { name: '测试分类' } });
  assert.equal(result.res.status, 409);
  assert.match(result.data.error, /已经有/);

  result = await call('/api/categories', { method: 'POST', body: { name: '   ' } });
  assert.equal(result.res.status, 400);

  result = await call(`/api/categories/${created.id}`, { method: 'PATCH', body: { name: '改名后的分类' } });
  assert.equal(result.res.status, 200);
  assert.equal(result.data.categories.find((category) => category.id === created.id).name, '改名后的分类');

  result = await call(`/api/categories/${created.id}`, { method: 'PATCH', body: { name: '衣物' } });
  assert.equal(result.res.status, 409);
});

test('物品支持新增、勾选、改名、批量粘贴与校验', async () => {
  let list = (await call('/api/list')).data;
  const category = list.categories.find((entry) => entry.name === '改名后的分类');

  let result = await call(`/api/categories/${category.id}/items`, { method: 'POST', body: { name: '  护照  ' } });
  assert.equal(result.res.status, 201);
  const item = result.data.categories.find((entry) => entry.id === category.id).items[0];
  assert.equal(item.name, '护照');
  assert.equal(item.done, false);

  result = await call(`/api/categories/${category.id}/items`, { method: 'POST', body: { name: '护照' } });
  assert.equal(result.res.status, 409);

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { done: true, name: '护照与签证' } });
  assert.equal(result.res.status, 200);
  const updated = result.data.categories.find((entry) => entry.id === category.id).items[0];
  assert.equal(updated.name, '护照与签证');
  assert.equal(updated.done, true);

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: {} });
  assert.equal(result.res.status, 400);

  result = await call(`/api/categories/${category.id}/items/batch`, {
    method: 'POST',
    body: { names: ['转换插头', '转换插头', '  ', '晕车贴', '护照与签证'] },
  });
  assert.equal(result.res.status, 200);
  assert.deepEqual(result.data.meta, { added: 2, skipped: 3 });
  const names = result.data.categories.find((entry) => entry.id === category.id).items.map((entry) => entry.name);
  assert.deepEqual(names, ['护照与签证', '转换插头', '晕车贴']);

  result = await call(`/api/categories/${category.id}/items/batch`, {
    method: 'POST',
    body: { names: ['转换插头'] },
  });
  assert.deepEqual(result.data.meta, { added: 0, skipped: 1 });

  result = await call('/api/categories', { method: 'POST', body: { name: '这是一个超过二十个字的非常非常长的分类名称测试' } });
  assert.equal(result.res.status, 400);
});

test('重置勾选只改变状态，不改动物品内容', async () => {
  const beforeReset = (await call('/api/list')).data;
  const doneBefore = allItems(beforeReset).filter((item) => item.done);
  assert.ok(doneBefore.length >= 1);

  const { res, data } = await call('/api/reset', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.ok(allItems(data).every((item) => item.done === false));
  assert.equal(allItems(data).length, allItems(beforeReset).length);
  assert.equal(data.version, beforeReset.version + 1);
});

test('删除物品与分类生效，重复删除返回 404', async () => {
  let list = (await call('/api/list')).data;
  const category = list.categories.find((entry) => entry.name === '改名后的分类');
  const item = category.items.find((entry) => entry.name === '晕车贴');

  let result = await call(`/api/items/${item.id}`, { method: 'DELETE' });
  assert.equal(result.res.status, 200);
  assert.equal(result.data.categories.find((entry) => entry.id === category.id).items.some((entry) => entry.id === item.id), false);

  result = await call(`/api/items/${item.id}`, { method: 'DELETE' });
  assert.equal(result.res.status, 404);

  result = await call(`/api/categories/${category.id}`, { method: 'DELETE' });
  assert.equal(result.res.status, 200);
  assert.equal(result.data.categories.some((entry) => entry.id === category.id), false);

  result = await call(`/api/categories/${category.id}`, { method: 'DELETE' });
  assert.equal(result.res.status, 404);
});

test('ETag 条件请求返回 304，错误请求得到清晰报错', async () => {
  const list = await call('/api/list');
  const etag = list.res.headers.get('etag');
  assert.ok(etag);
  const notModified = await call('/api/list', { headers: { 'If-None-Match': etag } });
  assert.equal(notModified.res.status, 304);
  assert.equal(notModified.data, null);

  const malformed = await call('/api/categories', { method: 'POST', body: '{bad json' });
  assert.equal(malformed.res.status, 400);

  const unknown = await call('/api/not-a-real-route');
  assert.equal(unknown.res.status, 404);

  const tooLarge = await call('/api/categories', { method: 'POST', body: JSON.stringify({ name: 'x'.repeat(70 * 1024) }) });
  assert.equal(tooLarge.res.status, 413);
});

test('服务重启后共享数据仍然保留', async () => {
  const created = await call('/api/categories', { method: 'POST', body: { name: '持久化验证' } });
  assert.equal(created.res.status, 201);
  const versionBefore = created.data.version;
  const copied = await call(`/api/categories/${created.data.categories.find((entry) => entry.name === '持久化验证').id}/items`, {
    method: 'POST',
    body: { name: '重启后还在' },
  });
  assert.equal(copied.res.status, 201);
  const versionAfter = copied.data.version;

  await stopServer();
  await startServer();

  const { res, data } = await call('/api/list');
  assert.equal(res.status, 200);
  assert.equal(data.version, versionAfter);
  assert.ok(data.version > versionBefore);
  const persisted = data.categories.find((entry) => entry.name === '持久化验证');
  assert.ok(persisted);
  assert.equal(persisted.items[0].name, '重启后还在');
});

test('分工：默认称呼、分配负责人、改称呼、校验与重启持久化', async () => {
  const list0 = (await call('/api/list')).data;
  assert.deepEqual(list0.owners, { a: '小狗', b: '小曾' });
  assert.ok(allItems(list0).every((item) => item.owner === null));

  const item = allItems(list0).find((entry) => entry.name === '手机充电器');
  assert.ok(item);

  let result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { owner: 'a' } });
  assert.equal(result.res.status, 200);
  assert.equal(allItems(result.data).find((entry) => entry.id === item.id).owner, 'a');

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { owner: 'b' } });
  assert.equal(result.res.status, 200);
  assert.equal(allItems(result.data).find((entry) => entry.id === item.id).owner, 'b');

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { owner: 'both' } });
  assert.equal(result.res.status, 200);
  assert.equal(allItems(result.data).find((entry) => entry.id === item.id).owner, 'both');

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { owner: null } });
  assert.equal(result.res.status, 200);
  assert.equal(allItems(result.data).find((entry) => entry.id === item.id).owner, null);

  result = await call(`/api/items/${item.id}`, { method: 'PATCH', body: { owner: 'c' } });
  assert.equal(result.res.status, 400);

  const category = list0.categories[0];
  result = await call(`/api/categories/${category.id}/items`, {
    method: 'POST',
    body: { name: '分工测试物品', done: false, owner: 'b' },
  });
  assert.equal(result.res.status, 201);
  const created = result.data.categories
    .find((entry) => entry.id === category.id).items
    .find((entry) => entry.name === '分工测试物品');
  assert.equal(created.owner, 'b');

  result = await call(`/api/categories/${category.id}/items`, {
    method: 'POST',
    body: { name: '都带测试物品', done: false, owner: 'both' },
  });
  assert.equal(result.res.status, 201);
  const createdBoth = result.data.categories
    .find((entry) => entry.id === category.id).items
    .find((entry) => entry.name === '都带测试物品');
  assert.equal(createdBoth.owner, 'both');

  result = await call(`/api/categories/${category.id}/items`, { method: 'POST', body: { name: '非法负责人物品', owner: 'z' } });
  assert.equal(result.res.status, 400);

  result = await call('/api/owners', { method: 'PATCH', body: { a: '  阿狗  ' } });
  assert.equal(result.res.status, 200);
  assert.deepEqual(result.data.owners, { a: '阿狗', b: '小曾' });

  result = await call('/api/owners', { method: 'PATCH', body: { b: '阿狗' } });
  assert.equal(result.res.status, 409);

  result = await call('/api/owners', { method: 'PATCH', body: { a: '   ' } });
  assert.equal(result.res.status, 400);

  result = await call('/api/owners', { method: 'PATCH', body: { a: '这是一个超过十二个字的名字呀呀呀' } });
  assert.equal(result.res.status, 400);

  result = await call('/api/owners', { method: 'PATCH', body: {} });
  assert.equal(result.res.status, 400);

  await stopServer();
  await startServer();
  result = await call('/api/list');
  assert.equal(result.res.status, 200);
  assert.deepEqual(result.data.owners, { a: '阿狗', b: '小曾' });
  assert.equal(allItems(result.data).find((entry) => entry.name === '分工测试物品').owner, 'b');
  assert.equal(allItems(result.data).find((entry) => entry.name === '都带测试物品').owner, 'both');
  assert.equal(allItems(result.data).find((entry) => entry.id === item.id).owner, null);
});
