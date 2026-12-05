const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  // 桌宠拖拽与交互
  dragStart: (offset) => ipcRenderer.send('pet:drag-start', offset),
  dragMove: () => ipcRenderer.send('pet:drag-move'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  setIgnoreMouse: (ignore, forward = false) => ipcRenderer.send('pet:ignore-mouse', { ignore, forward }),
  updateModelMargins: (margins) => ipcRenderer.send('pet:model-margins', margins),
  interact: () => ipcRenderer.send('pet:interact'),
  openPanel: () => ipcRenderer.send('pet:open-panel'),
  showContextMenu: () => ipcRenderer.send('pet:context-menu'),

  // 监听主进程状态推送
  onStateChange: (cb) => ipcRenderer.on('pet:state', (_e, payload) => cb(payload)),
  onBubble: (cb) => ipcRenderer.on('pet:bubble', (_e, payload) => cb(payload)),
  onSettings: (cb) => ipcRenderer.on('pet:settings', (_e, payload) => cb(payload))
});

contextBridge.exposeInMainWorld('panelAPI', {
  getDeadlines: (query) => ipcRenderer.invoke('ddl:list', query),
  addDeadline: (item) => ipcRenderer.invoke('ddl:add', item),
  updateDeadline: (id, patch) => ipcRenderer.invoke('ddl:update', { id, patch }),
  deleteDeadline: (id) => ipcRenderer.invoke('ddl:delete', id),
  clearCompleted: () => ipcRenderer.invoke('ddl:clear-completed'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  triggerTestBubble: () => ipcRenderer.send('bubble:test'),
  closePanel: () => ipcRenderer.send('panel:close'),
  onDeadlinesChanged: (cb) => ipcRenderer.on('ddl:changed', (_e, payload) => cb(payload)),
  onSettingsChanged: (cb) => ipcRenderer.on('settings:changed', (_e, payload) => cb(payload))
});
