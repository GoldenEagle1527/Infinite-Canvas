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

  // 版本控制 API（新架构：publishVersion 只需 projectId + description）
  listVersions?: (projectId: string) => Promise<WorkflowVersion[]>;
  publishVersion?: (projectId: string, description: string) => Promise<WorkflowVersion>;
  readVersion?: (projectId: string, versionId: string) => Promise<WorkflowVersion>;
  deleteVersion?: (projectId: string, versionId: string) => Promise<boolean>;

  // 项目文件 API
  readJsFile?: (projectId: string) => Promise<string | null>;
  writeJsFile?: (projectId: string, content: string) => Promise<boolean>;

  // 执行 API（新架构）
  startExecution: (payload: {
    jsCode: string;
    threadId: string;
    inputParams?: Record<string, any>;
  }) => Promise<{ success: boolean; error?: string }>;
  stopExecution: () => Promise<{ success: boolean }>;
  onExecutionMessage: (callback: (msg: any) => void) => () => void;

  // 执行节点 API
  listProjectsWithVersionsFast?: () => Promise<Array<{
    project: { id: string; name: string; description: string; path: string };
    versions: Array<{
      id: string;
      projectId: string;
      versionNumber: number;
      description: string;
      publishedAt: string;
      compiledPath: string | null;
      inputSchemaMeta: Array<{
        name: string;
        type: string;
        description?: string;
        defaultValue?: string;
        required?: boolean;
      }>;
      outputSchemaMeta: Array<{
        name: string;
        type: string;
        description?: string;
        defaultValue?: string;
      }>;
    }>;
  }>>;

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
  
  // 获取 API 服务器端口（供 WebSocket 连接使用）
  getApiPort?: () => Promise<number>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
