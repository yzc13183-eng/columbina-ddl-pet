const ACTION_ASSETS = {
  walk: { type: 'video', src: '../../assets/webm/哥伦比娅-走动.webm' },
  sleep: { type: 'video', src: '../../assets/webm/哥伦比娅-打瞌睡.webm' },
  static_sing: { type: 'image', src: '../../assets/memes/唱歌.png' },
  static_expect: { type: 'image', src: '../../assets/memes/期待.png' },
  static_goodnight: { type: 'image', src: '../../assets/memes/晚安.png' }
};

const BASE_SPRITE_PX = 196;
const TARGET_IMAGE_HEIGHT_RATIO = 0.90;
const TARGET_VIDEO_HEIGHT_RATIO = 1.15;

const videoEl = document.getElementById('pet-video');
const imageEl = document.getElementById('pet-image');
const spriteBoxEl = document.getElementById('sprite-box');
const hitBoxEl = document.getElementById('hit-box');
const bubbleEl = document.getElementById('bubble');
const bubbleTagEl = document.getElementById('bubble-tag');
const bubbleMemeEl = document.getElementById('bubble-meme');
const bubbleTextEl = document.getElementById('bubble-text');

let currentAction = 'walk';
let currentMotion = 'animated';
let currentFacing = 'right';
let currentScale = 1.0;
let bubbleHideTimer = null;
let audioCtx = null;

// 每个动作缓存全周期最大包围盒（左右上下极值并集，固定不随帧移动）
// { minX, maxX, minY, maxY, cw, ch, samples, finalized }
const unionBoundsCache = new Map();
const measureCanvas = document.createElement('canvas');
const measureCtx = measureCanvas.getContext('2d', { willReadFrequently: true });
let sampleTimer = null;

/**
 * 使用 Web Audio API 合成轻柔的风铃/水滴提示音。
 */
function playGentleChime(level) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const notes = level === 'overdue'
      ? [783.99, 659.25]
      : level === 'urgent'
        ? [880.0, 1046.5]
        : [1046.5, 1318.51];

    notes.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.35);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.38);
    });
  } catch {
    // 忽略音频上下文初始化受限的情况
  }
}

function applySpriteContainerSize() {
  const px = Math.round(BASE_SPRITE_PX * currentScale);
  spriteBoxEl.style.width = `${px}px`;
  spriteBoxEl.style.height = `${px}px`;
}

function computeNormalizedMetrics(entry, assetType = 'video') {
  if (!entry || entry.maxY < entry.minY || entry.maxX < entry.minX) {
    return {
      scale: 1,
      bottomGapRatio: 0,
      minXRatio: 0.12,
      maxXRatio: 0.88,
      minYRatio: 0.10,
      maxYRatio: 1.0
    };
  }
  const targetRatio = assetType === 'image' ? TARGET_IMAGE_HEIGHT_RATIO : TARGET_VIDEO_HEIGHT_RATIO;
  const contentHeightRatio = Math.max(0.15, (entry.maxY - entry.minY + 1) / entry.ch);
  const bottomGapRatio = Math.max(0, (entry.ch - 1 - entry.maxY) / entry.ch);
  const scale = Math.min(3.2, Math.max(0.55, targetRatio / contentHeightRatio));
  return {
    scale,
    bottomGapRatio,
    minXRatio: entry.minX / entry.cw,
    maxXRatio: (entry.maxX + 1) / entry.cw,
    minYRatio: entry.minY / entry.ch,
    maxYRatio: (entry.maxY + 1) / entry.ch
  };
}

function getActiveMediaEl() {
  const asset = ACTION_ASSETS[currentAction] || ACTION_ASSETS.walk;
  return asset.type === 'image' ? imageEl : videoEl;
}

function getActiveAssetSrc() {
  const asset = ACTION_ASSETS[currentAction] || ACTION_ASSETS.walk;
  return asset.src;
}

function syncHitBoxAndMargins() {
  const asset = ACTION_ASSETS[currentAction] || ACTION_ASSETS.walk;
  const entry = unionBoundsCache.get(asset.src);
  const metrics = computeNormalizedMetrics(entry, asset.type);

  const boxRect = spriteBoxEl.getBoundingClientRect();
  const mRect = getActiveMediaEl().getBoundingClientRect();

  if (boxRect.width > 0 && mRect.width > 0 && mRect.height > 0) {
    const modelLeft = mRect.left + metrics.minXRatio * mRect.width;
    const modelRight = mRect.left + metrics.maxXRatio * mRect.width;
    const modelTop = mRect.top + metrics.minYRatio * mRect.height;
    const modelBottom = mRect.top + metrics.maxYRatio * mRect.height;

    const relLeft = modelLeft - boxRect.left;
    const relTop = modelTop - boxRect.top;
    const hitW = Math.max(36, modelRight - modelLeft);
    const hitH = Math.max(36, modelBottom - modelTop);

    hitBoxEl.style.left = `${Math.round(relLeft)}px`;
    hitBoxEl.style.top = `${Math.round(relTop)}px`;
    hitBoxEl.style.width = `${Math.round(hitW)}px`;
    hitBoxEl.style.height = `${Math.round(hitH)}px`;

    // 让对话气泡紧贴人物真实头顶上方（含 6px 小箭头 + 4px 呼吸间距）
    const bubbleBottom = Math.max(12, Math.round(window.innerHeight - modelTop + 10));
    bubbleEl.style.bottom = `${bubbleBottom}px`;

    window.petAPI.updateModelMargins({
      left: Math.max(0, Math.round(modelLeft)),
      top: Math.max(0, Math.round(modelTop)),
      right: Math.max(0, Math.round(window.innerWidth - modelRight)),
      bottom: Math.max(0, Math.round(window.innerHeight - modelBottom))
    });
  }
}

function updateVideoTransform() {
  const asset = ACTION_ASSETS[currentAction] || ACTION_ASSETS.walk;
  const entry = unionBoundsCache.get(asset.src);
  const metrics = computeNormalizedMetrics(entry, asset.type);
  const dir = currentFacing === 'left' ? -1 : 1;
  const s = metrics.scale;
  const ty = (metrics.bottomGapRatio * 100).toFixed(2);
  getActiveMediaEl().style.transform = `scale(${(dir * s).toFixed(4)}, ${s.toFixed(4)}) translateY(${ty}%)`;
  requestAnimationFrame(syncHitBoxAndMargins);
}

function sampleSourceIntoUnion(src, mediaEl, mediaW, mediaH, isSingleFrame = false) {
  if (!src || !mediaW || !mediaH || !measureCtx) return;

  const sampleSize = 128;
  const ratio = mediaW / mediaH;
  const cw = ratio >= 1 ? sampleSize : Math.max(1, Math.round(sampleSize * ratio));
  const ch = ratio >= 1 ? Math.max(1, Math.round(sampleSize / ratio)) : sampleSize;
  measureCanvas.width = cw;
  measureCanvas.height = ch;

  measureCtx.clearRect(0, 0, cw, ch);
  measureCtx.drawImage(mediaEl, 0, 0, cw, ch);
  const data = measureCtx.getImageData(0, 0, cw, ch).data;

  let minX = cw;
  let maxX = -1;
  let minY = ch;
  let maxY = -1;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (data[(y * cw + x) * 4 + 3] > 48) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxY < minY || maxX < minX) return;

  const prev = unionBoundsCache.get(src);
  if (!prev) {
    unionBoundsCache.set(src, { minX, maxX, minY, maxY, cw, ch, samples: 1, finalized: isSingleFrame });
  } else {
    prev.minX = Math.min(prev.minX, minX);
    prev.maxX = Math.max(prev.maxX, maxX);
    prev.minY = Math.min(prev.minY, minY);
    prev.maxY = Math.max(prev.maxY, maxY);
    prev.samples += 1;
    if (isSingleFrame || prev.samples >= 8) {
      prev.finalized = true;
    }
  }
  updateVideoTransform();
}

function sampleCurrentFrameIntoUnion() {
  const src = videoEl.dataset.assetSrc || '';
  sampleSourceIntoUnion(src, videoEl, videoEl.videoWidth, videoEl.videoHeight, false);
}

function startUnionSampling(src) {
  if (sampleTimer) {
    clearInterval(sampleTimer);
    sampleTimer = null;
  }
  const existing = unionBoundsCache.get(src);
  if (existing && existing.finalized) {
    updateVideoTransform();
    return;
  }
  sampleCurrentFrameIntoUnion();
  // 在动画播放前 1.2 秒内采样多帧，取上下左右最大范围并永久固定
  sampleTimer = setInterval(() => {
    const cur = unionBoundsCache.get(src);
    if (!src || videoEl.dataset.assetSrc !== src || (cur && cur.finalized)) {
      clearInterval(sampleTimer);
      sampleTimer = null;
      return;
    }
    sampleCurrentFrameIntoUnion();
  }, 150);
}

function applyActionAndMotion(action = 'walk', motion = 'animated', scale = currentScale) {
  const nextScale = Math.min(1.6, Math.max(0.6, Number(scale) || 1.0));
  if (nextScale !== currentScale) {
    currentScale = nextScale;
    applySpriteContainerSize();
  }

  const asset = ACTION_ASSETS[action] || ACTION_ASSETS.walk;
  currentAction = ACTION_ASSETS[action] ? action : 'walk';
  currentMotion = motion === 'static' ? 'static' : 'animated';

  if (asset.type === 'image') {
    if (sampleTimer) {
      clearInterval(sampleTimer);
      sampleTimer = null;
    }
    videoEl.pause();
    videoEl.classList.add('hidden');
    imageEl.classList.remove('hidden');

    if (imageEl.dataset.assetSrc !== asset.src) {
      imageEl.dataset.assetSrc = asset.src;
      imageEl.src = asset.src;
    } else {
      updateVideoTransform();
    }
    return;
  }

  imageEl.classList.add('hidden');
  videoEl.classList.remove('hidden');
  const sameSrc = videoEl.dataset.assetSrc === asset.src;
  if (!sameSrc) {
    videoEl.dataset.assetSrc = asset.src;
    videoEl.src = asset.src;
  }

  updateVideoTransform();

  if (currentMotion === 'static') {
    videoEl.pause();
  } else {
    videoEl.play().catch(() => {});
  }
}

imageEl.addEventListener('load', () => {
  const src = imageEl.dataset.assetSrc || '';
  if (!unionBoundsCache.has(src)) {
    sampleSourceIntoUnion(src, imageEl, imageEl.naturalWidth, imageEl.naturalHeight, true);
  } else {
    updateVideoTransform();
  }
});

videoEl.addEventListener('loadeddata', () => {
  const src = videoEl.dataset.assetSrc || '';
  startUnionSampling(src);
  if (currentMotion === 'static') {
    videoEl.pause();
  }
});

// 初始化容器与默认动作
applySpriteContainerSize();
applyActionAndMotion('walk', 'animated', 1.0);

// 监听主进程推送的动作、动静与缩放状态
window.petAPI.onStateChange(({ action, motion, facing, scale }) => {
  if (facing === 'left' || facing === 'right') {
    currentFacing = facing;
  }
  applyActionAndMotion(
    action !== undefined ? action : currentAction,
    motion !== undefined ? motion : currentMotion,
    scale !== undefined ? scale : currentScale
  );
});

// 监听气泡提示
window.petAPI.onBubble(({ text, level = 'normal', tag = '', meme = '', durationMs = 7000, playSound = false }) => {
  if (playSound) {
    playGentleChime(level);
  }
  bubbleTextEl.textContent = text;
  bubbleTagEl.textContent = tag;
  if (meme) {
    bubbleMemeEl.src = `../../assets/memes/${meme}`;
    bubbleMemeEl.classList.remove('hidden');
  } else {
    bubbleMemeEl.classList.add('hidden');
  }
  bubbleEl.classList.remove('hidden', 'urgent', 'overdue');
  if (level === 'urgent') {
    bubbleEl.classList.add('urgent');
  } else if (level === 'overdue') {
    bubbleEl.classList.add('overdue');
  }

  if (bubbleHideTimer) {
    clearTimeout(bubbleHideTimer);
  }
  bubbleHideTimer = setTimeout(() => {
    bubbleEl.classList.add('hidden');
  }, durationMs);
});

bubbleEl.addEventListener('click', () => {
  bubbleEl.classList.add('hidden');
  window.petAPI.openPanel();
});

// 固定方形热区的拖拽与点击（不依赖频繁 mousemove 穿透切换，杜绝卡死与失灵）
let isDragging = false;
let hasMoved = false;
let startScreenX = 0;
let startScreenY = 0;
let dragRafPending = false;

function resetDragState(triggerEnd = false) {
  if (!isDragging) return;
  isDragging = false;
  dragRafPending = false;
  hitBoxEl.classList.remove('dragging');
  if (triggerEnd) {
    window.petAPI.dragEnd();
  }
}

hitBoxEl.addEventListener('mousedown', (e) => {
  if (e.button === 2) {
    resetDragState(true);
    window.petAPI.openPanel();
    return;
  }
  if (e.button !== 0) {
    return;
  }
  isDragging = true;
  hasMoved = false;
  startScreenX = e.screenX;
  startScreenY = e.screenY;
  hitBoxEl.classList.add('dragging');
  window.petAPI.dragStart({
    offsetX: Math.round(e.clientX),
    offsetY: Math.round(e.clientY)
  });
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) {
    return;
  }
  // 防卡死保险：若系统层左键已松开，立即自动结束拖拽
  if ((e.buttons & 1) === 0) {
    resetDragState(true);
    return;
  }
  const dist = Math.hypot(e.screenX - startScreenX, e.screenY - startScreenY);
  if (dist >= 4) {
    hasMoved = true;
    if (!dragRafPending) {
      dragRafPending = true;
      requestAnimationFrame(() => {
        dragRafPending = false;
        if (isDragging) {
          window.petAPI.dragMove();
        }
      });
    }
  }
});

window.addEventListener('mouseup', (e) => {
  if (!isDragging || e.button !== 0) {
    return;
  }
  const moved = hasMoved;
  resetDragState(true);
  if (!moved) {
    window.petAPI.interact();
  }
});

window.addEventListener('resize', () => {
  requestAnimationFrame(syncHitBoxAndMargins);
});

window.addEventListener('blur', () => {
  resetDragState(true);
});
