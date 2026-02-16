import { create } from 'zustand';
import type { ProjectMetadata, AppSettings, CreateProjectRequest } from '@/types/project';
import { deserializeFlow, serializeFlow } from '@/utils/serialization';
import { useFlowStore } from './useFlowStore';
import { useHistoryStore } from './useHistoryStore';
import { useParamsCacheStore } from './useParamsCacheStore';

interface ProjectStore {
  // 状态
  projects: ProjectMetadata[];
  currentProject: ProjectMetadata | null;
  settings: AppSettings | null;
  isLoading: boolean;
  error: string | null;

  // 项目列表操作
  loadProjects: () => Promise<void>;
  refreshProjects: () => Promise<void>;

  // 项目操作
  createProject: (request: CreateProjectRequest) => Promise<ProjectMetadata | null>;
  openProject: (projectId: string) => Promise<boolean>;
  deleteProject: (projectId: string) => Promise<boolean>;
  updateProjectMetadata: (projectId: string, updates: Partial<ProjectMetadata>) => Promise<boolean>;

  // 当前项目操作
  saveCurrentProject: (nodes: any[], edges: any[], environmentVariables: any[], viewport: { x: number; y: number; zoom: number }) => Promise<boolean>;
  closeCurrentProject: () => void;

  // 设置操作
  loadSettings: () => Promise<void>;
  updateSettings: (updates: Partial<AppSettings>) => Promise<boolean>;

  // 错误处理
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const useProjectStore = create<ProjectStore>((set, get) => ({
  // 初始状态
  projects: [],
  currentProject: null,
  settings: null,
  isLoading: false,
  error: null,

  // 加载项目列表
  loadProjects: async () => {
    if (!window.electronAPI?.listProjects) {
      set({ error: 'Electron API not available' });
      return;
    }

    set({ isLoading: true, error: null });

    try {
      const response = await window.electronAPI.listProjects();
      set({
        projects: response.projects,
        settings: response.settings,
        isLoading: false,
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to load projects',
        isLoading: false,
      });
    }
  },

  // 刷新项目列表
  refreshProjects: async () => {
    await get().loadProjects();
  },

  // 创建新项目
  createProject: async (request) => {
    if (!window.electronAPI?.createProject) {
      set({ error: 'Electron API not available' });
      return null;
    }

    set({ isLoading: true, error: null });

    try {
      const metadata = await window.electronAPI.createProject(request);
      
      set((state) => ({
        projects: [metadata, ...state.projects],
        isLoading: false,
      }));

      return metadata;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to create project',
        isLoading: false,
      });
      return null;
    }
  },

  // 打开项目
  openProject: async (projectId) => {
    if (!window.electronAPI?.openProject) {
      set({ error: 'Electron API not available' });
      return false;
    }

    set({ isLoading: true, error: null });

    try {
      const flowJson = await window.electronAPI.openProject(projectId);
      const flowDoc = deserializeFlow(flowJson);

      const project = get().projects.find((p) => p.id === projectId);
      if (project) {
        set({ currentProject: project, isLoading: false });
        
        // 清空历史记录
        useHistoryStore.getState().clearHistory();
        
        // 导入到 FlowStore
        useFlowStore.getState().setFlow(
          flowDoc.nodes,
          flowDoc.edges,
          flowDoc.environmentVariables
        );

        // 加载参数缓存
        if (window.electronAPI?.readParamsCache) {
          try {
            const cacheJson = await window.electronAPI.readParamsCache(projectId);
            if (cacheJson) {
              useParamsCacheStore.getState().loadFromJson(cacheJson);
            } else {
              // 缓存文件不存在，清空缓存
              useParamsCacheStore.getState().clearCache();
            }
          } catch (error) {
            console.warn('Failed to load params cache:', error);
            useParamsCacheStore.getState().clearCache();
          }
        }

        return true;
      }

      set({ error: 'Project not found', isLoading: false });
      return false;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to open project',
        isLoading: false,
      });
      return false;
    }
  },

  // 删除项目
  deleteProject: async (projectId) => {
    if (!window.electronAPI?.deleteProject) {
      set({ error: 'Electron API not available' });
      return false;
    }

    try {
      const success = await window.electronAPI.deleteProject(projectId);
      if (success) {
        set((state) => ({
          projects: state.projects.filter((p) => p.id !== projectId),
          currentProject: state.currentProject?.id === projectId ? null : state.currentProject,
        }));
      }
      return success;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to delete project' });
      return false;
    }
  },

  // 更新项目元数据
  updateProjectMetadata: async (projectId, updates) => {
    if (!window.electronAPI?.updateProjectMetadata) {
      set({ error: 'Electron API not available' });
      return false;
    }

    try {
      const success = await window.electronAPI.updateProjectMetadata(projectId, updates);
      if (success) {
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === projectId ? { ...p, ...updates } : p
          ),
          currentProject:
            state.currentProject?.id === projectId
              ? { ...state.currentProject, ...updates }
              : state.currentProject,
        }));
      }
      return success;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update project' });
      return false;
    }
  },

  // 保存当前项目
  saveCurrentProject: async (nodes, edges, environmentVariables, viewport) => {
    const { currentProject } = get();
    if (!currentProject || !window.electronAPI?.saveProject) {
      return false;
    }

    try {
      const flowJson = serializeFlow(
        nodes,
        edges,
        environmentVariables,
        viewport,
        currentProject.name
      );

      const success = await window.electronAPI.saveProject(currentProject.id, flowJson);
      
      if (success) {
        const now = new Date().toISOString();
        set((state) => ({
          currentProject: state.currentProject
            ? { ...state.currentProject, updatedAt: now }
            : null,
          projects: state.projects.map((p) =>
            p.id === currentProject.id ? { ...p, updatedAt: now } : p
          ),
        }));
      }

      return success;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to save project' });
      return false;
    }
  },

  // 关闭当前项目
  closeCurrentProject: () => {
    set({ currentProject: null });
    useHistoryStore.getState().clearHistory();
    useFlowStore.getState().setFlow([], []);
    useParamsCacheStore.getState().clearCache();
  },

  // 加载设置
  loadSettings: async () => {
    if (!window.electronAPI?.getSettings) return;

    try {
      const settings = await window.electronAPI.getSettings();
      set({ settings });
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  },

  // 更新设置
  updateSettings: async (updates) => {
    if (!window.electronAPI?.updateSettings) {
      set({ error: 'Electron API not available' });
      return false;
    }

    try {
      const success = await window.electronAPI.updateSettings(updates);
      if (success) {
        set((state) => ({
          settings: state.settings ? { ...state.settings, ...updates } : null,
        }));
      }
      return success;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update settings' });
      return false;
    }
  },

  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
}));
