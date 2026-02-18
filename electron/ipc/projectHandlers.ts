import { ipcMain, dialog } from 'electron';
import * as projectManager from '../utils/projectManager';
import { compile } from '../compiler/compiler';
import * as versionRepo from '../db/versionRepository';

export function registerProjectHandlers() {
  // 获取项目列表
  ipcMain.handle('projects:list', async () => {
    try {
      const settings = await projectManager.loadSettings();
      const projects = await projectManager.listProjects(settings.projectsDirectory);
      return { projects, settings };
    } catch (error) {
      console.error('Failed to list projects:', error);
      throw error;
    }
  });

  // 创建新项目
  ipcMain.handle('projects:create', async (_event, request: { name: string; description: string }) => {
    try {
      const settings = await projectManager.loadSettings();
      const metadata = await projectManager.createProject(settings.projectsDirectory, request);
      return metadata;
    } catch (error) {
      console.error('Failed to create project:', error);
      throw error;
    }
  });

  // 打开项目
  ipcMain.handle('projects:open', async (_event, projectId: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const flowData = await projectManager.readProjectFlow(settings.projectsDirectory, projectId);
      return flowData;
    } catch (error) {
      console.error('Failed to open project:', error);
      throw error;
    }
  });

  // 保存项目
  ipcMain.handle('projects:save', async (_event, projectId: string, flowData: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      await projectManager.saveProjectFlow(settings.projectsDirectory, projectId, flowData);
      return true;
    } catch (error) {
      console.error('Failed to save project:', error);
      return false;
    }
  });

  // 删除项目
  ipcMain.handle('projects:delete', async (_event, projectId: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      await projectManager.deleteProject(settings.projectsDirectory, projectId);
      return true;
    } catch (error) {
      console.error('Failed to delete project:', error);
      return false;
    }
  });

  // 更新项目元数据
  ipcMain.handle('projects:update-metadata', async (_event, projectId: string, updates: any) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      await projectManager.updateProjectMetadata(settings.projectsDirectory, projectId, updates);
      return true;
    } catch (error) {
      console.error('Failed to update project metadata:', error);
      return false;
    }
  });

  // 获取设置
  ipcMain.handle('settings:get', async () => {
    try {
      return await projectManager.loadSettings();
    } catch (error) {
      console.error('Failed to get settings:', error);
      throw error;
    }
  });

  // 更新设置
  ipcMain.handle('settings:update', async (_event, updates: any) => {
    try {
      const currentSettings = await projectManager.loadSettings();
      const newSettings = { ...currentSettings, ...updates };
      await projectManager.saveSettings(newSettings);
      return true;
    } catch (error) {
      console.error('Failed to update settings:', error);
      return false;
    }
  });

  // 选择目录对话框
  ipcMain.handle('dialog:select-directory', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择项目存储目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    
    return result.filePaths[0];
  });

  // 读取参数缓存
  ipcMain.handle('params-cache:read', async (_event, projectId: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const cacheData = await projectManager.readParamsCache(settings.projectsDirectory, projectId);
      return cacheData;
    } catch (error) {
      console.error('Failed to read params cache:', error);
      return null;
    }
  });

  // 保存参数缓存
  ipcMain.handle('params-cache:save', async (_event, projectId: string, cacheData: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      await projectManager.saveParamsCache(settings.projectsDirectory, projectId, cacheData);
      return true;
    } catch (error) {
      console.error('Failed to save params cache:', error);
      return false;
    }
  });

  // 获取版本列表
  ipcMain.handle('versions:list', async (_event, projectId: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const versions = await projectManager.listVersions(settings.projectsDirectory, projectId);
      return versions;
    } catch (error) {
      console.error('Failed to list versions:', error);
      throw error;
    }
  });

  // 发布新版本（不编译）
  ipcMain.handle('versions:publish', async (_event, projectId: string, description: string, snapshotJson: string) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const snapshot = JSON.parse(snapshotJson);
      const version = await projectManager.saveVersion(settings.projectsDirectory, projectId, description, snapshot);
      return version;
    } catch (error) {
      console.error('Failed to publish version:', error);
      throw error;
    }
  });

  // 发布新版本并编译
  ipcMain.handle('versions:publish-with-compile', async (_event, projectId: string, description: string, snapshotJson: string, compilePayload: any) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const snapshot = JSON.parse(snapshotJson);
      
      // 编译画布
      const {
        startNodeId,
        nodes,
        edges,
        envVars,
        threadVars,
        threadOutVars,
      } = compilePayload;
      
      const compileResult = compile({
        startNodeId,
        nodes,
        edges,
        envVars: envVars || {},
        threadVars: threadVars || {},
        threadOutVars: threadOutVars || {},
        standalone: true, // 使用 standalone 模式
      });
      
      if (!compileResult.success) {
        // 编译失败，返回错误
        return {
          success: false,
          errors: compileResult.errors,
        };
      }
      
      // 保存版本（包含编译后的JS代码，带事务保护）
      const version = await projectManager.saveVersionWithCompile(
        settings.projectsDirectory,
        projectId,
        description,
        snapshot,
        compileResult.jsCode!
      );
      
      return {
        success: true,
        version,
      };
    } catch (error) {
      console.error('Failed to publish version with compile:', error);
      throw error;
    }
  });

  // 读取指定版本
  ipcMain.handle('versions:read', async (_event, projectId: string, versionId: string) => {
    try {
      // 验证 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      if (!projectManager.validateVersionId(versionId)) {
        throw new Error(`Invalid version ID: ${versionId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const version = await projectManager.readVersion(settings.projectsDirectory, projectId, versionId);
      return version;
    } catch (error) {
      console.error('Failed to read version:', error);
      throw error;
    }
  });

  // 删除指定版本
  ipcMain.handle('versions:delete', async (_event, projectId: string, versionId: string) => {
    try {
      // 验证 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      if (!projectManager.validateVersionId(versionId)) {
        throw new Error(`Invalid version ID: ${versionId}`);
      }
      
      const settings = await projectManager.loadSettings();
      await projectManager.deleteVersion(settings.projectsDirectory, projectId, versionId);
      return true;
    } catch (error) {
      console.error('Failed to delete version:', error);
      return false;
    }
  });

  // 列出所有有版本的项目（用于执行节点）
  ipcMain.handle('versions:list-all-with-projects', async () => {
    try {
      const settings = await projectManager.loadSettings();
      const result = await projectManager.listProjectsWithVersions(settings.projectsDirectory);
      return result;
    } catch (error) {
      console.error('Failed to list projects with versions:', error);
      throw error;
    }
  });

  // 列出所有有版本的项目（优化版：直接从数据库返回，带变量元数据缓存）
  ipcMain.handle('versions:list-all-with-projects-fast', async () => {
    try {
      const settings = await projectManager.loadSettings();
      const dbResult = versionRepo.listAllProjectsWithVersions();

      // 转换为前端需要的格式
      const result = [];

      for (const item of dbResult) {
        // 验证项目 ID 防止路径遍历攻击
        if (!projectManager.validateProjectId(item.project.id)) {
          console.warn(`Invalid project ID detected, skipping: ${item.project.id}`);
          continue;
        }
        
        // 使用 path.join 替代字符串拼接，使用统一的 readProjectMetadata 函数
        const projectMeta = await projectManager.readProjectMetadata(
          settings.projectsDirectory,
          item.project.id
        );

        result.push({
          project: projectMeta,
          versions: item.versions.map(v => ({
            id: v.id,
            projectId: item.project.id,
            versionNumber: v.versionNumber,
            description: v.description,
            publishedAt: v.publishedAt,
            // 直接使用数据库中的元数据缓存
            threadVarsMeta: v.threadVarsMeta,
            threadOutVarsMeta: v.threadOutVarsMeta,
            compiledPath: v.compiledPath,
          })),
        });
      }

      return result;
    } catch (error) {
      console.error('Failed to list projects with versions (fast):', error);
      throw error;
    }
  });

  // 获取版本编译产物路径（用于执行节点）
  ipcMain.handle('versions:get-compiled-path', async (_event, projectId: string, versionId: string) => {
    try {
      // 验证 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      if (!projectManager.validateVersionId(versionId)) {
        throw new Error(`Invalid version ID: ${versionId}`);
      }
      
      const settings = await projectManager.loadSettings();
      const compiledPath = await projectManager.getVersionCompiledPath(
        settings.projectsDirectory,
        projectId,
        versionId
      );
      return compiledPath;
    } catch (error) {
      console.error('Failed to get version compiled path:', error);
      return null;
    }
  });
}
