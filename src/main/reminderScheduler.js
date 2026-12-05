const { evaluateDeadline, queryDeadlines } = require('./deadlineLogic');
const { getIdleQuote, getDeadlineBubbleText, pickContextMeme } = require('./quotes');

const ALERT_STATUSES = ['overdue', 'urgent_15m', 'urgent_1h', 'urgent_24h'];

/**
 * 将截止状态映射为前端气泡样式级别。
 * @param {string} status
 * @returns {'normal'|'urgent'|'overdue'}
 */
function mapStatusToLevel(status) {
  if (status === 'overdue') return 'overdue';
  if (status === 'urgent_15m' || status === 'urgent_1h' || status === 'urgent_24h') {
    return 'urgent';
  }
  return 'normal';
}

/**
 * 哥伦比娅 DDL 提醒与随机冒泡调度器。
 */
class ReminderScheduler {
  /**
   * @param {object} options
   * @param {import('./store').LocalStore} options.store
   * @param {(payload: { text: string, level: string, tag?: string, durationMs?: number, playSound?: boolean }) => void} options.emitBubble
   * @param {() => number} [options.randomFn]
   */
  constructor({ store, emitBubble, randomFn = Math.random }) {
    this.store = store;
    this.emitBubble = emitBubble;
    this.randomFn = randomFn;
    this.lastRandomBubbleAt = 0;
    this.timer = null;
  }

  /**
   * 启动周期调度（默认每 30 秒检查一次阈值与随机冒泡）。
   * @param {number} [checkIntervalMs=30000]
   */
  start(checkIntervalMs = 30000) {
    this.stop();
    const now = Date.now();
    this.lastRandomBubbleAt = now;
    this.tick(now);
    this.timer = setInterval(() => {
      this.tick(Date.now());
    }, checkIntervalMs);
  }

  /**
   * 停止周期调度。
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * 执行单次调度检查：先检查阈值告警，再检查定时随机冒泡。
   * @param {number} [nowMs=Date.now()]
   * @returns {{ triggered: boolean, reason: string, payload?: object }}
   */
  tick(nowMs = Date.now()) {
    const settings = this.store.getSettings();
    if (settings.dndMode) {
      return { triggered: false, reason: 'dnd' };
    }

    const alertPayload = this._checkThresholdAlerts(nowMs, settings);
    if (alertPayload) {
      this.lastRandomBubbleAt = nowMs;
      this.emitBubble(alertPayload);
      return { triggered: true, reason: 'threshold', payload: alertPayload };
    }

    const intervalMinutes = Number(settings.bubbleIntervalMinutes) || 15;
    const intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;
    if (this.lastRandomBubbleAt === 0) {
      this.lastRandomBubbleAt = nowMs;
      return { triggered: false, reason: 'init' };
    }

    if (nowMs - this.lastRandomBubbleAt >= intervalMs) {
      this.lastRandomBubbleAt = nowMs;
      const bubblePayload = this._buildRandomBubble(nowMs, settings);
      this.emitBubble(bubblePayload);
      return { triggered: true, reason: 'periodic', payload: bubblePayload };
    }

    return { triggered: false, reason: 'idle' };
  }

  /**
   * 手动触发一次测试气泡（不受勿扰模式限制，用于右键菜单或面板测试）。
   * @param {number} [nowMs=Date.now()]
   * @returns {object}
   */
  triggerTestBubble(nowMs = Date.now()) {
    const settings = this.store.getSettings();
    const payload = this._buildRandomBubble(nowMs, {
      ...settings,
      soundEnabled: Boolean(settings.soundEnabled)
    });
    this.emitBubble(payload);
    return payload;
  }

  /**
   * 检查是否有未通知过的临近截止/逾期阈值。
   * @private
   */
  _checkThresholdAlerts(nowMs, settings) {
    const items = queryDeadlines(this.store.getDeadlines(), { filter: 'pending', nowMs });
    for (const item of items) {
      const ev = item.eval || evaluateDeadline(item, nowMs);
      if (!ALERT_STATUSES.includes(ev.status)) continue;

      const notifiedList = item.notifiedThresholds || [];
      if (notifiedList.includes(ev.status)) continue;

      if (!this.store.markNotified(item.id, ev.status)) continue;
      const enriched = item.eval ? item : { ...item, eval: ev };
      return {
        text: getDeadlineBubbleText(enriched),
        level: mapStatusToLevel(ev.status),
        tag: item.category || 'DDL 提醒',
        meme: pickContextMeme(ev.status),
        durationMs: ev.status === 'overdue' ? 9000 : 8000,
        playSound: Boolean(settings.soundEnabled)
      };
    }
    return null;
  }

  /**
   * 构建随机冒泡内容：有待办时以 70% 概率提醒最紧急待办，否则触发日常闲聊彩蛋。
   * @private
   */
  _buildRandomBubble(nowMs, settings) {
    const pending = queryDeadlines(this.store.getDeadlines(), { filter: 'pending', nowMs });
    const shouldPickDeadline = pending.length > 0 && this.randomFn() < 0.7;

    if (shouldPickDeadline) {
      const topItem = pending[0];
      const ev = topItem.eval || evaluateDeadline(topItem, nowMs);
      const enriched = topItem.eval ? topItem : { ...topItem, eval: ev };
      return {
        text: getDeadlineBubbleText(enriched),
        level: mapStatusToLevel(ev.status),
        tag: topItem.category || '待办提醒',
        meme: pickContextMeme(ev.status),
        durationMs: 7000,
        playSound: Boolean(settings.soundEnabled)
      };
    }

    return {
      text: getIdleQuote(),
      level: 'normal',
      tag: '哥伦比娅',
      meme: pickContextMeme('idle'),
      durationMs: 6500,
      playSound: Boolean(settings.soundEnabled)
    };
  }
}

module.exports = {
  ReminderScheduler,
  ALERT_STATUSES,
  mapStatusToLevel
};
