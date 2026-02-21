import { ipcMain, dialog } from 'electron';
import * as projectManager from '../utils/projectManager';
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
  // @deprecated 已废弃 - 不再使用 params-cache.json，始终返回 null
  ipcMain.handle('params-cache:read', async (_event, _projectId: string) => {
    return null;
  });

  // 保存参数缓存
  // @deprecated 已废弃 - 不再使用 params-cache.json，始终返回 true（不执行操作）
  ipcMain.handle('params-cache:save', async (_event, _projectId: string, _cacheData: string) => {
    return true;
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
  // 注意：编译器已移除，此功能暂不可用
  ipcMain.handle('versions:publish-with-compile', async (_event, projectId: string, _description: string, _snapshotJson: string, _compilePayload: any) => {
    try {
      // 验证项目 ID 防止路径遍历攻击
      if (!projectManager.validateProjectId(projectId)) {
        throw new Error(`Invalid project ID: ${projectId}`);
      }
      
      // 编译器已移除，返回错误
      return {
        success: false,
        errors: ['编译功能已移除，请使用不带编译的发布方式'],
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
