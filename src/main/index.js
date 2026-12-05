const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen } = require('electron');

// 缓解 Windows DWM 下透明窗口与高 DPI 合成引起的黑屏/拖拽卡顿
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('enable-transparent-visuals');

const { LocalStore } = require('./store');
const { WalkEngine } = require('./walkEngine');
const { ReminderScheduler } = require('./reminderScheduler');
const { queryDeadlines } = require('./deadlineLogic');
const { getInteractQuote, getCompleteBubble, pickContextMeme } = require('./quotes');

const VALID_PET_ACTIONS = new Set([
  'walk',
  'sleep',
  'static_sing',
  'static_expect',
  'static_goodnight'
]);

const BASE_PET_WIDTH = 296;
const BASE_PET_HEIGHT = 328;
const TICK_INTERVAL_MS = 80; // 12.5fps 轻量移动，降低 DWM 与动态壁纸合成压力

let store = null;
let walkEngine = null;
let petWindow = null;
let panelWindow = null;
let tray = null;
let walkTimer = null;
let reminderScheduler = null;
let isQuitting = false;
let lastTickAt = Date.now();
let lastSentState = '';
let lastSentFacing = '';
let lastSentX = null;
let lastSentY = null;
let dragOffset = null;
let currentPetSize = { width: BASE_PET_WIDTH, height: BASE_PET_HEIGHT };
let modelMargins = { left: 40, top: 75, right: 40, bottom: 4 };

function clampDragPosition(x, y, width, height, workArea) {
  // 根据渲染端上报的真实人物模型边距，确保人物本体紧贴屏幕四边而不出屏
  const minX = workArea.x - modelMargins.left;
  const maxX = workArea.x + workArea.width - width + modelMargins.right;
  const minY = workArea.y - modelMargins.top;
  const maxY = workArea.y + workArea.height - height + modelMargins.bottom;
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x))),
    y: Math.round(Math.min(maxY, Math.max(minY, y)))
  };
}

function updateDraggingPosition() {
  if (!petWindow || petWindow.isDestroyed() || !dragOffset) return;
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const clamped = clampDragPosition(
    cursor.x - dragOffset.x,
    cursor.y - dragOffset.y,
    currentPetSize.width,
    currentPetSize.height,
    display.workArea
  );
  if (walkEngine) {
    walkEngine.x = clamped.x;
    walkEngine.y = clamped.y;
  }
  syncPetWindowPosition(clamped.x, clamped.y, true);
}

function syncPetWindowPosition(x, y, force = false) {
  if (!petWindow || petWindow.isDestroyed()) return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (!force && rx === lastSentX && ry === lastSentY) {
    return;
  }
  lastSentX = rx;
  lastSentY = ry;
  // 在 Windows 高 DPI 下显式传固定宽高调用 setBounds，彻底杜绝 setPosition 导致窗口越拖越大
  petWindow.setBounds({
    x: rx,
    y: ry,
    width: currentPetSize.width,
    height: currentPetSize.height
  }, false);
}

function recallPetToCenter() {
  if (!walkEngine || !petWindow || petWindow.isDestroyed()) return;
  const display = screen.getPrimaryDisplay();
  const { width, height } = getScaledSize(store.getSettings().scale);
  walkEngine.updateBounds(display.workArea, width, height);
  walkEngine.resetToCenter();
  if (!petWindow.isVisible()) {
    petWindow.show();
  }
  syncPetWindowPosition(walkEngine.x, walkEngine.y, true);
  store.updateSettings({
    petPosition: { x: Math.round(walkEngine.x), y: Math.round(walkEngine.y) }
  });
}

function togglePetVisibility() {
  if (!petWindow || petWindow.isDestroyed()) return;
  const nextVisible = !petWindow.isVisible();
  applySettingsPatch({ petVisible: nextVisible });
}

function sendPetBubble(payload) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet:bubble', payload);
  }
}

function broadcastDeadlinesChanged() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send('ddl:changed');
  }
}

function broadcastSettingsChanged(settings) {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send('settings:changed', settings);
  }
}

function syncAutoStart(enabled) {
  try {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({
        openAtLogin: Boolean(enabled),
        path: process.execPath,
        args: app.isPackaged ? [] : [path.resolve(__dirname, '../..')]
      });
    }
  } catch {
    // 忽略受限环境下的开机自启写入异常
  }
}

function openPanelWindow() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    if (panelWindow.isMinimized()) panelWindow.restore();
    panelWindow.show();
    panelWindow.focus();
    return;
  }

  panelWindow = new BrowserWindow({
    width: 760,
    height: 580,
    minWidth: 640,
    minHeight: 480,
    title: '哥伦比娅 DDL 桌面助手',
    frame: false,
    transparent: false,
    resizable: true,
    backgroundColor: '#fdf7fb',
    icon: path.join(__dirname, '../../assets/memes/期待.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  panelWindow.loadFile(path.join(__dirname, '../renderer/panel.html'));

  panelWindow.on('show', () => {
    broadcastSettingsChanged(store.getSettings());
    broadcastDeadlinesChanged();
  });

  panelWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      panelWindow.hide();
    }
  });

  panelWindow.on('closed', () => {
    panelWindow = null;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/memes/期待.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 24, height: 24 });
  tray = new Tray(icon);
  tray.setToolTip('哥伦比娅 DDL 桌面助手');

  const buildTrayMenu = () => {
    const settings = store.getSettings();
    const visible = petWindow && !petWindow.isDestroyed() ? petWindow.isVisible() : false;
    return Menu.buildFromTemplate([
      { label: '打开 DDL 管理面板', click: () => openPanelWindow() },
      { label: visible ? '隐藏哥伦比娅' : '显示哥伦比娅', click: () => togglePetVisibility() },
      { label: '召回哥伦比娅到桌面', click: () => recallPetToCenter() },
      { label: '立即冒泡测试', click: () => reminderScheduler && reminderScheduler.triggerTestBubble() },
      { type: 'separator' },
      {
        label: settings.paused ? '恢复行走' : '原地休息（暂停行走）',
        click: () => applySettingsPatch({ paused: !settings.paused })
      },
      {
        label: '勿扰模式（暂停自动冒泡）',
        type: 'checkbox',
        checked: Boolean(settings.dndMode),
        click: (item) => applySettingsPatch({ dndMode: item.checked })
      },
      { type: 'separator' },
      { label: '退出哥伦比娅助手', click: () => app.quit() }
    ]);
  };

  tray.on('click', () => openPanelWindow());
  tray.on('right-click', () => tray.popUpContextMenu(buildTrayMenu()));
}

function getScaledSize(scale) {
  const s = Math.min(1.6, Math.max(0.6, Number(scale) || 1.0));
  return {
    width: Math.round(BASE_PET_WIDTH * s),
    height: Math.round(BASE_PET_HEIGHT * s)
  };
}

function createPetWindow() {
  const settings = store.getSettings();
  const display = screen.getPrimaryDisplay();
  const { width, height } = getScaledSize(settings.scale);
  currentPetSize = { width, height };

  walkEngine = new WalkEngine({
    workArea: display.workArea,
    petWidth: width,
    petHeight: height
  });
  walkEngine.setMode('free');
  if (settings.petPosition && typeof settings.petPosition.x === 'number' && typeof settings.petPosition.y === 'number') {
    const pos = clampDragPosition(settings.petPosition.x, settings.petPosition.y, width, height, display.workArea);
    walkEngine.x = pos.x;
    walkEngine.y = pos.y;
  }

  petWindow = new BrowserWindow({
    width,
    height,
    minWidth: width,
    maxWidth: width,
    minHeight: height,
    maxHeight: height,
    x: Math.round(walkEngine.x),
    y: Math.round(walkEngine.y),
    show: settings.petVisible !== false,
    transparent: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  petWindow.setAlwaysOnTop(Boolean(settings.alwaysOnTop), 'floating');
  lastSentX = Math.round(walkEngine.x);
  lastSentY = Math.round(walkEngine.y);
  petWindow.loadFile(path.join(__dirname, '../renderer/pet.html'));

  petWindow.webContents.on('did-finish-load', () => {
    const cur = store.getSettings();
    const validAction = VALID_PET_ACTIONS.has(cur.petAction) ? cur.petAction : 'walk';
    if (validAction !== cur.petAction) {
      store.updateSettings({ petAction: validAction });
    }
    petWindow.webContents.send('pet:state', {
      action: validAction,
      motion: cur.petMotion || 'animated',
      scale: cur.scale || 1.0,
      facing: 'right'
    });
  });

  petWindow.on('blur', () => {
    dragOffset = null;
    if (walkEngine) walkEngine.setDragging(false);
  });

  petWindow.on('closed', () => {
    petWindow = null;
  });

  startWalkLoop();
}

function startWalkLoop() {
  if (walkTimer) {
    clearInterval(walkTimer);
    walkTimer = null;
  }
}

function showPetContextMenu() {
  const settings = store.getSettings();
  const menu = Menu.buildFromTemplate([
    {
      label: '打开 DDL 管理面板',
      click: () => openPanelWindow()
    },
    {
      label: '召回桌面中央',
      click: () => recallPetToCenter()
    },
    {
      label: '隐藏哥伦比娅（可从托盘恢复）',
      click: () => togglePetVisibility()
    },
    { type: 'separator' },
    {
      label: '行走模式',
      submenu: [
        {
          label: '任务栏上方巡逻',
          type: 'radio',
          checked: settings.walkMode === 'taskbar',
          click: () => applySettingsPatch({ walkMode: 'taskbar' })
        },
        {
          label: '全屏幕自由漫步',
          type: 'radio',
          checked: settings.walkMode === 'free',
          click: () => applySettingsPatch({ walkMode: 'free' })
        }
      ]
    },
    {
      label: settings.paused ? '恢复行走' : '原地休息（暂停行走）',
      click: () => applySettingsPatch({ paused: !settings.paused })
    },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: Boolean(settings.alwaysOnTop),
      click: (item) => applySettingsPatch({ alwaysOnTop: item.checked })
    },
    {
      label: '人物大小',
      submenu: [
        { label: '小 (0.8x)', type: 'radio', checked: settings.scale === 0.8, click: () => applySettingsPatch({ scale: 0.8 }) },
        { label: '标准 (1.0x)', type: 'radio', checked: settings.scale === 1.0, click: () => applySettingsPatch({ scale: 1.0 }) },
        { label: '大 (1.25x)', type: 'radio', checked: settings.scale === 1.25, click: () => applySettingsPatch({ scale: 1.25 }) }
      ]
    },
    { type: 'separator' },
    {
      label: '勿扰模式（暂停自动冒泡）',
      type: 'checkbox',
      checked: Boolean(settings.dndMode),
      click: (item) => applySettingsPatch({ dndMode: item.checked })
    },
    {
      label: '气泡提示音',
      type: 'checkbox',
      checked: Boolean(settings.soundEnabled),
      click: (item) => applySettingsPatch({ soundEnabled: item.checked })
    },
    {
      label: '立即冒泡测试',
      click: () => {
        if (reminderScheduler) {
          reminderScheduler.triggerTestBubble();
        }
      }
    },
    { type: 'separator' },
    {
      label: '退出哥伦比娅助手',
      click: () => app.quit()
    }
  ]);

  if (petWindow && !petWindow.isDestroyed()) {
    menu.popup({ window: petWindow });
  }
}

function applySettingsPatch(patch) {
  const sanitizedPatch = { ...patch };
  if (sanitizedPatch.bubbleIntervalMinutes !== undefined) {
    const mins = Math.round(Number(sanitizedPatch.bubbleIntervalMinutes));
    sanitizedPatch.bubbleIntervalMinutes = Number.isFinite(mins)
      ? Math.min(1440, Math.max(1, mins))
      : 15;
  }
  const next = store.updateSettings(sanitizedPatch);
  if ((patch.petAction !== undefined || patch.petMotion !== undefined) && petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet:state', {
      action: next.petAction || 'walk',
      motion: next.petMotion || 'animated',
      facing: 'right'
    });
  }
  if (walkEngine) {
    if (patch.scale !== undefined && petWindow && !petWindow.isDestroyed()) {
      const { width, height } = getScaledSize(next.scale);
      const prevWidth = currentPetSize.width;
      const prevHeight = currentPetSize.height;
      const curX = lastSentX !== null ? lastSentX : walkEngine.x;
      const curY = lastSentY !== null ? lastSentY : walkEngine.y;
      const display = screen.getDisplayNearestPoint({ x: Math.round(curX), y: Math.round(curY) });
      const anchorCenterX = curX + prevWidth / 2;
      const anchorBottomY = curY + prevHeight;

      currentPetSize = { width, height };
      walkEngine.workArea = { ...display.workArea };
      walkEngine.petWidth = width;
      walkEngine.petHeight = height;
      const pos = clampDragPosition(
        anchorCenterX - width / 2,
        anchorBottomY - height,
        width,
        height,
        display.workArea
      );
      walkEngine.x = pos.x;
      walkEngine.y = pos.y;

      petWindow.setResizable(true);
      petWindow.setMinimumSize(width, height);
      petWindow.setMaximumSize(width, height);
      petWindow.setBounds({
        x: pos.x,
        y: pos.y,
        width,
        height
      });
      petWindow.setResizable(false);
      petWindow.webContents.send('pet:state', {
        scale: next.scale
      });
      lastSentX = pos.x;
      lastSentY = pos.y;
      store.updateSettings({
        petPosition: { x: pos.x, y: pos.y }
      });
    }
  }
  if (patch.petVisible !== undefined && petWindow && !petWindow.isDestroyed()) {
    if (next.petVisible) {
      const curX = lastSentX !== null ? lastSentX : walkEngine.x;
      const curY = lastSentY !== null ? lastSentY : walkEngine.y;
      const display = screen.getDisplayNearestPoint({ x: Math.round(curX), y: Math.round(curY) });
      const pos = clampDragPosition(curX, curY, currentPetSize.width, currentPetSize.height, display.workArea);
      walkEngine.x = pos.x;
      walkEngine.y = pos.y;
      syncPetWindowPosition(pos.x, pos.y, true);
      petWindow.show();
    } else {
      petWindow.hide();
    }
  }
  if (patch.alwaysOnTop !== undefined && petWindow && !petWindow.isDestroyed()) {
    petWindow.setAlwaysOnTop(Boolean(next.alwaysOnTop), 'floating');
  }
  if (patch.autoStart !== undefined) {
    syncAutoStart(next.autoStart);
  }
  if ((patch.bubbleIntervalMinutes !== undefined || patch.dndMode === false) && reminderScheduler) {
    reminderScheduler.lastRandomBubbleAt = Date.now();
    reminderScheduler.tick(Date.now());
  }
  const latest = store.getSettings();
  broadcastSettingsChanged(latest);
  return latest;
}

function registerIpc() {
  ipcMain.on('pet:drag-start', (_e, offset) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (walkEngine) walkEngine.setDragging(true);
    if (offset && typeof offset.offsetX === 'number' && typeof offset.offsetY === 'number') {
      dragOffset = { x: offset.offsetX, y: offset.offsetY };
    } else {
      const cursor = screen.getCursorScreenPoint();
      const baseX = lastSentX !== null ? lastSentX : walkEngine.x;
      const baseY = lastSentY !== null ? lastSentY : walkEngine.y;
      dragOffset = { x: cursor.x - baseX, y: cursor.y - baseY };
    }
  });

  ipcMain.on('pet:drag-move', () => {
    updateDraggingPosition();
  });

  ipcMain.on('pet:drag-end', () => {
    dragOffset = null;
    if (walkEngine) {
      walkEngine.setDragging(false);
    }
    if (lastSentX !== null && lastSentY !== null) {
      store.updateSettings({
        petPosition: { x: lastSentX, y: lastSentY }
      });
    }
  });

  ipcMain.on('pet:ignore-mouse', (_e, { ignore, forward }) => {
    if (petWindow && !petWindow.isDestroyed()) {
      petWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: Boolean(forward) });
    }
  });

  ipcMain.on('pet:model-margins', (_e, margins) => {
    if (margins && typeof margins.left === 'number') {
      modelMargins = {
        left: Math.max(0, Math.round(margins.left)),
        top: Math.max(0, Math.round(margins.top)),
        right: Math.max(0, Math.round(margins.right)),
        bottom: Math.max(0, Math.round(margins.bottom))
      };
    }
  });

  ipcMain.on('pet:interact', () => {
    const settings = store.getSettings();
    sendPetBubble({
      text: getInteractQuote(),
      level: 'normal',
      tag: '哥伦比娅',
      meme: pickContextMeme('interact'),
      durationMs: 6500,
      playSound: Boolean(settings.soundEnabled && !settings.dndMode)
    });
  });

  ipcMain.on('pet:context-menu', () => {
    openPanelWindow();
  });

  ipcMain.on('pet:open-panel', () => {
    openPanelWindow();
  });

  ipcMain.handle('ddl:list', (_e, query = {}) => {
    return queryDeadlines(store.getDeadlines(), query);
  });

  ipcMain.handle('ddl:add', (_e, item) => {
    const created = store.addDeadline(item);
    broadcastDeadlinesChanged();
    return created;
  });

  ipcMain.handle('ddl:update', (_e, { id, patch }) => {
    const prev = store.getDeadlines().find((d) => d.id === id);
    const updated = store.updateDeadline(id, patch);
    broadcastDeadlinesChanged();
    if (prev && !prev.completed && updated && updated.completed) {
      const settings = store.getSettings();
      const congrats = getCompleteBubble(updated.title);
      sendPetBubble({
        text: congrats.text,
        level: 'normal',
        tag: '完成约定',
        meme: congrats.meme,
        durationMs: 7000,
        playSound: Boolean(settings.soundEnabled && !settings.dndMode)
      });
    }
    return updated;
  });

  ipcMain.handle('ddl:delete', (_e, id) => {
    const deleted = store.deleteDeadline(id);
    broadcastDeadlinesChanged();
    return deleted;
  });

  ipcMain.handle('ddl:clear-completed', () => {
    const removed = store.clearCompleted();
    broadcastDeadlinesChanged();
    return removed;
  });

  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('settings:update', (_e, patch) => applySettingsPatch(patch));

  ipcMain.on('bubble:test', () => {
    if (reminderScheduler) {
      reminderScheduler.triggerTestBubble();
    }
  });

  ipcMain.on('panel:close', () => {
    if (panelWindow && !panelWindow.isDestroyed()) {
      panelWindow.hide();
    }
  });
}

app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'columbina-data');
  store = new LocalStore(dataDir);
  syncAutoStart(store.getSettings().autoStart);
  registerIpc();
  createPetWindow();
  createTray();

  reminderScheduler = new ReminderScheduler({
    store,
    emitBubble: sendPetBubble
  });
  reminderScheduler.start(30000);

  screen.on('display-metrics-changed', () => {
    if (!walkEngine || !petWindow || petWindow.isDestroyed()) {
      return;
    }
    const display = screen.getPrimaryDisplay();
    const { width, height } = getScaledSize(store.getSettings().scale);
    walkEngine.updateBounds(display.workArea, width, height);
    petWindow.setPosition(Math.round(walkEngine.x), Math.round(walkEngine.y));
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (walkTimer) {
    clearInterval(walkTimer);
  }
  if (reminderScheduler) {
    reminderScheduler.stop();
  }
  app.quit();
});
