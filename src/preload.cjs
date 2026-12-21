const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('downloads', {
  list: () => ipcRenderer.invoke('downloads:list'),
  add: (url, directory) => ipcRenderer.invoke('downloads:add', url, directory),
  pause: (id) => ipcRenderer.invoke('downloads:pause', id),
  resume: (id) => ipcRenderer.invoke('downloads:resume', id),
  cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
  remove: (id) => ipcRenderer.invoke('downloads:remove', id),
  chooseDirectory: () => ipcRenderer.invoke('downloads:choose-directory'),
  showFile: (id) => ipcRenderer.invoke('downloads:show-file', id),
  onChange: (callback) => {
    const listener = (_event, job) => callback(job);
    ipcRenderer.on('downloads:changed', listener);
    return () => ipcRenderer.removeListener('downloads:changed', listener);
  }
});
