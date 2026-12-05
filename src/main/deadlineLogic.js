/**
 * DDL 业务逻辑：倒计时计算、紧急状态判定、排序与筛选。
 */

const PRIORITY_WEIGHT = {
  high: 3,
  medium: 2,
  low: 1
};

const URGENCY_THRESHOLDS_MS = {
  URGENT_15M: 15 * 60 * 1000,
  URGENT_1H: 60 * 60 * 1000,
  URGENT_24H: 24 * 60 * 60 * 1000
};

/**
 * 计算单条 DDL 相对于当前时间的倒计时状态。
 * @param {object} item DDL 对象
 * @param {number} [nowMs=Date.now()] 当前时间戳（毫秒）
 * @returns {{
 *   status: 'completed'|'overdue'|'urgent_15m'|'urgent_1h'|'urgent_24h'|'normal',
 *   remainingMs: number,
 *   countdownText: string,
 *   isUrgent: boolean
 * }}
 */
function evaluateDeadline(item, nowMs = Date.now()) {
  if (item.completed) {
    return {
      status: 'completed',
      remainingMs: 0,
      countdownText: '已完成',
      isUrgent: false
    };
  }

  const dueMs = new Date(item.dueAt).getTime();
  if (Number.isNaN(dueMs)) {
    return {
      status: 'normal',
      remainingMs: Number.POSITIVE_INFINITY,
      countdownText: '未设定时间',
      isUrgent: false
    };
  }

  const diff = dueMs - nowMs;
  if (diff <= 0) {
    return {
      status: 'overdue',
      remainingMs: diff,
      countdownText: `已逾期 ${formatDuration(Math.abs(diff))}`,
      isUrgent: true
    };
  }

  let status = 'normal';
  let isUrgent = false;
  if (diff <= URGENCY_THRESHOLDS_MS.URGENT_15M) {
    status = 'urgent_15m';
    isUrgent = true;
  } else if (diff <= URGENCY_THRESHOLDS_MS.URGENT_1H) {
    status = 'urgent_1h';
    isUrgent = true;
  } else if (diff <= URGENCY_THRESHOLDS_MS.URGENT_24H) {
    status = 'urgent_24h';
    isUrgent = true;
  }

  return {
    status,
    remainingMs: diff,
    countdownText: `还剩 ${formatDuration(diff)}`,
    isUrgent
  };
}

/**
 * 将毫秒时长格式化为易读中文文本。
 * @param {number} ms 非负毫秒数
 * @returns {string}
 */
function formatDuration(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) {
    return '不到 1 分钟';
  }
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  }
  return `${minutes} 分钟`;
}

/**
 * 对 DDL 列表进行筛选和排序。
 * 排序规则：未完成优先于已完成 -> 置顶优先 -> 截止时间升序 -> 优先级降序。
 * @param {Array<object>} items
 * @param {{ filter?: 'all'|'todo'|'completed'|'urgent', category?: string, nowMs?: number }} [options]
 * @returns {Array<object>}
 */
function queryDeadlines(items, options = {}) {
  const { filter = 'all', category = 'all', nowMs = Date.now() } = options;

  const enriched = items.map((item) => ({
    ...item,
    eval: evaluateDeadline(item, nowMs)
  }));

  const filtered = enriched.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }
    switch (filter) {
      case 'todo':
        return !item.completed;
      case 'completed':
        return Boolean(item.completed);
      case 'urgent':
        return !item.completed && item.eval.isUrgent;
      case 'all':
      default:
        return true;
    }
  });

  filtered.sort((a, b) => {
    if (Boolean(a.completed) !== Boolean(b.completed)) {
      return a.completed ? 1 : -1;
    }
    if (a.completed && b.completed) {
      return new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime();
    }
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    const dueA = new Date(a.dueAt).getTime();
    const dueB = new Date(b.dueAt).getTime();
    if (dueA !== dueB) {
      return dueA - dueB;
    }
    return (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
  });

  return filtered;
}

module.exports = {
  PRIORITY_WEIGHT,
  URGENCY_THRESHOLDS_MS,
  evaluateDeadline,
  formatDuration,
  queryDeadlines
};
