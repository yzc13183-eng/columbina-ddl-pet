const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { evaluateDeadline, formatDuration, queryDeadlines } = require('../src/main/deadlineLogic');
const { LocalStore } = require('../src/main/store');
const { getDeadlineBubbleText, getIdleQuote } = require('../src/main/quotes');

test('formatDuration formats minutes, hours, and days cleanly', () => {
  assert.equal(formatDuration(30 * 1000), '不到 1 分钟');
  assert.equal(formatDuration(12 * 60 * 1000), '12 分钟');
  assert.equal(formatDuration(90 * 60 * 1000), '1 小时 30 分钟');
  assert.equal(formatDuration((26 * 60) * 60 * 1000), '1 天 2 小时');
});

test('evaluateDeadline detects urgent thresholds and overdue state', () => {
  const now = new Date('2026-12-05T12:00:00.000Z').getTime();

  const item10m = { dueAt: new Date(now + 10 * 60 * 1000).toISOString(), completed: false };
  assert.equal(evaluateDeadline(item10m, now).status, 'urgent_15m');

  const item45m = { dueAt: new Date(now + 45 * 60 * 1000).toISOString(), completed: false };
  assert.equal(evaluateDeadline(item45m, now).status, 'urgent_1h');

  const item5h = { dueAt: new Date(now + 5 * 60 * 60 * 1000).toISOString(), completed: false };
  assert.equal(evaluateDeadline(item5h, now).status, 'urgent_24h');

  const itemOverdue = { dueAt: new Date(now - 5 * 60 * 1000).toISOString(), completed: false };
  const overdueEval = evaluateDeadline(itemOverdue, now);
  assert.equal(overdueEval.status, 'overdue');
  assert.equal(overdueEval.isUrgent, true);

  const itemDone = { dueAt: itemOverdue.dueAt, completed: true };
  assert.equal(evaluateDeadline(itemDone, now).status, 'completed');
});

test('queryDeadlines filters and sorts pinned items before normal items', () => {
  const now = new Date('2026-12-05T12:00:00.000Z').getTime();
  const items = [
    { id: '1', title: '普通较早', dueAt: new Date(now + 2 * 3600 * 1000).toISOString(), priority: 'low', category: '学习', pinned: false, completed: false },
    { id: '2', title: '置顶较晚', dueAt: new Date(now + 48 * 3600 * 1000).toISOString(), priority: 'medium', category: '工作', pinned: true, completed: false },
    { id: '3', title: '已完成', dueAt: new Date(now - 3600 * 1000).toISOString(), priority: 'high', category: '学习', pinned: false, completed: true, completedAt: new Date(now).toISOString() }
  ];

  const all = queryDeadlines(items, { filter: 'all', nowMs: now });
  assert.deepEqual(all.map((i) => i.id), ['2', '1', '3']);

  const urgent = queryDeadlines(items, { filter: 'urgent', nowMs: now });
  assert.deepEqual(urgent.map((i) => i.id), ['1']);
});

test('LocalStore persists deadlines and settings across reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'columbina-store-'));
  try {
    const store1 = new LocalStore(tmpDir);
    const added = store1.addDeadline({
      title: '提交课程报告',
      dueAt: '2026-12-06T12:00:00.000Z',
      priority: 'high',
      category: '学业',
      note: 'PDF 格式'
    });
    assert.ok(added.id);

    store1.updateSettings({ walkMode: 'free', scale: 1.2 });
    store1.markNotified(added.id, 'urgent_24h');

    const store2 = new LocalStore(tmpDir);
    const list = store2.getDeadlines();
    assert.equal(list.length, 1);
    assert.equal(list[0].title, '提交课程报告');
    assert.deepEqual(list[0].notifiedThresholds, ['urgent_24h']);
    assert.equal(store2.getSettings().walkMode, 'free');
    assert.equal(store2.getSettings().scale, 1.2);

    store2.updateDeadline(added.id, { completed: true });
    assert.equal(store2.clearCompleted(), 1);
    assert.equal(store2.getDeadlines().length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('quotes generator returns non-empty Columbina-styled strings', () => {
  assert.ok(getIdleQuote().length > 0);
  const bubble = getDeadlineBubbleText({
    title: '写周报',
    eval: { status: 'urgent_1h', countdownText: '还剩 40 分钟' }
  });
  assert.ok(bubble.includes('写周报'));
});
