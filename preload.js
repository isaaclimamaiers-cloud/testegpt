const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fox', {
  listVersions: () => ipcRenderer.invoke('versions:list'),
  installClient: version => ipcRenderer.invoke('versions:install-client', version),
  offlineLogin: username => ipcRenderer.invoke('account:offline', username),
  elyLogin: credentials => ipcRenderer.invoke('account:elyby', credentials),
  logout: () => ipcRenderer.invoke('account:logout'),
  launch: payload => ipcRenderer.invoke('game:launch', payload),
  openFolder: () => ipcRenderer.invoke('system:open-folder'),
  onLog: callback => ipcRenderer.on('game:log', (_e, value) => callback(value)),
  onProgress: callback => ipcRenderer.on('game:progress', (_e, value) => callback(value))
});
