const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LocalStore } = require('../src/main/store');
const { ReminderScheduler } = require('../src/main/reminderScheduler');

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'columbina-scheduler-'));
  return new LocalStore(dir);
}

test('ReminderScheduler triggers threshold alert once per status and deduplicates', () => {
  const store = createTempStore();
  const now = new Date('2026-12-05T12:00:00Z').getTime();
  store.addDeadline({
    title: '提交实验报告',
    dueAt: new Date(now + 45 * 60 * 1000).toISOString(),
    priority: 'high',
    category: '学习'
  });

  const emitted = [];
  const scheduler = new ReminderScheduler({
    store,
    emitBubble: (payload) => emitted.push(payload)
  });

  const first = scheduler.tick(now);
  assert.equal(first.triggered, true);
  assert.equal(first.reason, 'threshold');
  assert.equal(first.payload.level, 'urgent');
  assert.match(first.payload.text, /提交实验报告/);

  // 同一小时内再次 tick 不应重复提醒 urgent_1h
  const second = scheduler.tick(now + 5 * 60 * 1000);
  assert.equal(second.triggered, false);
  assert.equal(emitted.length, 1);

  // 进入 15 分钟内（urgent_15m），应触发新阈值告警
  const third = scheduler.tick(now + 35 * 60 * 1000);
  assert.equal(third.triggered, true);
  assert.equal(third.reason, 'threshold');
  assert.equal(emitted.length, 2);
});

test('ReminderScheduler triggers overdue alert with overdue level', () => {
  const store = createTempStore();
  const now = new Date('2026-12-05T12:00:00Z').getTime();
  store.addDeadline({
    title: '归还图书馆书籍',
    dueAt: new Date(now - 10 * 60 * 1000).toISOString(),
    priority: 'medium'
  });

  const emitted = [];
  const scheduler = new ReminderScheduler({
    store,
    emitBubble: (payload) => emitted.push(payload)
  });

  const res = scheduler.tick(now);
  assert.equal(res.triggered, true);
  assert.equal(res.payload.level, 'overdue');
  assert.match(res.payload.text, /归还图书馆书籍/);
});

test('ReminderScheduler triggers periodic random bubble and idle quote when no pending items', () => {
  const store = createTempStore();
  store.updateSettings({ bubbleIntervalMinutes: 10 });
  const now = new Date('2026-12-05T12:00:00Z').getTime();

  const emitted = [];
  const scheduler = new ReminderScheduler({
    store,
    emitBubble: (payload) => emitted.push(payload),
    randomFn: () => 0.9
  });

  // 首次初始化不直接弹随机冒泡
  const initRes = scheduler.tick(now);
  assert.equal(initRes.triggered, false);

  // 间隔到达后触发闲聊彩蛋
  const afterRes = scheduler.tick(now + 10 * 60 * 1000);
  assert.equal(afterRes.triggered, true);
  assert.equal(afterRes.reason, 'periodic');
  assert.equal(afterRes.payload.level, 'normal');
  assert.equal(afterRes.payload.tag, '哥伦比娅');
  assert.equal(emitted.length, 1);
});

test('ReminderScheduler respects dndMode for automatic ticks while allowing manual test bubble', () => {
  const store = createTempStore();
  const now = new Date('2026-12-05T12:00:00Z').getTime();
  store.updateSettings({ dndMode: true });
  store.addDeadline({
    title: '重要会议',
    dueAt: new Date(now + 10 * 60 * 1000).toISOString(),
    priority: 'high'
  });

  const emitted = [];
  const scheduler = new ReminderScheduler({
    store,
    emitBubble: (payload) => emitted.push(payload),
    randomFn: () => 0.1
  });

  const tickRes = scheduler.tick(now);
  assert.equal(tickRes.triggered, false);
  assert.equal(tickRes.reason, 'dnd');
  assert.equal(emitted.length, 0);

  const manual = scheduler.triggerTestBubble(now);
  assert.match(manual.text, /重要会议/);
  assert.equal(emitted.length, 1);
});
