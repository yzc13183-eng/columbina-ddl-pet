const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_SETTINGS = {
  walkMode: 'taskbar',
  petVisible: true,
  petAction: 'walk', // 'walk' | 'sleep'
  petMotion: 'animated', // 'animated' | 'static'
  paused: false,
  scale: 1.0,
  alwaysOnTop: true,
  dndMode: false,
  soundEnabled: true,
  bubbleIntervalMinutes: 15,
  autoStart: false,
  petPosition: null
};

class LocalStore {
  /**
   * @param {string} dataDir 数据存储目录
   */
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.deadlinesPath = path.join(dataDir, 'deadlines.json');
    this.settingsPath = path.join(dataDir, 'settings.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.deadlines = this._readJson(this.deadlinesPath, []);
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...this._readJson(this.settingsPath, {})
    };
  }

  _readJson(filePath, fallback) {
    try {
      if (!fs.existsSync(filePath)) {
        return fallback;
      }
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  _writeJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch) {
    this.settings = {
      ...this.settings,
      ...patch
    };
    this._writeJsonAtomic(this.settingsPath, this.settings);
    return this.getSettings();
  }

  getDeadlines() {
    return this.deadlines.map((item) => ({ ...item }));
  }

  addDeadline(input) {
    const nowIso = new Date().toISOString();
    const item = {
      id: crypto.randomUUID(),
      title: String(input.title || '').trim(),
      dueAt: input.dueAt,
      priority: input.priority || 'medium',
      category: String(input.category || '默认').trim() || '默认',
      note: String(input.note || '').trim(),
      pinned: Boolean(input.pinned),
      completed: false,
      completedAt: null,
      createdAt: nowIso,
      notifiedThresholds: []
    };
    if (!item.title) {
      throw new Error('DDL 标题不能为空');
    }
    this.deadlines.push(item);
    this._writeJsonAtomic(this.deadlinesPath, this.deadlines);
    return { ...item };
  }

  updateDeadline(id, patch) {
    const idx = this.deadlines.findIndex((d) => d.id === id);
    if (idx === -1) {
      return null;
    }
    const prev = this.deadlines[idx];
    const next = {
      ...prev,
      ...patch,
      id: prev.id
    };
    if (patch.dueAt && patch.dueAt !== prev.dueAt) {
      next.notifiedThresholds = [];
    }
    if (typeof patch.completed === 'boolean') {
      next.completedAt = patch.completed ? new Date().toISOString() : null;
    }
    this.deadlines[idx] = next;
    this._writeJsonAtomic(this.deadlinesPath, this.deadlines);
    return { ...next };
  }

  deleteDeadline(id) {
    const before = this.deadlines.length;
    this.deadlines = this.deadlines.filter((d) => d.id !== id);
    if (this.deadlines.length !== before) {
      this._writeJsonAtomic(this.deadlinesPath, this.deadlines);
      return true;
    }
    return false;
  }

  clearCompleted() {
    const before = this.deadlines.length;
    this.deadlines = this.deadlines.filter((d) => !d.completed);
    const removed = before - this.deadlines.length;
    if (removed > 0) {
      this._writeJsonAtomic(this.deadlinesPath, this.deadlines);
    }
    return removed;
  }

  markNotified(id, thresholdKey) {
    const idx = this.deadlines.findIndex((d) => d.id === id);
    if (idx === -1) {
      return false;
    }
    const thresholds = new Set(this.deadlines[idx].notifiedThresholds || []);
    if (thresholds.has(thresholdKey)) {
      return false;
    }
    thresholds.add(thresholdKey);
    this.deadlines[idx].notifiedThresholds = Array.from(thresholds);
    this._writeJsonAtomic(this.deadlinesPath, this.deadlines);
    return true;
  }
}

module.exports = {
  DEFAULT_SETTINGS,
  LocalStore
};
