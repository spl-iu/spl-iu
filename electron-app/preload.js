const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sortierplatz', {
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  listFolders: (rootPath) => ipcRenderer.invoke('folders:list', rootPath),
  createFolder: (parentPath, name) => ipcRenderer.invoke('folders:create', parentPath, name),
  saveFiles: (payload) => ipcRenderer.invoke('files:save', payload),
  moveFiles: (payload) => ipcRenderer.invoke('files:move', payload),
  openFolder: (target) => ipcRenderer.invoke('files:open-folder', target)
});
