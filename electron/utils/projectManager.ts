import * as fs from 'fs/promises';
import * as path from 'path';
import { app } from 'electron';
import * as versionRepo from '../db/versionRepository';
import { getDatabase } from '../db/database';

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
  apiPort?: number;
  apiEnabled?: boolean;
}

interface CreateProjectRequest {
  name: string;
  description: string;
}

/**
 * 验证项目 ID 格式（只允许数字）
 * 防止路径遍历攻击
 */
export function validateProjectId(projectId: string): boolean {
  return /^\d+$/.test(projectId);
}

/**
 * 验证版本 ID 格式
 */
export function validateVersionId(versionId: string): boolean {
  return /^wf-\d+-v\d+$/.test(versionId);
}

/**
 * 生成初始 flow.js 文件内容
 * 包含完整的运行时 API 和默认 event-start 节点
 *
 * 注意：此模板需要与 src/utils/runtimeTemplate.ts 中的运行时 API 保持一致
 */
function generateInitialFlowJs(): string {
  const separator = '═'.repeat(67);
  
  return `#!/usr/bin/env node
"use strict";

// ${separator}
// 变量池
// ${separator}

const vars = new Map([]);

// ${separator}
// 运行时 API
// ${separator}

// ==================== Runtime API ====================
// 这些函数提供执行控制、日志和节点生命周期管理功能

// 停止信号标志
let __stopped__ = false;

// 当前节点上下文（用于 console 日志追踪）
let __currentNodeId__ = null;
let __currentNodeName__ = "";

/**
 * 检查是否收到停止信号
 * 如果已停止，抛出错误以中断执行
 */
function __checkStopped__() {
  if (__stopped__) {
    throw new Error("Execution stopped by user");
  }
}

/**
 * 更新当前节点上下文
 * 用于追踪 console 日志来源
 * @param {string|null} id - 节点 ID
 * @param {string} name - 节点名称
 */
function __updateConsoleContext__(id, name) {
  __currentNodeId__ = id;
  __currentNodeName__ = name || "";
}

/**
 * 节点开始执行 hook
 * 在 IDE 内执行时，外部可注入 __onNodeStart__ 函数
 * @param {string} id - 节点 ID
 * @param {string} label - 节点标签
 */
async function __nodeStart__(id, label) {
  if (typeof __onNodeStart__ === "function") {
    await __onNodeStart__(id, label);
  }
}

/**
 * 节点执行完成 hook
 * 在 IDE 内执行时，外部可注入 __onNodeComplete__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeComplete__(id) {
  if (typeof __onNodeComplete__ === "function") {
    __onNodeComplete__(id);
  }
}

/**
 * 节点执行出错 hook
 * 在 IDE 内执行时，外部可注入 __onNodeError__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeError__(id) {
  if (typeof __onNodeError__ === "function") {
    __onNodeError__(id);
  }
}

/**
 * 节点跳过 hook
 * 在 IDE 内执行时，外部可注入 __onNodeSkip__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeSkip__(id) {
  if (typeof __onNodeSkip__ === "function") {
    __onNodeSkip__(id);
  }
}

/**
 * 日志函数
 * 在 IDE 内执行时，外部可注入 __onLog__ 函数
 * 独立运行时 fallback 到 console.log
 * @param {string} id - 节点 ID
 * @param {string} label - 节点标签
 * @param {string} level - 日志级别 (log/warn/error/info)
 * @param {any} msg - 日志消息
 * @param {boolean} isSystem - 是否为系统日志
 */
function __log__(id, label, level, msg, isSystem = false) {
  if (typeof __onLog__ === "function") {
    __onLog__(id, label, level, msg, isSystem);
  } else {
    // Fallback: 独立运行时使用 console
    const prefix = label ? \`[\${label}]\` : \`[Node:\${id}]\`;
    const timestamp = new Date().toISOString();
    const logMessage = \`[\${timestamp}] \${prefix} \${msg}\`;
    
    switch (level) {
      case "error":
        console.error(logMessage);
        break;
      case "warn":
        console.warn(logMessage);
        break;
      case "info":
        console.info(logMessage);
        break;
      default:
        console.log(logMessage);
    }
  }
}

/**
 * 节点输出函数
 * 在 IDE 内执行时，外部可注入 __onNodeOutput__ 函数
 * 独立运行时静默（不输出）
 * @param {string} id - 节点 ID
 * @param {any} output - 节点输出数据
 */
function __nodeOutput__(id, output) {
  if (typeof __onNodeOutput__ === "function") {
    __onNodeOutput__(id, output);
  }
  // 独立运行时静默，不做任何操作
}

// ==================== End Runtime API ====================

// ${separator}
// 节点函数定义
// ${separator}

/**
 * @node 事件开始
 * @type event-start
 * @position 100 200
 */
function event_start() {}

// ${separator}
// __main__ 调度函数
// ${separator}

async function __main__() {
  __checkStopped__();
  __updateConsoleContext__("event_start", "事件开始");
  await __nodeStart__("event_start", "事件开始");
  __nodeComplete__("event_start");
  __log__("event_start", "事件开始", "info", "▶ 流程执行开始", true);
}

// ${separator}
// 自动执行 & 模块导出
// ${separator}

if (require.main === module) {
  __main__().then(() => {
    console.log("✅ 流程执行完成");
  }).catch((err) => {
    console.error("❌ 流程执行失败:", err.message);
    process.exit(1);
  });
}

module.exports = { __main__, vars };
`;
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
    if (!validateProjectId(entry.name)) continue;
    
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
  
  // 创建初始 flow.js 文件（包含默认 event-start 节点的可执行 JS 文件）
  const initialFlowJs = generateInitialFlowJs();
  
  const flowPath = path.join(projectPath, 'flow.js');
  await fs.writeFile(flowPath, initialFlowJs, 'utf-8');
  
  return metadata;
}

/**
 * 读取项目的 flow 文件
 */
export async function readProjectFlow(projectsDir: string, projectId: string): Promise<string> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const projectPath = path.join(projectsDir, projectId);
  const flowPath = path.join(projectPath, 'flow.js');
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const projectPath = path.join(projectsDir, projectId);
  const flowPath = path.join(projectPath, 'flow.js');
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  // 1. 删除数据库中该项目的所有版本记录
  const deletedCount = versionRepo.deleteProjectVersions(projectId);
  console.log(`Deleted ${deletedCount} version records for project ${projectId}`);
  
  // 2. 删除项目文件夹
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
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
 * @deprecated 已废弃 - 不再使用 params-cache.json，将在后续版本中移除
 */
export async function readParamsCache(_projectsDir: string, _projectId: string): Promise<string | null> {
  return null;
}

/**
 * 保存项目的参数缓存文件
 * @deprecated 已废弃 - 不再使用 params-cache.json，将在后续版本中移除
 */
export async function saveParamsCache(
  _projectsDir: string,
  _projectId: string,
  _cacheData: string
): Promise<void> {
  // 不再执行任何操作
}

/**
 * 读取项目元数据（导出供其他模块使用）
 */
export async function readProjectMetadata(projectsDir: string, projectId: string): Promise<ProjectMetadata> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const projectPath = path.join(projectsDir, projectId);
  const metadataPath = path.join(projectPath, 'project.json');
  const content = await fs.readFile(metadataPath, 'utf-8');
  return JSON.parse(content) as ProjectMetadata;
}

/**
 * 同步读取项目元数据（用于事务中）
 */
function readProjectMetadataSync(projectsDir: string, projectId: string): ProjectMetadata {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const projectPath = path.join(projectsDir, projectId);
  const metadataPath = path.join(projectPath, 'project.json');
  const content = require('fs').readFileSync(metadataPath, 'utf-8');
  return JSON.parse(content) as ProjectMetadata;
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
 * 获取下一个版本号（非并发安全，仅用于查询）
 */
export async function getNextVersionNumber(
  _projectsDir: string,
  projectId: string
): Promise<number> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  return versionRepo.getNextVersionNumber(projectId);
}

/**
 * 获取项目的版本列表（优化：仅返回元数据，不读取 snapshot）
 */
export async function listVersions(
  _projectsDir: string,
  projectId: string
): Promise<Array<{
  id: string;
  projectId: string;
  versionNumber: number;
  description: string;
  publishedAt: string;
  hasCompiled: boolean;
}>> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const records = versionRepo.listVersionsByProject(projectId);
  
  // 只返回元数据，不读取 snapshot 文件
  return records.map(record => ({
    id: record.id,
    projectId: record.project_id,
    versionNumber: record.version_number,
    description: record.description,
    publishedAt: record.published_at,
    hasCompiled: record.compiled_path !== null,
  }));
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  if (!validateVersionId(versionId)) {
    throw new Error(`Invalid version ID: ${versionId}`);
  }
  
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const jsFilePath = path.join(versionsPath, `${versionId}.js`);
  
  await fs.writeFile(jsFilePath, jsCode, 'utf-8');
}

/**
 * 提取线程变量元数据
 */
function extractThreadVariablesMeta(snapshot: { nodes: any[] }): {
  threadVarsMeta: versionRepo.VariableMeta[];
  threadOutVarsMeta: versionRepo.VariableMeta[];
} {
  const startNode = snapshot.nodes.find((n: any) => n.data?.nodeType === 'event-start');
  
  if (!startNode) {
    return { threadVarsMeta: [], threadOutVarsMeta: [] };
  }

  const threadVarsMeta = (startNode.data.threadVariables || []).map((tv: any) => ({
    name: tv.name,
    type: tv.type,
    defaultValue: tv.defaultValue,
    description: tv.description,
  }));

  const threadOutVarsMeta = (startNode.data.threadOutVars || []).map((tv: any) => ({
    name: tv.name,
    type: tv.type,
    defaultValue: tv.defaultValue,
    description: tv.description,
  }));

  return { threadVarsMeta, threadOutVarsMeta };
}

/**
 * 保存新版本并编译（带事务保护）
 * 将版本快照保存为JSON，同时编译画布并保存JS文件
 * 使用事务确保文件和数据库的一致性
 */
export async function saveVersionWithCompile(
  projectsDir: string,
  projectId: string,
  description: string,
  snapshot: { nodes: any[]; edges: any[]; environmentVariables: any[] },
  jsCode: string
): Promise<WorkflowVersion> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  
  const db = getDatabase();
  
  // 准备文件路径
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  
  // 使用原子性版本创建，获取版本号和ID
  const projectMetadata = readProjectMetadataSync(projectsDir, projectId);
  const { threadVarsMeta, threadOutVarsMeta } = extractThreadVariablesMeta(snapshot);
  
  // 先准备所有数据
  const publishedAt = new Date().toISOString();
  
  // 使用原子性创建版本（在事务中获取版本号并插入数据库）
  const createResult = versionRepo.createVersionAtomic({
    projectId,
    projectName: projectMetadata.name,
    description,
    publishedAt,
    compiledPath: null, // 暂时为 null，稍后更新
    snapshotPath: '', // 暂时为空，稍后更新
    threadVarsMeta,
    threadOutVarsMeta,
  });
  
  if (!createResult.success || !createResult.data) {
    throw new Error(createResult.error || 'Failed to create version');
  }
  
  const { versionId, versionNumber } = createResult.data;
  
  const version: WorkflowVersion = {
    id: versionId,
    projectId,
    versionNumber,
    description,
    publishedAt,
    snapshot,
  };
  
  const snapshotPath = path.join(versionsPath, `${versionId}.json`);
  const compiledPath = path.join(versionsPath, `${versionId}.js`);
  
  try {
    // 1. 写入文件
    await fs.writeFile(snapshotPath, JSON.stringify(version, null, 2), 'utf-8');
    await fs.writeFile(compiledPath, jsCode, 'utf-8');
    
    // 2. 更新数据库中的路径
    db.prepare(`
      UPDATE versions
      SET compiled_path = ?, snapshot_path = ?
      WHERE id = ?
    `).run(compiledPath, snapshotPath, versionId);
    
    return version;
  } catch (error) {
    // 清理已写入的文件
    try {
      await fs.unlink(snapshotPath).catch(() => {});
      await fs.unlink(compiledPath).catch(() => {});
    } catch (cleanupError) {
      console.error('Failed to cleanup files after error:', cleanupError);
    }
    
    // 清理数据库记录
    versionRepo.deleteVersion(versionId);
    
    throw error;
  }
}

/**
 * 读取指定版本（包含完整 snapshot）
 */
export async function readVersion(
  _projectsDir: string,
  projectId: string,
  versionId: string
): Promise<WorkflowVersion> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  if (!validateVersionId(versionId)) {
    throw new Error(`Invalid version ID: ${versionId}`);
  }
  
  const record = versionRepo.getVersion(versionId);
  if (!record) {
    throw new Error(`Version not found: ${versionId}`);
  }
  
  const content = await fs.readFile(record.snapshot_path, 'utf-8');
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
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  if (!validateVersionId(versionId)) {
    throw new Error(`Invalid version ID: ${versionId}`);
  }
  
  const versionsPath = await ensureVersionsDirectory(projectsDir, projectId);
  const versionFilePath = path.join(versionsPath, `${versionId}.json`);
  const jsFilePath = path.join(versionsPath, `${versionId}.js`);
  
  // 删除文件
  await fs.unlink(versionFilePath);
  
  // 尝试删除 JS 文件（可能不存在）
  try {
    await fs.unlink(jsFilePath);
  } catch {
    // 忽略错误
  }
  
  // 从数据库删除
  versionRepo.deleteVersion(versionId);
}

/**
 * 列出所有发布过版本的项目及其版本列表（优化：并行读取项目元数据）
 * 用于执行节点的跨项目画布选择
 */
export async function listProjectsWithVersions(
  projectsDir: string
): Promise<Array<{ project: ProjectMetadata; versions: WorkflowVersion[] }>> {
  const dbResult = versionRepo.listAllProjectsWithVersions();
  
  // 批量读取所有项目元数据（并行）
  const projectIds = dbResult.map(item => item.project.id);
  const projectMetaMap = new Map<string, ProjectMetadata>();
  
  await Promise.all(
    projectIds.map(async (projectId) => {
      try {
        const meta = await readProjectMetadata(projectsDir, projectId);
        projectMetaMap.set(projectId, meta);
      } catch (error) {
        console.warn(`Failed to read metadata for project ${projectId}:`, error);
      }
    })
  );
  
  // 转换为前端需要的格式
  const result: Array<{ project: ProjectMetadata; versions: WorkflowVersion[] }> = [];
  
  for (const item of dbResult) {
    const projectMeta = projectMetaMap.get(item.project.id);
    if (!projectMeta) continue; // 跳过读取失败的项目
    
    // 构造 WorkflowVersion 格式（不包含 snapshot，执行节点不需要）
    const versions: WorkflowVersion[] = item.versions.map(v => ({
      id: v.id,
      projectId: item.project.id,
      versionNumber: v.versionNumber,
      description: v.description,
      publishedAt: v.publishedAt,
      snapshot: {
        nodes: [],  // 执行节点配置时不需要完整 snapshot
        edges: [],
        environmentVariables: [],
      },
    }));
    
    result.push({
      project: projectMeta,
      versions,
    });
  }
  
  return result;
}

/**
 * 获取指定版本的编译产物(.js)绝对路径
 * 如果编译产物不存在则返回 null
 */
export async function getVersionCompiledPath(
  _projectsDir: string,
  projectId: string,
  versionId: string
): Promise<string | null> {
  if (!validateProjectId(projectId)) {
    throw new Error(`Invalid project ID: ${projectId}`);
  }
  if (!validateVersionId(versionId)) {
    throw new Error(`Invalid version ID: ${versionId}`);
  }
  
  const compiledPath = versionRepo.getCompiledPath(versionId);
  if (!compiledPath) {
    return null;
  }
  
  // 验证文件是否存在
  try {
    await fs.access(compiledPath);
    return compiledPath;
  } catch {
    return null;
  }
}
