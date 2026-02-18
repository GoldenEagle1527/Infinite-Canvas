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
  publishVersionWithCompile?: (
    projectId: string,
    description: string,
    snapshotJson: string,
    compilePayload: {
      startNodeId: string;
      nodes: any[];
      edges: any[];
      envVars: Record<string, any>;
      threadVars: Record<string, any>;
      threadOutVars: Record<string, any>;
    }
  ) => Promise<{
    success: boolean;
    version?: WorkflowVersion;
    errors?: Array<{ nodeId: string; nodeName: string; message: string; line?: number; column?: number }>;
  }>;
  readVersion?: (projectId: string, versionId: string) => Promise<WorkflowVersion>;
  deleteVersion?: (projectId: string, versionId: string) => Promise<boolean>;

  // 执行节点 API
  listProjectsWithVersions?: () => Promise<Array<{
    project: { id: string; name: string; description: string; path: string };
    versions: Array<{
      id: string;
      projectId: string;
      versionNumber: number;
      description: string;
      publishedAt: string;
      snapshot: {
        nodes: any[];
        edges: any[];
        environmentVariables: any[];
      };
    }>;
  }>>;
  listProjectsWithVersionsFast?: () => Promise<Array<{
    project: { id: string; name: string; description: string; path: string };
    versions: Array<{
      id: string;
      projectId: string;
      versionNumber: number;
      description: string;
      publishedAt: string;
      compiledPath: string | null;
      threadVarsMeta: Array<{
        name: string;
        type: string;
        defaultValue: string;
        description?: string;
      }>;
      threadOutVarsMeta: Array<{
        name: string;
        type: string;
        defaultValue: string;
        description?: string;
      }>;
    }>;
  }>>;
  getVersionCompiledPath?: (projectId: string, versionId: string) => Promise<string | null>;

  // 执行 API
  compileAndRun: (payload: {
    threads: Array<{
      threadId: string;
      startNodeId: string;
      startNodeName: string;
      nodes: any[];
      edges: any[];
      envVars: Record<string, any>;
      threadVars: Record<string, any>;
      threadOutVars: Record<string, any>;
    }>
  }) => Promise<{ success: boolean }>;
  compileOnly: (payload: {
    startNodeId: string;
    nodes: any[];
    edges: any[];
    envVars: Record<string, any>;
    threadVars: Record<string, any>;
    threadOutVars: Record<string, any>;
  }) => Promise<{
    success: boolean;
    jsCode?: string;
    errors?: Array<{ nodeId: string; nodeName: string; message: string; line?: number; column?: number }>;
    contentHash?: string;
  }>;
  compileStandalone: (payload: {
    startNodeId: string;
    nodes: any[];
    edges: any[];
    envVars: Record<string, any>;
    threadVars: Record<string, any>;
    threadOutVars: Record<string, any>;
    projectPath: string;
  }) => Promise<{
    success: boolean;
    filePath?: string;
    errors?: Array<{ nodeId: string; nodeName: string; message: string; line?: number; column?: number }>;
    contentHash?: string;
  }>;
  stopExecution: () => Promise<{ success: boolean }>;
  onExecutionMessage: (callback: (msg: any) => void) => () => void;

  // 系统信息 API
  getLocalIP?: () => Promise<string>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
