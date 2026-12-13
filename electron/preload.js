'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('margin', {
  info: () => ipcRenderer.invoke('app:info'),

  articles: {
    list: () => ipcRenderer.invoke('articles:list'),
    get: (id) => ipcRenderer.invoke('articles:get', id),
    create: (payload) => ipcRenderer.invoke('articles:create', payload),
    update: (id, patch) => ipcRenderer.invoke('articles:update', { id, patch }),
    remove: (id) => ipcRenderer.invoke('articles:delete', id),
  },

  favorites: {
    list: () => ipcRenderer.invoke('favorites:list'),
    add: (fav) => ipcRenderer.invoke('favorites:add', fav),
    remove: (id) => ipcRenderer.invoke('favorites:remove', id),
    update: (id, patch) => ipcRenderer.invoke('favorites:update', { id, patch }),
    export: (format) => ipcRenderer.invoke('favorites:export', { format }),
  },

  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
  },

  translate: (payload) => ipcRenderer.invoke('translate:text', payload),
  aiExplain: (payload) => ipcRenderer.invoke('translate:ai', payload),
  clearCache: () => ipcRenderer.invoke('translate:clearCache'),

  importFiles: () => ipcRenderer.invoke('import:pick'),
  readDropped: (paths) => ipcRenderer.invoke('import:read', paths),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  exportFavorites: (format) => ipcRenderer.invoke('favorites:export', { format }),
  pdfData: (id) => ipcRenderer.invoke('pdf:data', id),
  pdfAsset: (payload) => ipcRenderer.invoke('pdf:asset', payload),
  ocrPage: (payload) => ipcRenderer.invoke('ocr:page', payload),
  openBackup: () => ipcRenderer.invoke('backup:open'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  restoreBackup: () => ipcRenderer.invoke('backup:restore'),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),

  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
    close: () => ipcRenderer.invoke('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    onMaximized: (cb) => {
      const handler = (_e, value) => cb(value);
      ipcRenderer.on('win:maximized', handler);
      return () => ipcRenderer.removeListener('win:maximized', handler);
    },
  },
});
