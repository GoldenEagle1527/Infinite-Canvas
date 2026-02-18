/**
 * 项目元数据
 */
export interface ProjectMetadata {
  /** 项目唯一ID（时间戳字符串） */
  id: string;
  /** 项目名称 */
  name: string;
  /** 项目描述 */
  description: string;
  /** 创建时间 ISO 字符串 */
  createdAt: string;
  /** 最后修改时间 ISO 字符串 */
  updatedAt: string;
  /** 项目文件夹绝对路径 */
  path: string;
  /** 缩略图数据（可选，base64） */
  thumbnail?: string;
  /** 项目标签 */
  tags?: string[];
}

/**
 * 应用全局设置
 */
export interface AppSettings {
  /** 项目存储根目录路径 */
  projectsDirectory: string;
  /** 主题设置 */
  theme?: 'light' | 'dark' | 'system';
  /** 是否自动保存 */
  autoSave?: boolean;
  /** 自动保存间隔（秒） */
  autoSaveInterval?: number;
  /** HTTP API 服务器端口 */
  apiPort?: number;
  /** 是否启用 HTTP API 服务器 */
  apiEnabled?: boolean;
}

/**
 * 项目列表响应
 */
export interface ProjectListResponse {
  /** 项目列表 */
  projects: ProjectMetadata[];
  /** 应用设置 */
  settings: AppSettings;
}

/**
 * 创建项目请求
 */
export interface CreateProjectRequest {
  name: string;
  description: string;
}
