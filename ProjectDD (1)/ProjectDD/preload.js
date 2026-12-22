const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (c) => ipcRenderer.invoke('save-config', c),
  pickVolume: () => ipcRenderer.invoke('pick-volume'),
  sync: (c) => ipcRenderer.invoke('sync', c),
  connectDrive: () => ipcRenderer.invoke('connect-drive'),
  checkRclone: () => ipcRenderer.invoke('check-rclone'),
  driveStatus: () => ipcRenderer.invoke('drive-status'),
  listFolders: () => ipcRenderer.invoke('list-folders'),
  setStartup: (on) => ipcRenderer.invoke('set-startup', on),
  openLink: (u) => ipcRenderer.invoke('open-link', u),
  onLog: (fn) => ipcRenderer.on('log', (_, m) => fn(m)),
});
