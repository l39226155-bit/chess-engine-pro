'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chessmaster', {
  appInfo: () => ipcRenderer.invoke('app:info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  engine: {
    start: (profile) => ipcRenderer.invoke('engine:start', profile),
    command: (command) => ipcRenderer.send('engine:command', command),
    profiles: () => ipcRenderer.invoke('engine:profiles'),
    redownload: (profile) => ipcRenderer.invoke('engine:redownload', profile),
    onLine: (callback) => {
      const listener = (_event, line) => callback(line);
      ipcRenderer.on('engine:line', listener);
      return () => ipcRenderer.removeListener('engine:line', listener);
    },
    onStatus: (callback) => {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('engine:status', listener);
      return () => ipcRenderer.removeListener('engine:status', listener);
    },
    onDownloadProgress: (callback) => {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('engine:download-progress', listener);
      return () => ipcRenderer.removeListener('engine:download-progress', listener);
    }
  },
  window: {
    toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
    isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
    toggleDevTools: () => ipcRenderer.invoke('window:toggle-devtools')
  },
  smokeResult: (result) => ipcRenderer.send('smoke:result', result)
});
