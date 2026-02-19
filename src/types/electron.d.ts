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

  // Dashboard API
  dashboardGetRunning?: () => Promise<Array<{
    id: string;
    versionId: string;
    projectId: string;
    projectName: string;
    versionNumber: number;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    durationMs: number | null;
    inputParams: any;
    outputResult: any;
    errorMessage: string | null;
    logFilePath: string;
    logTail: string;
    callerIp: string;
  }>>;
  dashboardGetHistory?: (params: {
    versionId?: string;
    projectId?: string;
    status?: string;
    dateStr?: string;  // 指定日期，格式 YYYY-MM-DD
    limit?: number;
    offset?: number;
  }) => Promise<{
    records: Array<{
      id: string;
      version_id: string;
      project_id: string;
      project_name: string;
      version_number: number;
      status: string;
      started_at: string;
      finished_at: string | null;
      duration_ms: number | null;
      input_params: string | null;
      output_result: string | null;
      error_message: string | null;
      log_file_path: string | null;
      caller_ip: string | null;
    }>;
    total: number;
  }>;
  dashboardGetRecord?: (id: string) => Promise<any>;
  dashboardGetLogTail?: (params: { id: string; bytes?: number }) => Promise<string>;
  dashboardGetFullLog?: (id: string) => Promise<string>;
  dashboardCancelExecution?: (id: string) => Promise<{ success: boolean }>;
  dashboardGetStats?: () => Promise<{
    total: number;
    running: number;
    completed: number;
    error: number;
    cancelled: number;
    byVersion: Array<{
      versionId: string;
      projectName: string;
      versionNumber: number;
      count: number;
      running: number;
    }>;
  }>;
  dashboardGetModules?: () => Promise<Array<{
    versionId: string;
    projectId: string;
    projectName: string;
    versionNumber: number;
  }>>;
  dashboardGetDates?: () => Promise<string[]>;  // 返回可用的日期列表，格式 YYYY-MM-DD
  onDashboardUpdate?: (callback: (data: any) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
