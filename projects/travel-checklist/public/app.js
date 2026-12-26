(() => {
  'use strict';

  const PALETTE = ['#4F8270', '#CF7A56', '#6788AB', '#9D7B98', '#B58B44', '#548F8F'];
  const OWNER_KEYS = ['a', 'b'];
  const DEFAULT_OWNERS = { a: '小狗', b: '小曾' };
  const OWNER_NAME_MAX = 12;

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6M19 6l-.8 13a2 2 0 0 1-2 1.9H7.8a2 2 0 0 1-2-1.9L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h14M14 4l4 4-4 4"/><path d="M20 16H6M10 12l-4 4 4 4"/></svg>',
    sun: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 20.5h22M8 20.5a8 8 0 0 1 16 0"/><path d="M16 6.5v3.2M8.2 10l2.2 2.2M23.8 10l-2.2 2.2M11.5 25h9" stroke="#F6C3AC"/></svg>',
  };

  const els = {
    syncChip: document.getElementById('sync-chip'),
    syncText: document.getElementById('sync-text'),
    shareBtn: document.getElementById('share-btn'),
    summaryUpdated: document.getElementById('summary-updated'),
    progressRing: document.getElementById('progress-ring'),
    progressPercent: document.getElementById('progress-percent'),
    doneCount: document.getElementById('done-count'),
    totalCount: document.getElementById('total-count'),
    summaryNote: document.getElementById('summary-note'),
    quickForm: document.getElementById('quick-form'),
    quickInput: document.getElementById('quick-input'),
    quickCategory: document.getElementById('quick-category'),
    quickSubmit: document.getElementById('quick-submit'),
    filters: Array.from(document.querySelectorAll('.filter')),
    countAll: document.getElementById('count-all'),
    countPending: document.getElementById('count-pending'),
    countDone: document.getElementById('count-done'),
    resetBtn: document.getElementById('reset-btn'),
    addCategoryBtn: document.getElementById('add-category-btn'),
    viewRoot: document.getElementById('view-root'),
    listRoot: document.getElementById('list-root'),
    boardRoot: document.getElementById('board-root'),
    viewTabs: Array.from(document.querySelectorAll('.view-tab')),
    filtersBox: document.querySelector('.filters'),
    toast: document.getElementById('toast'),
    toastText: document.getElementById('toast-text'),
    toastAction: document.getElementById('toast-action'),
    categoryDialog: document.getElementById('category-dialog'),
    categoryForm: document.getElementById('category-form'),
    categoryName: document.getElementById('category-name'),
    categoryError: document.getElementById('category-error'),
    categoryClose: document.getElementById('category-close'),
    categoryCancel: document.getElementById('category-cancel'),
    categorySave: document.getElementById('category-save'),
    swatches: document.getElementById('swatches'),
    confirmDialog: document.getElementById('confirm-dialog'),
    confirmKicker: document.getElementById('confirm-kicker'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmBody: document.getElementById('confirm-body'),
    confirmX: document.getElementById('confirm-x'),
    confirmCancel: document.getElementById('confirm-cancel'),
    confirmOk: document.getElementById('confirm-ok'),
  };

  const state = {
    data: null,
    view: 'list',
    filter: 'all',
    editing: null,
    pendingRemote: null,
    pendingKeys: new Set(),
    activeMutations: 0,
    online: true,
    selectedColor: PALETTE[0],
    confirmAction: null,
    toastTimer: null,
    toastHideTimer: null,
    toastCallback: null,
    hasRendered: false,
    justChecked: null,
    quickOptionsSig: null,
  };

  // ---------- Small helpers ----------

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function normalizeName(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function charLength(value) {
    return Array.from(value).length;
  }

  function shortName(value, max = 16) {
    const chars = Array.from(String(value));
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
  }

  function hexToRgba(hex, alpha) {
    const raw = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(raw)) return `rgba(79, 130, 112, ${alpha})`;
    const num = Number.parseInt(raw, 16);
    return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
  }

  function colorFor(category, index) {
    return PALETTE.includes(category.color) ? category.color : PALETTE[index % PALETTE.length];
  }

  function formatRelative(iso) {
    if (!iso) return '刚刚更新';
    const time = new Date(iso).getTime();
    if (!Number.isFinite(time)) return '刚刚更新';
    const diff = Math.max(0, Date.now() - time);
    if (diff < 90000) return '刚刚更新';
    const minutes = Math.floor(diff / 60000);
    if (minutes < 60) return `${minutes} 分钟前更新`;
    const date = new Date(time);
    const now = new Date();
    const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    if (date.toDateString() === now.toDateString()) return `今天 ${hhmm} 更新`;
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日更新`;
  }

  function normalizeOwners(raw) {
    const owners = { ...DEFAULT_OWNERS };
    if (raw && typeof raw === 'object') {
      for (const key of OWNER_KEYS) {
        const name = normalizeName(raw[key]);
        if (name && charLength(name) <= OWNER_NAME_MAX) owners[key] = name;
      }
    }
    if (owners.a.toLocaleLowerCase() === owners.b.toLocaleLowerCase()) return { ...DEFAULT_OWNERS };
    return owners;
  }

  function getOwners() {
    return state.data && state.data.owners ? state.data.owners : { ...DEFAULT_OWNERS };
  }

  function ownerLabel(key) {
    return `${getOwners()[key] || ''}带`;
  }

  function otherOwnerKey(key) {
    return key === 'a' ? 'b' : 'a';
  }

  function snapshot(payload) {
    return {
      version: payload.version,
      updatedAt: payload.updatedAt,
      owners: normalizeOwners(payload.owners),
      categories: Array.isArray(payload.categories) ? payload.categories : [],
    };
  }

  function getStats() {
    const categories = state.data ? state.data.categories : [];
    let total = 0;
    let done = 0;
    for (const category of categories) {
      total += category.items.length;
      for (const item of category.items) if (item.done) done += 1;
    }
    return { total, done, pending: total - done };
  }

  function findCategory(categoryId) {
    if (!state.data) return null;
    return state.data.categories.find((category) => category.id === categoryId) || null;
  }

  function findItem(itemId) {
    if (!state.data) return null;
    for (const category of state.data.categories) {
      const item = category.items.find((entry) => entry.id === itemId);
      if (item) return { category, item };
    }
    return null;
  }

  function editingKeyOf(editing) {
    return editing ? `${editing.type}:${editing.id}` : null;
  }

  // ---------- Sync chip & API ----------

  function updateSyncChip(mode, text) {
    els.syncChip.dataset.state = mode;
    els.syncText.textContent = text;
  }

  function refreshSyncChip() {
    if (!state.online) {
      updateSyncChip('error', state.data ? '连接断开' : '连接失败');
      return;
    }
    if (state.activeMutations > 0) {
      updateSyncChip('syncing', '同步中…');
      return;
    }
    if (state.pendingRemote) {
      updateSyncChip('pending', '有新改动');
      return;
    }
    updateSyncChip('ok', state.data ? '已同步' : '连接中…');
  }

  async function api(path, options = {}) {
    const opts = {
      method: options.method || 'GET',
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      cache: 'no-store',
    };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(path, opts);
    } catch {
      state.online = false;
      const error = new Error('网络开小差了，请检查连接后再试');
      error.network = true;
      throw error;
    }
    state.online = true;
    if (response.status === 304) return { notModified: true };
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const error = new Error((payload && payload.error) || '操作没有成功，请稍后再试');
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function canApplyNow() {
    if (state.editing) return false;
    if (els.categoryDialog.open || els.confirmDialog.open) return false;
    const active = document.activeElement;
    if (active && active.tagName === 'INPUT' && els.viewRoot.contains(active)) return false;
    return true;
  }

  function flushPending() {
    if (!state.pendingRemote || !canApplyNow()) return;
    const pending = state.pendingRemote;
    state.pendingRemote = null;
    if (!state.data || pending.version > state.data.version) {
      state.data = snapshot(pending);
      renderAll();
    }
    refreshSyncChip();
  }

  async function loadList({ initial = false } = {}) {
    if (!initial && state.activeMutations > 0) return;
    const headers = {};
    if (state.data) headers['If-None-Match'] = `"v${state.data.version}"`;
    try {
      const payload = await api('/api/list', { headers });
      if (payload.notModified) {
        refreshSyncChip();
        return;
      }
      if (!payload || typeof payload.version !== 'number') throw new Error('清单数据格式不正确');
      if (!state.data) {
        state.data = snapshot(payload);
        state.hasRendered = false;
        state.pendingRemote = null;
        renderAll();
        refreshSyncChip();
        return;
      }
      if (payload.version > state.data.version) {
        if (state.activeMutations === 0 && canApplyNow()) {
          state.data = snapshot(payload);
          state.pendingRemote = null;
          renderAll();
        } else {
          state.pendingRemote = payload;
        }
      }
      refreshSyncChip();
    } catch {
      state.online = false;
      if (!state.data) renderLoadError();
      refreshSyncChip();
    }
  }

  async function mutate(key, request, options = {}) {
    if (state.pendingKeys.has(key)) return null;
    if (state.editing && editingKeyOf(state.editing) !== options.editingKey) {
      state.editing = null;
    }
    state.pendingKeys.add(key);
    state.activeMutations += 1;
    refreshSyncChip();
    let needsResync = false;
    try {
      const payload = await request();
      const currentKey = editingKeyOf(state.editing);
      const isNewer = payload && typeof payload.version === 'number' && (!state.data || payload.version > state.data.version);
      if (isNewer) {
        state.data = snapshot(payload);
        state.pendingRemote = null;
        if (options.editingKey && currentKey === options.editingKey) state.editing = null;
        if (options.beforeRender) options.beforeRender(payload);
        renderAll();
      }
      if (options.onSuccess) options.onSuccess(payload);
      if (options.successMessage) {
        const message = typeof options.successMessage === 'function' ? options.successMessage(payload) : options.successMessage;
        if (message) showToast(message);
      }
      return payload;
    } catch (error) {
      if (error.network) state.online = false;
      if (options.onError) options.onError(error);
      else showToast(error.message || '操作没有成功，请稍后再试');
      if (!error.network && options.resync !== false) needsResync = true;
      return null;
    } finally {
      state.pendingKeys.delete(key);
      state.activeMutations = Math.max(0, state.activeMutations - 1);
      refreshSyncChip();
      if (needsResync) loadList();
    }
  }

  // ---------- Rendering ----------

  function renderAll() {
    renderSummary();
    renderQuickMeta();
    renderFilters();
    renderView();
  }

  function renderView() {
    const board = state.view === 'board';
    els.listRoot.hidden = board;
    els.boardRoot.hidden = !board;
    if (els.filtersBox) els.filtersBox.hidden = board;
    for (const tab of els.viewTabs) {
      const active = tab.dataset.view === state.view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (board) renderBoard();
    else renderCategories();
  }

  function renderSummary() {
    if (!state.data) return;
    const { total, done, pending } = getStats();
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    els.progressRing.style.setProperty('--p', String(percent));
    els.progressRing.setAttribute('aria-label', `已完成 ${percent}%`);
    els.progressPercent.textContent = `${percent}%`;
    els.doneCount.textContent = String(done);
    els.totalCount.textContent = ` / ${total} 件已备好`;
    els.summaryUpdated.textContent = formatRelative(state.data.updatedAt);
    if (total === 0) {
      els.summaryNote.textContent = '清单还是空的，先加几件要带的东西。';
    } else if (pending === 0) {
      els.summaryNote.textContent = '全部备好啦，可以安心出发了。';
    } else if (done === 0) {
      els.summaryNote.textContent = `一共 ${total} 件，一件件来，不着急。`;
    } else {
      els.summaryNote.textContent = `还差 ${pending} 件，继续加油。`;
    }
    renderFilters();
  }

  function renderQuickMeta() {
    const cats = state.data ? state.data.categories : [];
    const sig = cats.map((category) => `${category.id}\u0001${category.name}`).join('\u0002');
    const current = els.quickCategory.value;
    if (sig !== state.quickOptionsSig) {
      els.quickCategory.innerHTML = cats
        .map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`)
        .join('');
      state.quickOptionsSig = sig;
      if (cats.some((category) => category.id === current)) els.quickCategory.value = current;
      else if (cats.length > 0) els.quickCategory.value = cats[0].id;
    }
    const hasCategories = cats.length > 0;
    els.quickInput.disabled = !hasCategories;
    els.quickCategory.disabled = !hasCategories;
    els.quickSubmit.disabled = !hasCategories;
    els.quickInput.placeholder = hasCategories ? '想带什么？例如：折叠伞' : '先新增一个分类，再添加物品';
  }

  function renderFilters() {
    const { total, done, pending } = getStats();
    els.countAll.textContent = String(total);
    els.countPending.textContent = String(pending);
    els.countDone.textContent = String(done);
    els.filterButtons = els.filterButtons || Array.from(document.querySelectorAll('.filter'));
    for (const button of els.filterButtons) {
      const active = button.dataset.filter === state.filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    els.resetBtn.disabled = done === 0;
  }

  function visibleItemsFor(category) {
    if (state.filter === 'done') return category.items.filter((item) => item.done);
    if (state.filter === 'pending') return category.items.filter((item) => !item.done);
    return category.items;
  }

  function emptyStateHtml({ title, body, buttonLabel, action, icon = ICON.plus, compact = false }) {
    return `
      <div class="empty-state${compact ? ' empty-compact' : ''}">
        <div class="empty-art" aria-hidden="true">${ICON.sun}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(body)}</p>
        <button type="button" class="btn btn-primary" data-action="${action}">${icon}<span>${escapeHtml(buttonLabel)}</span></button>
      </div>`;
  }

  function renderLoadError() {
    state.hasRendered = true;
    state.view = 'list';
    els.listRoot.classList.remove('is-entering');
    els.boardRoot.innerHTML = '';
    els.listRoot.hidden = false;
    els.boardRoot.hidden = true;
    if (els.filtersBox) els.filtersBox.hidden = false;
    for (const tab of els.viewTabs) {
      const active = tab.dataset.view === 'list';
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    els.listRoot.innerHTML = emptyStateHtml({
      title: '清单暂时没打开',
      body: '可能是网络开了个小差。稍后会自动重试，也可以点下面重新加载。',
      buttonLabel: '重新加载',
      action: 'reload',
      icon: ICON.undo,
    });
  }

  function renderCategories() {
    const cats = state.data ? state.data.categories : [];
    const { total, done } = getStats();

    if (cats.length === 0) {
      els.listRoot.classList.remove('is-entering');
      els.listRoot.innerHTML = emptyStateHtml({
        title: '清单还是空的',
        body: '先建一个分类，比如「证件」「衣物」「洗漱」，再把要带的东西放进去。',
        buttonLabel: '新增分类',
        action: 'open-add-category',
      });
      state.hasRendered = true;
      return;
    }

    const visibleTotal = cats.reduce((sum, category) => sum + visibleItemsFor(category).length, 0);
    if (visibleTotal === 0 && (state.filter === 'done' || (state.filter === 'pending' && total > 0))) {
      const doneView = state.filter === 'done';
      els.listRoot.classList.remove('is-entering');
      els.listRoot.innerHTML = emptyStateHtml({
        title: doneView ? '还没有已备好的物品' : '全都备好啦',
        body: doneView ? '每装好一件，就来勾一下。勾选后的物品会出现在这里。' : `全部 ${total} 件都勾选完成了，可以安心出发了。`,
        buttonLabel: '查看全部',
        action: 'show-all',
        icon: ICON.list,
        compact: true,
      });
      state.hasRendered = true;
      return;
    }

    const entering = !state.hasRendered;
    const cards = cats.map((category, index) => categoryCardHtml(category, index)).join('');
    els.listRoot.innerHTML = cards;
    state.hasRendered = true;
    if (entering) {
      els.listRoot.classList.add('is-entering');
      window.setTimeout(() => els.listRoot.classList.remove('is-entering'), 950);
    } else {
      els.listRoot.classList.remove('is-entering');
    }

    const focusCategoryId = state.focusAddCatId;
    state.focusAddCatId = null;
    if (focusCategoryId) {
      const input = els.listRoot.querySelector(`[data-add-form="${focusCategoryId}"] input[name="name"]`);
      if (input) input.focus();
    }
  }

  function categoryCardHtml(category, index) {
    const color = colorFor(category, index);
    const total = category.items.length;
    const done = category.items.filter((item) => item.done).length;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    const visible = visibleItemsFor(category);
    const isEditingCategory = state.editing && state.editing.type === 'category' && state.editing.id === category.id;
    const catSoft = hexToRgba(color, 0.15);
    const catStyle = `--cat:${color};--cat-soft:${catSoft};--i:${index}`;

    const header = isEditingCategory
      ? `<div class="cat-title-wrap">
           <span class="cat-dot" aria-hidden="true"></span>
           <form class="edit-form cat-edit-form" data-edit-form="category" data-id="${escapeHtml(category.id)}" autocomplete="off">
             <input class="edit-input" name="name" type="text" maxlength="20" value="${escapeHtml(category.name)}" aria-label="修改分类名称" autocomplete="off">
             <button type="submit" class="mini-btn mini-save" aria-label="保存分类名称" title="保存">${ICON.check}</button>
             <button type="button" class="mini-btn" data-action="cancel-edit" aria-label="取消修改" title="取消">${ICON.x}</button>
           </form>
         </div>`
      : `<div class="cat-title-wrap">
           <span class="cat-dot" aria-hidden="true"></span>
           <h2 class="cat-title">${escapeHtml(category.name)}</h2>
           <span class="cat-count" aria-label="${done} / ${total} 件已备好">${done}/${total}</span>
         </div>
         <div class="cat-actions">
           <button type="button" class="icon-btn" data-action="edit-category" data-category-id="${escapeHtml(category.id)}" aria-label="修改分类「${escapeHtml(category.name)}」的名称" title="修改分类名称">${ICON.pencil}</button>
           <button type="button" class="icon-btn danger" data-action="delete-category" data-category-id="${escapeHtml(category.id)}" aria-label="删除分类「${escapeHtml(category.name)}」" title="删除分类">${ICON.trash}</button>
         </div>`;

    let itemsHtml = '';
    if (visible.length === 0) {
      let emptyText = '还没有物品，在下面添加第一件吧。';
      if (state.filter === 'done') emptyText = '这个分类里还没有已备好的物品。';
      else if (state.filter === 'pending' && total > 0) emptyText = '这个分类里的物品都备好了。';
      itemsHtml = `<li class="cat-filter-empty">${emptyText}</li>`;
    } else {
      itemsHtml = visible.map((item) => itemRowHtml(category, item)).join('');
    }

    return `
      <article class="cat-card" style="${catStyle}" data-category-id="${escapeHtml(category.id)}">
        <header class="cat-head">${header}</header>
        <div class="cat-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${escapeHtml(category.name)} 准备进度"><span style="width:${percent}%"></span></div>
        <ul class="items">${itemsHtml}</ul>
        <form class="inline-add-form" data-add-form="${escapeHtml(category.id)}" autocomplete="off">
          <input name="name" type="text" maxlength="40" placeholder="添加物品，回车保存" aria-label="向「${escapeHtml(category.name)}」添加物品" autocomplete="off">
          <button type="submit" class="mini-add-btn" aria-label="添加到「${escapeHtml(category.name)}」">添加</button>
        </form>
      </article>`;
  }

  function itemRowHtml(category, item) {
    const isEditing = state.editing && state.editing.type === 'item' && state.editing.id === item.id;
    if (isEditing) {
      return `
        <li class="item is-editing" data-item-id="${escapeHtml(item.id)}">
          <form class="edit-form item-edit-form" data-edit-form="item" data-id="${escapeHtml(item.id)}" data-category-id="${escapeHtml(category.id)}" autocomplete="off">
            <input class="edit-input" name="name" type="text" maxlength="40" value="${escapeHtml(item.name)}" aria-label="修改物品名称" autocomplete="off">
            <button type="submit" class="mini-btn mini-save" aria-label="保存物品名称" title="保存">${ICON.check}</button>
            <button type="button" class="mini-btn" data-action="cancel-edit" aria-label="取消修改" title="取消">${ICON.x}</button>
          </form>
        </li>`;
    }
    const checkedLabel = item.done ? '标记为待准备' : '标记为已备好';
    return `
      <li class="item${item.done ? ' is-done' : ''}${state.justChecked === item.id ? ' is-pop' : ''}" data-item-id="${escapeHtml(item.id)}">
        <button type="button" class="item-check" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${checkedLabel}：${escapeHtml(item.name)}" data-action="toggle-item" data-item-id="${escapeHtml(item.id)}">
          <span class="checkbox">${ICON.check}</span>
        </button>
        <button type="button" class="item-name" data-action="edit-item" data-category-id="${escapeHtml(category.id)}" data-item-id="${escapeHtml(item.id)}" title="点击修改名称">${escapeHtml(item.name)}</button>
        ${ownerPillHtml(item)}
        <div class="item-actions">
          <button type="button" class="icon-btn" data-action="edit-item" data-category-id="${escapeHtml(category.id)}" data-item-id="${escapeHtml(item.id)}" aria-label="修改物品「${escapeHtml(item.name)}」" title="修改名称">${ICON.pencil}</button>
          <button type="button" class="icon-btn danger" data-action="delete-item" data-item-id="${escapeHtml(item.id)}" aria-label="删除物品「${escapeHtml(item.name)}」" title="删除物品">${ICON.trash}</button>
        </div>
      </li>`;
  }

  function ownerKeyOf(item) {
    return item && (item.owner === 'a' || item.owner === 'b' || item.owner === 'both') ? item.owner : null;
  }

  function ownerPillHtml(item) {
    const owners = getOwners();
    const key = ownerKeyOf(item);
    const cls = key ? `is-${key}` : 'is-none';
    const text = key === 'both' ? '都带' : key ? ownerLabel(key) : '谁带？';
    const hint = key === 'both'
      ? '两个人都带，点击切换'
      : key ? `负责人是${owners[key]}，点击切换` : '还没分工，点击选择谁带';
    return `<button type="button" class="owner-pill ${cls}" data-action="cycle-owner" data-item-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(`${hint}：${item.name}`)}" title="点一下切换：待定 → ${escapeHtml(owners.a)} → ${escapeHtml(owners.b)} → 都带">${escapeHtml(text)}</button>`;
  }

  // ---------- Assignment board ----------

  function renderBoard() {
    const cats = state.data ? state.data.categories : [];
    const owners = getOwners();
    if (cats.length === 0) {
      els.boardRoot.innerHTML = `<div class="category-grid">${emptyStateHtml({
        title: '清单还是空的',
        body: '先建一个分类，再把要带的东西放进去，然后就可以在这里分好谁带什么。',
        buttonLabel: '新增分类',
        action: 'open-add-category',
      })}</div>`;
      return;
    }

    const unassigned = [];
    for (const category of cats) {
      for (const item of category.items) {
        if (!ownerKeyOf(item)) unassigned.push({ category, item });
      }
    }

    const unassignedHtml = unassigned.length === 0
      ? ''
      : `<section class="unassigned" aria-labelledby="unassigned-title">
           <div class="unassigned-head">
             <h3 id="unassigned-title">还没分工</h3>
             <span class="unassigned-count">${unassigned.length} 件</span>
             <p>点一下交给谁带，分好后会出现在下面对应的栏里</p>
           </div>
           <ul class="unassigned-list">${unassigned.map(({ category, item }) => unassignedChipHtml(category, item, owners)).join('')}</ul>
         </section>`;

    els.boardRoot.innerHTML = `
      <div class="board-shell">
        ${unassignedHtml}
        <div class="owner-columns">
          ${ownerPanelHtml('a', cats, owners)}
          ${ownerPanelHtml('b', cats, owners)}
        </div>
        <p class="board-tip">左右两栏分别是${escapeHtml(owners.a)}和${escapeHtml(owners.b)}要带的东西，每栏里横向是不同分类；标着「都带」的物品两个人各带一份，两栏里都会出现。点物品右边的双箭头可以改成只让另一个人带，点圆框可以勾选准备状态（两个人共用同一个勾）。</p>
      </div>`;
  }

  function unassignedChipHtml(category, item, owners) {
    const index = state.data.categories.findIndex((entry) => entry.id === category.id);
    const color = colorFor(category, Math.max(0, index));
    const itemLabel = shortName(item.name, 16);
    return `
      <li class="unassigned-chip" style="--cat:${color};--cat-soft:${hexToRgba(color, 0.15)}" data-item-id="${escapeHtml(item.id)}">
        <span class="chip-cat">${escapeHtml(category.name)}</span>
        <span class="chip-name">${escapeHtml(item.name)}</span>
        <span class="chip-actions">
          <button type="button" class="assign-btn assign-a" data-action="assign-item" data-item-id="${escapeHtml(item.id)}" data-owner="a" aria-label="把「${escapeHtml(itemLabel)}」交给${escapeHtml(owners.a)}带">${escapeHtml(owners.a)}带</button>
          <button type="button" class="assign-btn assign-b" data-action="assign-item" data-item-id="${escapeHtml(item.id)}" data-owner="b" aria-label="把「${escapeHtml(itemLabel)}」交给${escapeHtml(owners.b)}带">${escapeHtml(owners.b)}带</button>
          <button type="button" class="assign-btn assign-both" data-action="assign-item" data-item-id="${escapeHtml(item.id)}" data-owner="both" aria-label="把「${escapeHtml(itemLabel)}」设成两个人都带">都带</button>
        </span>
      </li>`;
  }

  function ownerPanelHtml(key, cats, owners) {
    const name = owners[key];
    const otherKey = otherOwnerKey(key);
    const otherName = owners[otherKey];
    const isEditing = state.editing && state.editing.type === 'owner' && state.editing.id === key;
    const groups = [];
    let total = 0;
    let done = 0;
    cats.forEach((category, index) => {
      const items = category.items.filter((item) => item.owner === key || item.owner === 'both');
      if (items.length === 0) return;
      total += items.length;
      done += items.filter((item) => item.done).length;
      const color = colorFor(category, index);
      groups.push(`
        <div class="owner-cat" style="--cat:${color};--cat-soft:${hexToRgba(color, 0.15)}">
          <div class="owner-cat-head">
            <span class="cat-dot" aria-hidden="true"></span>
            <span class="owner-cat-name" title="${escapeHtml(category.name)}">${escapeHtml(category.name)}</span>
            <span class="owner-cat-count">${items.filter((item) => item.done).length}/${items.length}</span>
          </div>
          <ul class="owner-items">
            ${items.map((item) => ownerItemRowHtml(item, otherKey, otherName)).join('')}
          </ul>
        </div>`);
    });
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;

    const titleHtml = isEditing
      ? `<form class="edit-form owner-edit-form" data-edit-form="owner" data-id="${key}" autocomplete="off">
           <input class="edit-input" name="name" type="text" maxlength="${OWNER_NAME_MAX}" value="${escapeHtml(name)}" aria-label="修改${escapeHtml(name)}的称呼" autocomplete="off">
           <button type="submit" class="mini-btn mini-save" aria-label="保存称呼" title="保存">${ICON.check}</button>
           <button type="button" class="mini-btn" data-action="cancel-edit" aria-label="取消修改" title="取消">${ICON.x}</button>
         </form>`
      : `<div class="owner-title-wrap">
           <h2 class="owner-title">${escapeHtml(name)}带</h2>
           <button type="button" class="icon-btn owner-edit-btn" data-action="edit-owner" data-owner="${key}" aria-label="修改「${escapeHtml(name)}」这个称呼" title="修改称呼">${ICON.pencil}</button>
         </div>
         <span class="owner-stats">已备好 ${done}/${total}</span>`;

    const bodyHtml = groups.length > 0
      ? `<div class="owner-cats" role="list" aria-label="${escapeHtml(name)}带的物品，按分类横向排列">${groups.join('')}</div>`
      : `<p class="owner-empty">还没有东西分给${escapeHtml(name)}带。<br>在上面点「${escapeHtml(name)}带」，或者回到「清单」点物品右边的「谁带？」。</p>`;

    return `
      <section class="owner-panel owner-${key}" data-owner="${key}" aria-label="${escapeHtml(name)}带的物品">
        <header class="owner-head">
          <span class="owner-badge" aria-hidden="true">${ICON.user}</span>
          ${titleHtml}
        </header>
        <div class="owner-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${escapeHtml(name)}带的准备进度"><span style="width:${percent}%"></span></div>
        ${bodyHtml}
      </section>`;
  }

  function ownerItemRowHtml(item, otherKey, otherName) {
    const checkedLabel = item.done ? '标记为待准备' : '标记为已备好';
    const both = item.owner === 'both';
    const swapLabel = both ? `改成只让${otherName}带` : `改交给${otherName}带`;
    return `
      <li class="owner-item${item.done ? ' is-done' : ''}${both ? ' is-both' : ''}${state.justChecked === item.id ? ' is-pop' : ''}" data-item-id="${escapeHtml(item.id)}">
        <button type="button" class="item-check" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${checkedLabel}：${escapeHtml(item.name)}" data-action="toggle-item" data-item-id="${escapeHtml(item.id)}">
          <span class="checkbox">${ICON.check}</span>
        </button>
        <span class="owner-item-name">${escapeHtml(item.name)}</span>
        ${both ? '<span class="owner-both-tag" title="两个人都带">都带</span>' : ''}
        <button type="button" class="swap-btn" data-action="swap-owner" data-item-id="${escapeHtml(item.id)}" data-next-owner="${otherKey}" aria-label="把「${escapeHtml(shortName(item.name, 16))}」${escapeHtml(swapLabel)}" title="${escapeHtml(swapLabel)}">${ICON.swap}</button>
      </li>`;
  }

  // ---------- Toast ----------

  function showToast(message, options = {}) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    if (state.toastHideTimer) clearTimeout(state.toastHideTimer);
    state.toastTimer = null;
    state.toastHideTimer = null;
    state.toastCallback = options.onAction || null;
    els.toastText.textContent = message;
    if (options.actionText && options.onAction) {
      els.toastAction.hidden = false;
      els.toastAction.textContent = options.actionText;
    } else {
      els.toastAction.hidden = true;
      els.toastAction.textContent = '撤销';
    }
    els.toast.hidden = false;
    void els.toast.offsetWidth;
    els.toast.classList.add('is-visible');
    state.toastTimer = window.setTimeout(() => hideToast(), options.duration || 5200);
  }

  function hideToast() {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    if (state.toastHideTimer) clearTimeout(state.toastHideTimer);
    state.toastTimer = null;
    state.toastCallback = null;
    els.toast.classList.remove('is-visible');
    state.toastHideTimer = window.setTimeout(() => {
      els.toast.hidden = true;
      state.toastHideTimer = null;
    }, 260);
  }

  // ---------- Item actions ----------

  async function toggleItem(itemId) {
    const found = findItem(itemId);
    if (!found) return;
    const nextDone = !found.item.done;
    await mutate(`toggle:${itemId}`, () => api(`/api/items/${itemId}`, { method: 'PATCH', body: { done: nextDone } }), {
      beforeRender: () => {
        state.justChecked = nextDone ? itemId : null;
        if (nextDone) {
          window.setTimeout(() => {
            if (state.justChecked === itemId) state.justChecked = null;
          }, 700);
        }
      },
    });
  }

  function ownerMessage(next, short, owners) {
    if (next === 'both') return `「${short}」改成两个人都带`;
    if (next) return `「${short}」交给${owners[next]}带`;
    return `「${short}」改回待定`;
  }

  async function cycleOwner(itemId) {
    const found = findItem(itemId);
    if (!found) return;
    const order = [null, 'a', 'b', 'both'];
    const current = ownerKeyOf(found.item);
    const next = order[(order.indexOf(current) + 1) % order.length];
    const owners = getOwners();
    const short = shortName(found.item.name, 14);
    await mutate(`owner:${itemId}`, () => api(`/api/items/${itemId}`, { method: 'PATCH', body: { owner: next } }), {
      resync: false,
      successMessage: ownerMessage(next, short, owners),
    });
  }

  async function setOwner(itemId, owner) {
    const found = findItem(itemId);
    if (!found) return;
    const next = owner === 'a' || owner === 'b' || owner === 'both' ? owner : null;
    if ((found.item.owner || null) === next) return;
    const owners = getOwners();
    const short = shortName(found.item.name, 14);
    await mutate(`owner:${itemId}`, () => api(`/api/items/${itemId}`, { method: 'PATCH', body: { owner: next } }), {
      resync: false,
      successMessage: ownerMessage(next, short, owners),
    });
  }

  async function addItemInline(categoryId, input) {
    if (!input) return;
    const name = normalizeName(input.value);
    if (!name) {
      input.focus();
      return;
    }
    if (charLength(name) > 40) {
      showToast('物品名称不能超过 40 个字');
      input.focus();
      return;
    }
    const key = `add:${categoryId}`;
    if (state.pendingKeys.has(key)) return;
    const payload = await mutate(key, () => api(`/api/categories/${categoryId}/items`, { method: 'POST', body: { name } }), {
      resync: false,
      beforeRender: () => {
        if (state.filter === 'done') state.filter = 'all';
      },
    });
    window.requestAnimationFrame(() => {
      const currentInput = els.listRoot.querySelector(`[data-add-form="${categoryId}"] input[name="name"]`);
      if (!currentInput) return;
      if (payload) {
        currentInput.value = '';
      } else if (!currentInput.value) {
        currentInput.value = name;
      }
      currentInput.focus();
    });
  }

  async function deleteItem(itemId) {
    const found = findItem(itemId);
    if (!found) return;
    const { name, done, owner } = found.item;
    const categoryId = found.category.id;
    const payload = await mutate(`delete:item:${itemId}`, () => api(`/api/items/${itemId}`, { method: 'DELETE' }), { resync: false });
    if (!payload) return;
    showToast(`已删除「${shortName(name)}」`, {
      actionText: '撤销',
      duration: 6500,
      onAction: async () => {
        const restored = await mutate(`restore:${itemId}`, () => api(`/api/categories/${categoryId}/items`, { method: 'POST', body: { name, done, owner } }), { resync: false });
        if (restored) showToast(done ? '已恢复，并保持已备好' : '已恢复');
      },
    });
  }

  async function handleQuickSubmit(event) {
    event.preventDefault();
    const cats = state.data ? state.data.categories : [];
    if (cats.length === 0) {
      openCategoryDialog();
      return;
    }
    const categoryId = els.quickCategory.value;
    const name = normalizeName(els.quickInput.value);
    if (!name) {
      els.quickInput.focus();
      return;
    }
    if (charLength(name) > 40) {
      showToast('物品名称不能超过 40 个字');
      els.quickInput.focus();
      return;
    }
    if (!categoryId) {
      showToast('先选择一个分类');
      return;
    }
    const payload = await mutate('quick-add', () => api(`/api/categories/${categoryId}/items`, { method: 'POST', body: { name } }), {
      resync: false,
      beforeRender: () => {
        if (state.filter === 'done') state.filter = 'all';
      },
    });
    if (payload) {
      els.quickInput.value = '';
      els.quickInput.focus();
    }
  }

  async function batchAddFromQuick(lines) {
    const cats = state.data ? state.data.categories : [];
    if (cats.length === 0) {
      openCategoryDialog();
      return;
    }
    const categoryId = els.quickCategory.value;
    if (!categoryId) return;
    if (lines.length > 60) {
      showToast('一次最多粘贴 60 行，请分批添加');
      return;
    }
    const payload = await mutate('quick-batch', () => api(`/api/categories/${categoryId}/items/batch`, { method: 'POST', body: { names: lines } }), {
      resync: false,
      beforeRender: () => {
        if (state.filter === 'done') state.filter = 'all';
      },
    });
    if (!payload) return;
    els.quickInput.value = '';
    const meta = payload.meta || { added: 0, skipped: 0 };
    let message = '没有可添加的内容';
    if (meta.added > 0 && meta.skipped > 0) message = `已添加 ${meta.added} 件，跳过 ${meta.skipped} 项重复或无效内容`;
    else if (meta.added > 0) message = `已添加 ${meta.added} 件物品`;
    else if (meta.skipped > 0) message = '没有新增：这些物品都已经在清单里了';
    showToast(message);
    els.quickInput.focus();
  }

  function handleQuickPaste(event) {
    const clipboard = event.clipboardData || window.clipboardData;
    const text = clipboard ? clipboard.getData('text') : '';
    const lines = String(text)
      .split(/\r?\n/)
      .map((line) => normalizeName(line))
      .filter(Boolean);
    if (lines.length > 1) {
      event.preventDefault();
      batchAddFromQuick(lines);
    }
  }

  // ---------- Inline editing ----------

  function beginEdit(type, id, categoryId) {
    state.editing = { type, id, categoryId: categoryId || null };
    renderView();
    window.requestAnimationFrame(() => {
      const input = els.viewRoot.querySelector('.edit-input');
      if (input) {
        input.focus();
        input.select();
      }
    });
  }

  function cancelEdit() {
    if (!state.editing) return;
    state.editing = null;
    if (state.pendingRemote && canApplyNow()) {
      flushPending();
      return;
    }
    renderView();
    refreshSyncChip();
  }

  async function saveEdit(form) {
    const type = form.dataset.editForm;
    const id = form.dataset.id;
    const input = form.querySelector('input[name="name"]');
    if (!input) return;
    const name = normalizeName(input.value);
    const maxLength = type === 'category' ? 20 : type === 'owner' ? OWNER_NAME_MAX : 40;
    const emptyText = type === 'category' ? '分类名称不能为空' : type === 'owner' ? '称呼不能为空' : '物品名称不能为空';
    if (!name) {
      showToast(emptyText);
      input.focus();
      return;
    }
    if (charLength(name) > maxLength) {
      showToast(`${type === 'owner' ? '称呼' : '名称'}不能超过 ${maxLength} 个字`);
      input.focus();
      return;
    }
    if (type === 'owner') {
      const owners = getOwners();
      const otherKey = otherOwnerKey(id);
      if (name === owners[id]) {
        cancelEdit();
        return;
      }
      if (name.toLocaleLowerCase() === owners[otherKey].toLocaleLowerCase()) {
        showToast(`两边不能都叫「${name}」，换个称呼吧`);
        input.focus();
        return;
      }
      await mutate(`rename:owner:${id}`, () => api('/api/owners', { method: 'PATCH', body: { [id]: name } }), {
        editingKey: `owner:${id}`,
        resync: false,
        successMessage: `已改名为「${name}」`,
      });
      return;
    }
    if (type === 'category') {
      const category = findCategory(id);
      if (!category) return;
      if (category.name === name) {
        cancelEdit();
        return;
      }
      await mutate(`edit:category:${id}`, () => api(`/api/categories/${id}`, { method: 'PATCH', body: { name } }), {
        editingKey: `category:${id}`,
        resync: false,
        successMessage: `已改名为「${name}」`,
      });
    } else {
      const found = findItem(id);
      if (!found) return;
      if (found.item.name === name) {
        cancelEdit();
        return;
      }
      await mutate(`edit:item:${id}`, () => api(`/api/items/${id}`, { method: 'PATCH', body: { name } }), {
        editingKey: `item:${id}`,
        resync: false,
      });
    }
  }

  // ---------- Confirm dialog ----------

  function openConfirm({ kicker = 'PLEASE CONFIRM', title, body, confirmText = '确认', onConfirm }) {
    state.confirmAction = onConfirm || null;
    els.confirmKicker.textContent = kicker;
    els.confirmTitle.textContent = title;
    els.confirmBody.textContent = body;
    els.confirmOk.textContent = confirmText;
    if (!els.confirmDialog.open) els.confirmDialog.showModal();
    window.requestAnimationFrame(() => els.confirmCancel.focus());
  }

  function closeConfirm() {
    state.confirmAction = null;
    if (els.confirmDialog.open) els.confirmDialog.close();
  }

  function askDeleteCategory(categoryId) {
    const category = findCategory(categoryId);
    if (!category) return;
    const count = category.items.length;
    openConfirm({
      kicker: 'DELETE CATEGORY',
      title: `删除「${shortName(category.name, 12)}」？`,
      body: count > 0
        ? `分类里的 ${count} 件物品会一起被删除，删除后无法恢复。`
        : '这个分类会被删除，删除后无法恢复。',
      confirmText: '删除分类',
      onConfirm: async () => {
        const payload = await mutate(`delete:category:${categoryId}`, () => api(`/api/categories/${categoryId}`, { method: 'DELETE' }), { resync: false });
        if (payload) showToast(`已删除分类「${shortName(category.name, 12)}」`);
      },
    });
  }

  // ---------- Category dialog ----------

  function hideCategoryError() {
    els.categoryError.hidden = true;
    els.categoryError.textContent = '';
    els.categoryName.classList.remove('has-error');
    els.categoryName.removeAttribute('aria-invalid');
  }

  function showCategoryError(message) {
    els.categoryError.textContent = message;
    els.categoryError.hidden = false;
    els.categoryName.classList.add('has-error');
    els.categoryName.setAttribute('aria-invalid', 'true');
    els.categoryName.focus();
  }

  function renderSwatches() {
    els.swatches.innerHTML = PALETTE.map((color, index) => (
      `<button type="button" class="swatch" data-color="${color}" style="--c:${color}" aria-label="颜色 ${index + 1}" aria-pressed="${color === state.selectedColor ? 'true' : 'false'}" title="颜色 ${index + 1}">${ICON.check}</button>`
    )).join('');
  }

  function openCategoryDialog() {
    const cats = state.data ? state.data.categories : [];
    state.selectedColor = PALETTE[cats.length % PALETTE.length];
    els.categoryForm.reset();
    els.categoryName.value = '';
    hideCategoryError();
    renderSwatches();
    setCategorySaving(false);
    if (!els.categoryDialog.open) els.categoryDialog.showModal();
    window.requestAnimationFrame(() => els.categoryName.focus());
  }

  function setCategorySaving(saving) {
    els.categorySave.disabled = saving;
    els.categorySave.textContent = saving ? '保存中…' : '添加分类';
    els.categoryClose.disabled = saving;
    els.categoryCancel.disabled = saving;
  }

  async function handleCategorySubmit(event) {
    event.preventDefault();
    if (state.pendingKeys.has('add-category')) return;
    const name = normalizeName(els.categoryName.value);
    if (!name) {
      showCategoryError('给分类起个名字吧');
      return;
    }
    if (charLength(name) > 20) {
      showCategoryError('分类名称不能超过 20 个字');
      return;
    }
    hideCategoryError();
    setCategorySaving(true);
    const payload = await mutate('add-category', () => api('/api/categories', { method: 'POST', body: { name, color: state.selectedColor } }), {
      resync: false,
      beforeRender: () => {
        if (state.filter !== 'all') state.filter = 'all';
      },
      onError: (error) => showCategoryError(error.message || '分类没有添加成功'),
      successMessage: `已新增分类「${name}」`,
    });
    setCategorySaving(false);
    if (payload) {
      els.categoryDialog.close();
      els.categoryForm.reset();
      const created = (state.data ? state.data.categories : []).find((category) => category.name === name);
      if (created) els.quickCategory.value = created.id;
    }
  }

  // ---------- Copy link ----------

  async function copyLink() {
    const url = `${window.location.origin}${window.location.pathname}`;
    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const helper = document.createElement('textarea');
        helper.value = url;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        helper.style.pointerEvents = 'none';
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand('copy');
        helper.remove();
      } catch {
        copied = false;
      }
    }
    showToast(copied ? '链接已复制，发给 TA 吧' : '复制失败，请手动复制地址栏里的链接');
  }

  // ---------- Event bindings ----------

  function bindEvents() {
    els.shareBtn.addEventListener('click', copyLink);

    els.quickForm.addEventListener('submit', handleQuickSubmit);
    els.quickInput.addEventListener('paste', handleQuickPaste);

    for (const tab of els.viewTabs) {
      tab.addEventListener('click', () => {
        const view = tab.dataset.view === 'board' ? 'board' : 'list';
        if (view === state.view) return;
        state.editing = null;
        state.view = view;
        renderView();
        if (state.pendingRemote && canApplyNow()) flushPending();
        else refreshSyncChip();
      });
    }

    els.filterButtons = Array.from(document.querySelectorAll('.filter'));
    for (const button of els.filterButtons) {
      button.addEventListener('click', () => {
        const filter = button.dataset.filter;
        if (!filter || filter === state.filter) return;
        state.editing = null;
        state.filter = filter;
        renderFilters();
        renderView();
        if (state.pendingRemote && canApplyNow()) flushPending();
        else refreshSyncChip();
      });
    }

    els.resetBtn.addEventListener('click', () => {
      if (!state.data) return;
      const { done } = getStats();
      if (done === 0) return;
      openConfirm({
        kicker: 'RESET CHECKS',
        title: '重置全部勾选？',
        body: `${done} 件已备好的物品会回到「待准备」，清单内容不会变。`,
        confirmText: '重置勾选',
        onConfirm: async () => {
          await mutate('reset-checks', () => api('/api/reset', { method: 'POST' }), {
            resync: false,
            successMessage: '已重置全部勾选',
          });
        },
      });
    });

    els.addCategoryBtn.addEventListener('click', openCategoryDialog);

    els.viewRoot.addEventListener('click', (event) => {
      const target = event.target.closest('[data-action]');
      if (!target || !els.viewRoot.contains(target)) return;
      const action = target.dataset.action;
      if (action === 'toggle-item') {
        toggleItem(target.dataset.itemId);
      } else if (action === 'edit-item') {
        beginEdit('item', target.dataset.itemId, target.dataset.categoryId);
      } else if (action === 'delete-item') {
        deleteItem(target.dataset.itemId);
      } else if (action === 'cycle-owner') {
        cycleOwner(target.dataset.itemId);
      } else if (action === 'assign-item') {
        setOwner(target.dataset.itemId, target.dataset.owner);
      } else if (action === 'swap-owner') {
        const next = target.dataset.nextOwner;
        if (next === 'a' || next === 'b') setOwner(target.dataset.itemId, next);
      } else if (action === 'edit-owner') {
        beginEdit('owner', target.dataset.owner, null);
      } else if (action === 'edit-category') {
        beginEdit('category', target.dataset.categoryId, null);
      } else if (action === 'delete-category') {
        askDeleteCategory(target.dataset.categoryId);
      } else if (action === 'cancel-edit') {
        cancelEdit();
      } else if (action === 'open-add-category') {
        openCategoryDialog();
      } else if (action === 'show-all') {
        state.filter = 'all';
        renderFilters();
        renderView();
        if (state.pendingRemote && canApplyNow()) flushPending();
      } else if (action === 'reload') {
        loadList({ initial: !state.data });
      }
    });

    els.viewRoot.addEventListener('submit', (event) => {
      const form = event.target;
      if (form.matches('[data-add-form]')) {
        event.preventDefault();
        addItemInline(form.dataset.addForm, form.querySelector('input[name="name"]'));
      } else if (form.matches('[data-edit-form]')) {
        event.preventDefault();
        saveEdit(form);
      }
    });

    els.viewRoot.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && event.target.closest('.edit-form')) {
        event.preventDefault();
        cancelEdit();
      }
    });

    els.viewRoot.addEventListener('focusout', () => {
      window.setTimeout(() => {
        const modalOpen = Boolean(document.querySelector('dialog[open]'));
        if (state.editing && !els.viewRoot.contains(document.activeElement) && !modalOpen) {
          state.editing = null;
          if (state.pendingRemote) flushPending();
          else {
            renderView();
            refreshSyncChip();
          }
          return;
        }
        flushPending();
      }, 0);
    });

    els.categoryForm.addEventListener('submit', handleCategorySubmit);
    els.categoryName.addEventListener('input', hideCategoryError);
    els.categoryClose.addEventListener('click', () => els.categoryDialog.close());
    els.categoryCancel.addEventListener('click', () => els.categoryDialog.close());
    els.categoryDialog.addEventListener('click', (event) => {
      if (event.target === els.categoryDialog) els.categoryDialog.close();
    });
    els.categoryDialog.addEventListener('close', () => {
      hideCategoryError();
      flushPending();
    });
    els.swatches.addEventListener('click', (event) => {
      const swatch = event.target.closest('.swatch');
      if (!swatch) return;
      state.selectedColor = swatch.dataset.color;
      for (const button of els.swatches.querySelectorAll('.swatch')) {
        button.setAttribute('aria-pressed', button === swatch ? 'true' : 'false');
      }
    });

    els.confirmOk.addEventListener('click', async () => {
      const action = state.confirmAction;
      closeConfirm();
      if (action) await action();
    });
    els.confirmCancel.addEventListener('click', closeConfirm);
    els.confirmX.addEventListener('click', closeConfirm);
    els.confirmDialog.addEventListener('click', (event) => {
      if (event.target === els.confirmDialog) closeConfirm();
    });
    els.confirmDialog.addEventListener('close', () => {
      state.confirmAction = null;
      flushPending();
    });

    els.toastAction.addEventListener('click', () => {
      const callback = state.toastCallback;
      hideToast();
      if (callback) callback();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) poll();
    });
    window.addEventListener('focus', poll);
    window.addEventListener('online', () => poll());
    window.addEventListener('offline', () => {
      state.online = false;
      refreshSyncChip();
    });
  }

  async function poll() {
    if (document.hidden || state.activeMutations > 0) return;
    await loadList({ initial: !state.data });
  }

  async function init() {
    bindEvents();
    refreshSyncChip();
    await loadList({ initial: true });
    window.setInterval(poll, 3000);
    window.setInterval(() => {
      if (state.data) renderSummary();
    }, 30000);
  }

  init();
})();
