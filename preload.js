const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getFlows: () => ipcRenderer.invoke('flows:get'),
  saveFlows: (flows) => ipcRenderer.invoke('flows:save', flows),
  getFolders: () => ipcRenderer.invoke('folders:get'),
  saveFolders: (folders) => ipcRenderer.invoke('folders:save', folders),
  runFlow: (id) => ipcRenderer.invoke('flow:run', id),
  pauseFlow: (id, pause) => ipcRenderer.invoke('flow:pause', id, pause),
  stopFlow: (id) => ipcRenderer.invoke('flow:stop', id),
  getRunStates: () => ipcRenderer.invoke('flow:states'),
  onRunState: (cb) => ipcRenderer.on('run:state', (_, s) => cb(s)),
  waGet: () => ipcRenderer.invoke('wa:get'),
  waConnect: () => ipcRenderer.invoke('wa:connect'),
  waDisconnect: (logout) => ipcRenderer.invoke('wa:disconnect', logout),
  waConfig: (c) => ipcRenderer.invoke('wa:config', c),
  onWaState: (cb) => ipcRenderer.on('wa:state', (_, s) => cb(s)),
  getAutostart: () => ipcRenderer.invoke('auto:get'),
  setAutostart: (v) => ipcRenderer.invoke('auto:set', v),
  recStart: (opts) => ipcRenderer.invoke('rec:start', opts),
  recStop: () => ipcRenderer.invoke('rec:stop'),
  exportFlow: (flow) => ipcRenderer.invoke('flow:export', flow),
  importFlow: () => ipcRenderer.invoke('flow:import'),
  onRecDone: (cb) => ipcRenderer.on('rec:done', (_, s) => cb(s)),
  onLog: (cb) => ipcRenderer.on('log', (_, m) => cb(m))
});