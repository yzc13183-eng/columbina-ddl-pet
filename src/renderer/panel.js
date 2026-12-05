const ddlForm = document.getElementById('ddl-form');
const ddlIdInput = document.getElementById('ddl-id');
const ddlTitleInput = document.getElementById('ddl-title');
const ddlDueInput = document.getElementById('ddl-due');
const ddlPriorityInput = document.getElementById('ddl-priority');
const ddlCategoryInput = document.getElementById('ddl-category');
const ddlNoteInput = document.getElementById('ddl-note');
const btnSubmit = document.getElementById('btn-submit');
const btnCancelEdit = document.getElementById('btn-cancel-edit');
const ddlListEl = document.getElementById('ddl-list');
const categoryFilterEl = document.getElementById('category-filter');

let currentFilter = 'all';
let currentCategory = 'all';
let cachedItems = [];

function toLocalDatetimeInputValue(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

function resetFormToCreate() {
  ddlIdInput.value = '';
  ddlTitleInput.value = '';
  const defaultDue = new Date(Date.now() + 2 * 60 * 60 * 1000);
  ddlDueInput.value = toLocalDatetimeInputValue(defaultDue);
  ddlPriorityInput.value = 'medium';
  ddlCategoryInput.value = '默认';
  ddlNoteInput.value = '';
  btnSubmit.textContent = '添加 DDL';
  btnCancelEdit.classList.add('hidden');
}

function formatPriorityLabel(priority) {
  if (priority === 'high') return '高';
  if (priority === 'low') return '低';
  return '中';
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function refreshDeadlines() {
  const allItems = await window.panelAPI.getDeadlines({ filter: 'all', category: 'all' });
  cachedItems = allItems;
  updateStats(allItems);
  updateCategoryOptions(allItems);

  const filtered = await window.panelAPI.getDeadlines({
    filter: currentFilter,
    category: currentCategory
  });
  renderList(filtered);
}

function updateStats(items) {
  let pending = 0;
  let urgent = 0;
  let overdue = 0;
  let completed = 0;
  for (const item of items) {
    if (item.completed) {
      completed += 1;
    } else {
      pending += 1;
      if (item.eval && item.eval.status === 'overdue') {
        overdue += 1;
      } else if (item.eval && item.eval.isUrgent) {
        urgent += 1;
      }
    }
  }
  document.getElementById('stat-pending').textContent = pending;
  document.getElementById('stat-urgent').textContent = urgent;
  document.getElementById('stat-overdue').textContent = overdue;
  document.getElementById('stat-completed').textContent = completed;

  const avatarEl = document.getElementById('brand-avatar');
  if (avatarEl) {
    const hour = new Date().getHours();
    let meme = '唱歌.png';
    if (overdue > 0 || urgent > 0) {
      meme = '思考.png';
    } else if (hour >= 23 || hour < 6) {
      meme = '晚安.png';
    } else if (pending > 0) {
      meme = '期待.png';
    } else if (completed > 0) {
      meme = '好耶.png';
    }
    const nextSrc = `../../assets/memes/${meme}`;
    if (avatarEl.getAttribute('src') !== nextSrc) {
      avatarEl.setAttribute('src', nextSrc);
    }
  }
}

function updateCategoryOptions(items) {
  const categories = new Set(['默认']);
  for (const item of items) {
    if (item.category) categories.add(item.category);
  }
  const prev = currentCategory;
  categoryFilterEl.innerHTML = '<option value="all">全部分类</option>';
  for (const cat of categories) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    categoryFilterEl.appendChild(opt);
  }
  if (prev !== 'all' && categories.has(prev)) {
    categoryFilterEl.value = prev;
  } else {
    currentCategory = 'all';
    categoryFilterEl.value = 'all';
  }
}

function renderList(items) {
  if (!items.length) {
    ddlListEl.innerHTML = '<div class="ddl-empty">当前筛选下还没有 DDL 哦~ 在上方添加一个吧。</div>';
    return;
  }

  ddlListEl.innerHTML = items.map((item) => {
    const ev = item.eval || {};
    const dueStr = new Date(item.dueAt).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
    const countdownCls = ev.status === 'overdue'
      ? 'overdue'
      : ev.isUrgent
        ? 'urgent'
        : '';

    return `
      <div class="ddl-item ${item.pinned ? 'pinned' : ''} ${item.completed ? 'completed' : ''}" data-id="${escapeHtml(item.id)}">
        <div class="ddl-left">
          <input type="checkbox" class="ddl-checkbox" ${item.completed ? 'checked' : ''} data-action="toggle" />
          <div class="ddl-main">
            <div class="ddl-title-row">
              <span class="ddl-title">${escapeHtml(item.title)}</span>
              <span class="badge badge-${escapeHtml(item.priority)}">${formatPriorityLabel(item.priority)}</span>
              <span class="badge badge-cat">${escapeHtml(item.category || '默认')}</span>
              <span class="countdown-badge ${countdownCls}">${escapeHtml(ev.countdownText || '')}</span>
            </div>
            <div class="ddl-meta">
              截止：${escapeHtml(dueStr)}${item.note ? ` · 备注：${escapeHtml(item.note)}` : ''}
            </div>
          </div>
        </div>
        <div class="ddl-actions">
          <button type="button" class="mini-btn ${item.pinned ? 'active' : ''}" data-action="pin">${item.pinned ? '已置顶' : '置顶'}</button>
          <button type="button" class="mini-btn" data-action="edit">编辑</button>
          <button type="button" class="mini-btn delete" data-action="delete">删除</button>
        </div>
      </div>
    `;
  }).join('');
}

document.getElementById('quick-due-row').addEventListener('click', (e) => {
  const btn = e.target.closest('.quick-due-btn');
  if (!btn) return;
  let targetDate;
  if (btn.dataset.preset === 'tonight') {
    targetDate = new Date();
    targetDate.setHours(23, 59, 0, 0);
  } else {
    const minutes = Number(btn.dataset.minutes) || 0;
    targetDate = new Date(Date.now() + minutes * 60 * 1000);
  }
  ddlDueInput.value = toLocalDatetimeInputValue(targetDate);
});

ddlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = ddlTitleInput.value.trim();
  const dueVal = ddlDueInput.value;
  if (!title || !dueVal) return;

  const payload = {
    title,
    dueAt: new Date(dueVal).toISOString(),
    priority: ddlPriorityInput.value,
    category: ddlCategoryInput.value.trim() || '默认',
    note: ddlNoteInput.value.trim()
  };

  const editId = ddlIdInput.value;
  if (editId) {
    await window.panelAPI.updateDeadline(editId, payload);
  } else {
    await window.panelAPI.addDeadline(payload);
  }
  resetFormToCreate();
  await refreshDeadlines();
});

btnCancelEdit.addEventListener('click', resetFormToCreate);

ddlListEl.addEventListener('click', async (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const itemEl = actionEl.closest('.ddl-item');
  const id = itemEl?.dataset.id;
  if (!id) return;

  const action = actionEl.dataset.action;
  const item = cachedItems.find((d) => d.id === id);
  if (!item) return;

  if (action === 'toggle') {
    await window.panelAPI.updateDeadline(id, { completed: !item.completed });
    await refreshDeadlines();
  } else if (action === 'pin') {
    await window.panelAPI.updateDeadline(id, { pinned: !item.pinned });
    await refreshDeadlines();
  } else if (action === 'delete') {
    await window.panelAPI.deleteDeadline(id);
    if (ddlIdInput.value === id) resetFormToCreate();
    await refreshDeadlines();
  } else if (action === 'edit') {
    ddlIdInput.value = item.id;
    ddlTitleInput.value = item.title;
    ddlDueInput.value = toLocalDatetimeInputValue(new Date(item.dueAt));
    ddlPriorityInput.value = item.priority || 'medium';
    ddlCategoryInput.value = item.category || '默认';
    ddlNoteInput.value = item.note || '';
    btnSubmit.textContent = '保存修改';
    btnCancelEdit.classList.remove('hidden');
    ddlTitleInput.focus();
  }
});

document.getElementById('filter-tabs').addEventListener('click', async (e) => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  currentFilter = btn.dataset.filter;
  document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  await refreshDeadlines();
});

categoryFilterEl.addEventListener('change', async () => {
  currentCategory = categoryFilterEl.value;
  await refreshDeadlines();
});

document.getElementById('btn-clear-completed').addEventListener('click', async () => {
  await window.panelAPI.clearCompleted();
  await refreshDeadlines();
});

// Tab 切换
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    document.getElementById(`tab-${tab}`).classList.add('active');
  });
});

document.getElementById('btn-close-panel').addEventListener('click', () => {
  window.panelAPI.closePanel();
});

// 设置双向同步
const PRESET_BUBBLE_INTERVALS = new Set([5, 10, 15, 30, 60]);
const customBubbleRowEl = document.getElementById('custom-bubble-row');
const customBubbleInputEl = document.getElementById('set-bubbleIntervalCustom');
const btnApplyCustomInterval = document.getElementById('btn-apply-custom-interval');

const settingControls = {
  petVisible: document.getElementById('set-petVisible'),
  petAction: document.getElementById('set-petAction'),
  petMotion: document.getElementById('set-petMotion'),
  scale: document.getElementById('set-scale'),
  alwaysOnTop: document.getElementById('set-alwaysOnTop'),
  bubbleIntervalMinutes: document.getElementById('set-bubbleIntervalMinutes'),
  dndMode: document.getElementById('set-dndMode'),
  soundEnabled: document.getElementById('set-soundEnabled'),
  autoStart: document.getElementById('set-autoStart')
};

function clampBubbleMinutes(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 15;
  return Math.min(1440, Math.max(1, n));
}

function applySettingsToUI(settings) {
  settingControls.petVisible.value = settings.petVisible === false ? 'false' : 'true';
  settingControls.petAction.value = settings.petAction || 'walk';
  settingControls.petMotion.value = settings.petMotion || 'animated';
  settingControls.scale.value = String(settings.scale || 1);
  settingControls.alwaysOnTop.checked = Boolean(settings.alwaysOnTop);

  const mins = clampBubbleMinutes(settings.bubbleIntervalMinutes || 15);
  if (PRESET_BUBBLE_INTERVALS.has(mins)) {
    settingControls.bubbleIntervalMinutes.value = String(mins);
    customBubbleRowEl.classList.add('hidden');
  } else {
    settingControls.bubbleIntervalMinutes.value = 'custom';
    customBubbleInputEl.value = String(mins);
    customBubbleRowEl.classList.remove('hidden');
  }

  settingControls.dndMode.checked = Boolean(settings.dndMode);
  settingControls.soundEnabled.checked = Boolean(settings.soundEnabled);
  settingControls.autoStart.checked = Boolean(settings.autoStart);
}

async function saveCustomBubbleInterval() {
  const mins = clampBubbleMinutes(customBubbleInputEl.value);
  customBubbleInputEl.value = String(mins);
  const next = await window.panelAPI.updateSettings({ bubbleIntervalMinutes: mins });
  applySettingsToUI(next);
}

Object.entries(settingControls).forEach(([key, el]) => {
  el.addEventListener('change', async () => {
    if (key === 'bubbleIntervalMinutes' && el.value === 'custom') {
      customBubbleRowEl.classList.remove('hidden');
      customBubbleInputEl.focus();
      customBubbleInputEl.select();
      return;
    }
    let val = el.type === 'checkbox' ? el.checked : el.value;
    if (key === 'scale' || key === 'bubbleIntervalMinutes') {
      val = Number(val);
    } else if (key === 'petVisible') {
      val = val === 'true';
    }
    const next = await window.panelAPI.updateSettings({ [key]: val });
    applySettingsToUI(next);
  });
});

btnApplyCustomInterval.addEventListener('click', saveCustomBubbleInterval);
customBubbleInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    saveCustomBubbleInterval();
  }
});

document.getElementById('btn-test-bubble').addEventListener('click', () => {
  window.panelAPI.triggerTestBubble();
});

window.panelAPI.onDeadlinesChanged(() => {
  refreshDeadlines();
});

window.panelAPI.onSettingsChanged((settings) => {
  applySettingsToUI(settings);
});

async function init() {
  resetFormToCreate();
  const settings = await window.panelAPI.getSettings();
  applySettingsToUI(settings);
  await refreshDeadlines();
  setInterval(refreshDeadlines, 15000);
}

init();
