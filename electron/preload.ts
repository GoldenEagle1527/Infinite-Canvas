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
  
  // 项目管理 API
  listProjects: () => ipcRenderer.invoke('projects:list'),
  createProject: (request: { name: string; description: string }) => ipcRenderer.invoke('projects:create', request),
  openProject: (projectId: string) => ipcRenderer.invoke('projects:open', projectId),
  saveProject: (projectId: string, flowData: string) => ipcRenderer.invoke('projects:save', projectId, flowData),
  deleteProject: (projectId: string) => ipcRenderer.invoke('projects:delete', projectId),
  updateProjectMetadata: (projectId: string, metadata: any) => ipcRenderer.invoke('projects:update-metadata', projectId, metadata),
  
  // 设置 API
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings: any) => ipcRenderer.invoke('settings:update', settings),
  selectDirectory: () => ipcRenderer.invoke('dialog:select-directory'),
  
  // 参数缓存 API
  readParamsCache: (projectId: string) => ipcRenderer.invoke('params-cache:read', projectId),
  saveParamsCache: (projectId: string, cacheData: string) => ipcRenderer.invoke('params-cache:save', projectId, cacheData),
});
