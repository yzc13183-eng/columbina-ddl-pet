/**
 * 桌宠自由行走状态机：支持任务栏巡逻 (taskbar) 与全屏漫步 (free) 双模式。
 */

class WalkEngine {
  /**
   * @param {{ workArea: { x: number, y: number, width: number, height: number }, petWidth: number, petHeight: number }} bounds
   */
  constructor(bounds) {
    this.workArea = { ...bounds.workArea };
    this.petWidth = bounds.petWidth;
    this.petHeight = bounds.petHeight;

    this.mode = 'taskbar'; // 'taskbar' | 'free'
    this.paused = false;
    this.dragging = false;

    this.x = this.workArea.x + Math.floor((this.workArea.width - this.petWidth) / 2);
    this.y = this._taskbarY();

    this.facing = 'right'; // 'left' | 'right'
    this.state = 'idle'; // 'walk' | 'idle' | 'sleep'
    this.speedPxPerSec = 58;

    this._vx = 1;
    this._vy = 0;
    this._stateTimerMs = 1500;
    this._freeTarget = null;
  }

  _taskbarY() {
    return this.workArea.y + this.workArea.height - this.petHeight;
  }

  _clampPosition(x, y) {
    const minX = this.workArea.x;
    const maxX = Math.max(minX, this.workArea.x + this.workArea.width - this.petWidth);
    const minY = this.workArea.y;
    const maxY = Math.max(minY, this.workArea.y + this.workArea.height - this.petHeight);
    return {
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y))
    };
  }

  updateBounds(workArea, petWidth, petHeight) {
    this.workArea = { ...workArea };
    this.petWidth = petWidth;
    this.petHeight = petHeight;
    const clamped = this._clampPosition(this.x, this.y);
    this.x = clamped.x;
    this.y = this.mode === 'taskbar' ? this._taskbarY() : clamped.y;
  }

  setMode(mode) {
    this.mode = mode === 'free' ? 'free' : 'taskbar';
    const clamped = this._clampPosition(this.x, this.y);
    this.x = clamped.x;
    if (this.mode === 'taskbar') {
      this.y = this._taskbarY();
      this._vy = 0;
      this._freeTarget = null;
    } else {
      this.y = clamped.y;
      this._pickFreeTarget();
    }
  }

  resetToCenter() {
    this.x = this.workArea.x + Math.floor((this.workArea.width - this.petWidth) / 2);
    this.y = this.mode === 'taskbar'
      ? this._taskbarY()
      : this.workArea.y + Math.floor((this.workArea.height - this.petHeight) / 2);
    this._freeTarget = null;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this.state = 'sleep';
    } else {
      this.state = 'idle';
      this._stateTimerMs = 800;
    }
  }

  setDragging(dragging) {
    this.dragging = Boolean(dragging);
    if (this.dragging) {
      this.state = 'idle';
    }
  }

  setPosition(x, y) {
    const clamped = this._clampPosition(x, y);
    this.x = clamped.x;
    this.y = clamped.y;
  }

  _pickFreeTarget() {
    const minX = this.workArea.x;
    const maxX = Math.max(minX, this.workArea.x + this.workArea.width - this.petWidth);
    const minY = this.workArea.y;
    const maxY = Math.max(minY, this.workArea.y + this.workArea.height - this.petHeight);
    this._freeTarget = {
      x: minX + Math.random() * (maxX - minX),
      y: minY + Math.random() * (maxY - minY)
    };
  }

  /**
   * 推进一帧行走状态。
   * @param {number} dtMs 距上一帧的毫秒数
   * @returns {{ x: number, y: number, facing: 'left'|'right', state: 'walk'|'idle'|'sleep' }}
   */
  tick(dtMs) {
    if (this.dragging) {
      return { x: Math.round(this.x), y: Math.round(this.y), facing: this.facing, state: 'idle' };
    }
    if (this.paused) {
      return { x: Math.round(this.x), y: Math.round(this.y), facing: this.facing, state: 'sleep' };
    }

    this._stateTimerMs -= dtMs;
    if (this._stateTimerMs <= 0) {
      if (this.state === 'walk') {
        this.state = 'idle';
        this._stateTimerMs = 2000 + Math.random() * 2500;
      } else {
        this.state = 'walk';
        this._stateTimerMs = 3500 + Math.random() * 4500;
        if (this.mode === 'taskbar') {
          this._vx = Math.random() < 0.5 ? -1 : 1;
          this.facing = this._vx >= 0 ? 'right' : 'left';
        } else {
          this._pickFreeTarget();
        }
      }
    }

    if (this.state === 'walk') {
      const step = (this.speedPxPerSec * dtMs) / 1000;
      if (this.mode === 'taskbar') {
        this.y = this._taskbarY();
        this.x += this._vx * step;
        const minX = this.workArea.x;
        const maxX = Math.max(minX, this.workArea.x + this.workArea.width - this.petWidth);
        if (this.x <= minX) {
          this.x = minX;
          this._vx = 1;
          this.facing = 'right';
        } else if (this.x >= maxX) {
          this.x = maxX;
          this._vx = -1;
          this.facing = 'left';
        }
      } else {
        if (!this._freeTarget) {
          this._pickFreeTarget();
        }
        const dx = this._freeTarget.x - this.x;
        const dy = this._freeTarget.y - this.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= step + 2) {
          this.x = this._freeTarget.x;
          this.y = this._freeTarget.y;
          this.state = 'idle';
          this._stateTimerMs = 2000 + Math.random() * 2500;
        } else {
          this.x += (dx / dist) * step;
          this.y += (dy / dist) * step;
          if (Math.abs(dx) > 1) {
            this.facing = dx >= 0 ? 'right' : 'left';
          }
        }
      }
    }

    const clamped = this._clampPosition(this.x, this.y);
    this.x = clamped.x;
    this.y = clamped.y;

    return {
      x: Math.round(this.x),
      y: Math.round(this.y),
      facing: this.facing,
      state: this.state
    };
  }
}

module.exports = { WalkEngine };
