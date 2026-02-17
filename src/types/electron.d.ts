import type { ProjectMetadata, AppSettings, ProjectListResponse, CreateProjectRequest } from './project';
import type { WorkflowVersion } from './node';

export interface ElectronAPI {
  saveFlow: (data: string) => Promise<string | null>;
  loadFlow: () => Promise<string | null>;
  onThemeChanged: (callback: (theme: 'light' | 'dark') => void) => void;
  getSystemTheme: () => Promise<'light' | 'dark'>;
  onMenuCommand: (callback: (command: string) => void) => () => void;

  // 项目管理 API
  listProjects?: () => Promise<ProjectListResponse>;
  createProject?: (request: CreateProjectRequest) => Promise<ProjectMetadata>;
  openProject?: (projectId: string) => Promise<string>;
  saveProject?: (projectId: string, flowData: string) => Promise<boolean>;
  deleteProject?: (projectId: string) => Promise<boolean>;
  updateProjectMetadata?: (projectId: string, metadata: Partial<ProjectMetadata>) => Promise<boolean>;

  // 设置 API
  getSettings?: () => Promise<AppSettings>;
  updateSettings?: (settings: Partial<AppSettings>) => Promise<boolean>;
  selectDirectory?: () => Promise<string | null>;

  // 参数缓存 API
  readParamsCache?: (projectId: string) => Promise<string | null>;
  saveParamsCache?: (projectId: string, cacheData: string) => Promise<boolean>;

  // 版本控制 API
  listVersions?: (projectId: string) => Promise<WorkflowVersion[]>;
  publishVersion?: (projectId: string, description: string, snapshotJson: string) => Promise<WorkflowVersion>;
  readVersion?: (projectId: string, versionId: string) => Promise<WorkflowVersion>;
  deleteVersion?: (projectId: string, versionId: string) => Promise<boolean>;

  // 执行 API
  startExecution: (payload: any) => Promise<{ success: boolean }>;
  stopExecution: () => Promise<{ success: boolean }>;
  onExecutionMessage: (callback: (msg: any) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
