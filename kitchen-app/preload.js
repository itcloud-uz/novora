const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('oshxona', {
  connect: (address) => ipcRenderer.invoke('connect', address),
  typing: () => ipcRenderer.send('typing')
})
