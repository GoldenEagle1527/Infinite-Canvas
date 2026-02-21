import { useCallback } from 'react';
import { useProjectStores } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { useTabStore } from '@/store/useTabStore';

/**
 * 项目文件操作 Hook
 * - saveFlow: 保存 jsFileContent 到当前项目
 * - newFlow: 关闭当前项目，返回开始界面
 */
export function useProjectFileOps() {
  const { flowStore } = useProjectStores();
  
  const saveFlow = useCallback(async (): Promise<boolean> => {
    const currentProject = useProjectStore.getState().currentProject;
    if (!currentProject) {
      console.warn('没有打开的项目');
      return false;
    }

    const { jsFileContent } = flowStore.getState();
    
    if (!window.electronAPI?.saveProject) {
      console.warn('Electron API not available');
      return false;
    }
    
    const success = await window.electronAPI.saveProject(currentProject.id, jsFileContent);
    
    if (success) {
      const now = new Date().toISOString();
      useProjectStore.setState((state) => ({
        currentProject: state.currentProject
          ? { ...state.currentProject, updatedAt: now }
          : null,
        projects: state.projects.map((p) =>
          p.id === currentProject.id ? { ...p, updatedAt: now } : p
        ),
      }));
    }
    
    return success;
  }, [flowStore]);

  const newFlow = useCallback(() => {
    useProjectStore.getState().closeCurrentProject();
    // 关闭当前标签页（会自动切换到相邻标签）
    const { activeTabId, closeTab } = useTabStore.getState();
    closeTab(activeTabId);
  }, []);

  return { saveFlow, newFlow };
}
