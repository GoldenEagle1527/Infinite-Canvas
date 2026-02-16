import * as fs from 'fs/promises';
import * as path from 'path';
import { app } from 'electron';

// 类型定义（由于 electron 代码不能直接 import src/types，需要在此文件中重新定义或使用兼容方式）
// 注意：在 tsconfig.electron.json 中，src/types 可能不在编译范围内
// 所以需要在此文件中内联定义必要的类型

interface ProjectMetadata {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  path: string;
  thumbnail?: string;
  tags?: string[];
}

interface AppSettings {
  projectsDirectory: string;
  theme?: 'light' | 'dark' | 'system';
  autoSave?: boolean;
  autoSaveInterval?: number;
}

interface CreateProjectRequest {
  name: string;
  description: string;
}

/**
 * 获取默认项目目录
 */
export function getDefaultProjectsDirectory(): string {
  return path.join(app.getPath('documents'), 'InfiniteCanvasProjects');
}

/**
 * 获取设置文件路径
 */
export function getSettingsPath(projectsDir: string): string {
  return path.join(projectsDir, 'settings.json');
}

/**
 * 确保项目目录存在
 */
export async function ensureProjectsDirectory(projectsDir: string): Promise<void> {
  try {
    await fs.access(projectsDir);
  } catch {
    await fs.mkdir(projectsDir, { recursive: true });
  }
}

/**
 * 读取应用设置
 */
export async function loadSettings(): Promise<AppSettings> {
  const defaultDir = getDefaultProjectsDirectory();
  await ensureProjectsDirectory(defaultDir);
  
  const settingsPath = getSettingsPath(defaultDir);
  
  try {
    const content = await fs.readFile(settingsPath, 'utf-8');
    const settings = JSON.parse(content) as AppSettings;
    return settings;
  } catch {
    const defaultSettings: AppSettings = {
      projectsDirectory: defaultDir,
      theme: 'system',
      autoSave: true,
      autoSaveInterval: 30,
    };
    await saveSettings(defaultSettings);
    return defaultSettings;
  }
}

/**
 * 保存应用设置
 */
export async function saveSettings(settings: AppSettings): Promise<void> {
  // 设置文件始终保存在默认目录下（不随 projectsDirectory 变化）
  const defaultDir = getDefaultProjectsDirectory();
  await ensureProjectsDirectory(defaultDir);
  const settingsPath = getSettingsPath(defaultDir);
  await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
}

/**
 * 获取项目列表
 */
export async function listProjects(projectsDir: string): Promise<ProjectMetadata[]> {
  await ensureProjectsDirectory(projectsDir);
  
  const entries = await fs.readdir(projectsDir, { withFileTypes: true });
  const projects: ProjectMetadata[] = [];
  
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!/^\d+$/.test(entry.name)) continue;
    
    const projectPath = path.join(projectsDir, entry.name);
    const metadataPath = path.join(projectPath, 'project.json');
    
    try {
      const content = await fs.readFile(metadataPath, 'utf-8');
      const metadata = JSON.parse(content) as ProjectMetadata;
      projects.push(metadata);
    } catch (error) {
      console.warn(`Failed to load project metadata: ${projectPath}`, error);
    }
  }
  
  projects.sort((a, b) => 
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  
  return projects;
}

/**
 * 创建新项目
 */
export async function createProject(
  projectsDir: string,
  request: CreateProjectRequest
): Promise<ProjectMetadata> {
  await ensureProjectsDirectory(projectsDir);
  
  const projectId = Date.now().toString();
  const projectPath = path.join(projectsDir, projectId);
  
  await fs.mkdir(projectPath, { recursive: true });
  
  const now = new Date().toISOString();
  const metadata: ProjectMetadata = {
    id: projectId,
    name: request.name,
    description: request.description,
    createdAt: now,
    updatedAt: now,
    path: projectPath,
  };
  
  const metadataPath = path.join(projectPath, 'project.json');
  await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
  
  const emptyFlow = {
    version: '1.0.0',
    nodes: [],
    edges: [],
    globalVariables: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    metadata: {
      name: request.name,
      createdAt: now,
      updatedAt: now,
    },
    project: {
      id: projectId,
      name: request.name,
      description: request.description,
    },
  };
  
  const flowPath = path.join(projectPath, 'flow.icflow');
  await fs.writeFile(flowPath, JSON.stringify(emptyFlow, null, 2), 'utf-8');
  
  return metadata;
}

/**
 * 读取项目的 flow 文件
 */
export async function readProjectFlow(projectsDir: string, projectId: string): Promise<string> {
  const projectPath = path.join(projectsDir, projectId);
  const flowPath = path.join(projectPath, 'flow.icflow');
  return await fs.readFile(flowPath, 'utf-8');
}

/**
 * 保存项目的 flow 文件
 */
export async function saveProjectFlow(
  projectsDir: string,
  projectId: string,
  flowData: string
): Promise<void> {
  const projectPath = path.join(projectsDir, projectId);
  const flowPath = path.join(projectPath, 'flow.icflow');
  const metadataPath = path.join(projectPath, 'project.json');
  
  await fs.writeFile(flowPath, flowData, 'utf-8');
  
  try {
    const content = await fs.readFile(metadataPath, 'utf-8');
    const metadata = JSON.parse(content) as ProjectMetadata;
    metadata.updatedAt = new Date().toISOString();
    await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
  } catch (error) {
    console.warn('Failed to update project metadata timestamp', error);
  }
}

/**
 * 删除项目
 */
export async function deleteProject(projectsDir: string, projectId: string): Promise<void> {
  const projectPath = path.join(projectsDir, projectId);
  await fs.rm(projectPath, { recursive: true, force: true });
}

/**
 * 更新项目元数据
 */
export async function updateProjectMetadata(
  projectsDir: string,
  projectId: string,
  updates: Partial<ProjectMetadata>
): Promise<void> {
  const projectPath = path.join(projectsDir, projectId);
  const metadataPath = path.join(projectPath, 'project.json');
  
  const content = await fs.readFile(metadataPath, 'utf-8');
  const metadata = JSON.parse(content) as ProjectMetadata;
  
  const updatedMetadata: ProjectMetadata = {
    ...metadata,
    ...updates,
    id: metadata.id,
    path: metadata.path,
    updatedAt: new Date().toISOString(),
  };
  
  await fs.writeFile(metadataPath, JSON.stringify(updatedMetadata, null, 2), 'utf-8');
}

/**
 * 读取项目的参数缓存文件
 */
export async function readParamsCache(projectsDir: string, projectId: string): Promise<string | null> {
  const projectPath = path.join(projectsDir, projectId);
  const cachePath = path.join(projectPath, 'params-cache.json');
  
  try {
    return await fs.readFile(cachePath, 'utf-8');
  } catch {
    // 缓存文件不存在或读取失败，返回 null
    return null;
  }
}

/**
 * 保存项目的参数缓存文件
 */
export async function saveParamsCache(
  projectsDir: string,
  projectId: string,
  cacheData: string
): Promise<void> {
  const projectPath = path.join(projectsDir, projectId);
  const cachePath = path.join(projectPath, 'params-cache.json');
  
  await fs.writeFile(cachePath, cacheData, 'utf-8');
}
