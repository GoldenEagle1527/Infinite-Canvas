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

/**
 * 工作流版本类型定义（与前端保持一致）
 */
interface WorkflowVersion {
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
}

/**
 * 确保项目的 versions 目录存在
 */
async function ensureVersionsDirectory(projectsDir: string, projectId: string): Promise<string> {
  const versionsPath = path.join(projectsDir, projectId, 'versions');
  try {
    await fs.access(versionsPath);
  } catch {
    await fs.mkdir(versionsPath, { recursive: true });
  }
  return versionsPath;
}

/**
 * 生成版本 ID
 */
function generateVersionId(projectId: string, versionNumber: number): string {
  return `wf-${projectId}-v${versionNumber}`;
}

/**
 * 获取下一个版本号
 */
export async function getNextVersionNumber(
  projectsDir: string,
  projectId: string
): Promise<number> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  
  try {
    const files = await fs.readdir(versionsPath);
    const versionFiles = files.filter(f => f.startsWith(`wf-${projectId}-v`) && f.endsWith('.json'));
    
    if (versionFiles.length === 0) {
      return 1;
    }
    
    const versionNumbers = versionFiles.map(f => {
      const match = f.match(/v(\d+)\.json$/);
      return match ? parseInt(match[1], 10) : 0;
    });
    
    return Math.max(...versionNumbers) + 1;
  } catch {
    return 1;
  }
}

/**
 * 获取项目的版本列表
 */
export async function listVersions(
  projectsDir: string,
  projectId: string
): Promise<WorkflowVersion[]> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  
  try {
    const files = await fs.readdir(versionsPath);
    const versionFiles = files.filter(f => f.startsWith(`wf-${projectId}-v`) && f.endsWith('.json'));
    
    const versions: WorkflowVersion[] = [];
    
    for (const file of versionFiles) {
      try {
        const filePath = path.join(versionsPath, file);
        const content = await fs.readFile(filePath, 'utf-8');
        const version = JSON.parse(content) as WorkflowVersion;
        versions.push(version);
      } catch (error) {
        console.warn(`Failed to load version file: ${file}`, error);
      }
    }
    
    // 按发布时间降序排序
    versions.sort((a, b) =>
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );
    
    return versions;
  } catch (error) {
    console.error('Failed to list versions:', error);
    return [];
  }
}

/**
 * 保存新版本（不包含编译）
 */
export async function saveVersion(
  projectsDir: string,
  projectId: string,
  description: string,
  snapshot: { nodes: any[]; edges: any[]; environmentVariables: any[] }
): Promise<WorkflowVersion> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const versionNumber = await getNextVersionNumber(projectsDir, projectId);
  const versionId = generateVersionId(projectId, versionNumber);
  
  const version: WorkflowVersion = {
    id: versionId,
    projectId,
    versionNumber,
    description,
    publishedAt: new Date().toISOString(),
    snapshot,
  };
  
  const versionFilePath = path.join(versionsPath, `${versionId}.json`);
  await fs.writeFile(versionFilePath, JSON.stringify(version, null, 2), 'utf-8');
  
  return version;
}

/**
 * 保存编译后的JS代码到版本目录
 */
export async function saveVersionCompiledCode(
  projectsDir: string,
  projectId: string,
  versionId: string,
  jsCode: string
): Promise<void> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const jsFilePath = path.join(versionsPath, `${versionId}.js`);
  
  await fs.writeFile(jsFilePath, jsCode, 'utf-8');
}

/**
 * 保存新版本并编译
 * 将版本快照保存为JSON，同时编译画布并保存JS文件
 */
export async function saveVersionWithCompile(
  projectsDir: string,
  projectId: string,
  description: string,
  snapshot: { nodes: any[]; edges: any[]; environmentVariables: any[] },
  jsCode: string
): Promise<WorkflowVersion> {
  // 1. 保存版本元数据和快照
  const version = await saveVersion(projectsDir, projectId, description, snapshot);
  
  // 2. 保存编译后的JS代码
  await saveVersionCompiledCode(projectsDir, projectId, version.id, jsCode);
  
  return version;
}

/**
 * 读取指定版本
 */
export async function readVersion(
  projectsDir: string,
  projectId: string,
  versionId: string
): Promise<WorkflowVersion> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const versionFilePath = path.join(versionsPath, `${versionId}.json`);
  
  const content = await fs.readFile(versionFilePath, 'utf-8');
  return JSON.parse(content) as WorkflowVersion;
}

/**
 * 删除指定版本
 */
export async function deleteVersion(
  projectsDir: string,
  projectId: string,
  versionId: string
): Promise<void> {
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const versionFilePath = path.join(versionsPath, `${versionId}.json`);
  
  await fs.unlink(versionFilePath);
}
