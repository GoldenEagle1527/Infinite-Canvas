import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  saveFlow: (data: string) => ipcRenderer.invoke('save-flow', data),
  loadFlow: () => ipcRenderer.invoke('load-flow'),
  getSystemTheme: () => ipcRenderer.invoke('get-system-theme'),
  onThemeChanged: (callback: (theme: 'light' | 'dark') => void) => {
    ipcRenderer.on('theme-changed', (_event, theme) => callback(theme));
  },
  onMenuCommand: (callback: (command: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, command: string) =>
      callback(command);
    ipcRenderer.on('menu-command', handler);
    return () => {
      ipcRenderer.removeListener('menu-command', handler);
    };
  },
});
