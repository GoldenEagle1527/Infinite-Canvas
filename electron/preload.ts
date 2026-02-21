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
  
  // 版本控制 API
  listVersions: (projectId: string) => ipcRenderer.invoke('versions:list', projectId),
  publishVersion: (projectId: string, description: string, snapshotJson: string) => ipcRenderer.invoke('versions:publish', projectId, description, snapshotJson),
  publishVersionWithCompile: (projectId: string, description: string, snapshotJson: string, compilePayload: any) => ipcRenderer.invoke('versions:publish-with-compile', projectId, description, snapshotJson, compilePayload),
  readVersion: (projectId: string, versionId: string) => ipcRenderer.invoke('versions:read', projectId, versionId),
  deleteVersion: (projectId: string, versionId: string) => ipcRenderer.invoke('versions:delete', projectId, versionId),
  
  // 执行节点 API
  listProjectsWithVersions: () => ipcRenderer.invoke('versions:list-all-with-projects'),
  listProjectsWithVersionsFast: () => ipcRenderer.invoke('versions:list-all-with-projects-fast'),
  getVersionCompiledPath: (projectId: string, versionId: string) => ipcRenderer.invoke('versions:get-compiled-path', projectId, versionId),
  
  // 执行 API
  startExecution: (payload: { jsCode: string; threadId: string }) => ipcRenderer.invoke('execution:start', payload),
  compileAndRun: (payload: any) => ipcRenderer.invoke('execution:compile-and-run', payload),
  compileOnly: (payload: any) => ipcRenderer.invoke('execution:compile-only', payload),
  compileStandalone: (payload: any) => ipcRenderer.invoke('execution:compile-standalone', payload),
  stopExecution: () => ipcRenderer.invoke('execution:stop'),
  onExecutionMessage: (callback: (msg: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, msg: any) => callback(msg);
    ipcRenderer.on('execution:message', handler);
    return () => {
      ipcRenderer.removeListener('execution:message', handler);
    };
  },
  
  // 系统信息 API
  getLocalIP: () => ipcRenderer.invoke('system:get-local-ip'),
  
  // Dashboard API
  dashboardGetRunning: () => ipcRenderer.invoke('dashboard:get-running'),
  dashboardGetHistory: (params: { versionId?: string; projectId?: string; status?: string; limit?: number; offset?: number }) =>
    ipcRenderer.invoke('dashboard:get-history', params),
  dashboardGetRecord: (id: string) => ipcRenderer.invoke('dashboard:get-record', id),
  dashboardGetLogTail: (params: { id: string; bytes?: number }) =>
    ipcRenderer.invoke('dashboard:get-log-tail', params),
  dashboardGetFullLog: (id: string) => ipcRenderer.invoke('dashboard:get-full-log', { id }),
  dashboardCancelExecution: (id: string) => ipcRenderer.invoke('dashboard:cancel-execution', id),
  dashboardGetStats: () => ipcRenderer.invoke('dashboard:get-stats'),
  dashboardGetModules: () => ipcRenderer.invoke('dashboard:get-modules'),
  onDashboardUpdate: (callback: (data: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => callback(data);
    ipcRenderer.on('dashboard:execution-update', handler);
    return () => {
      ipcRenderer.removeListener('dashboard:execution-update', handler);
    };
  },
});
