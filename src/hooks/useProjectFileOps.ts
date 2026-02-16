import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import { useProjectStore } from '@/store/useProjectStore';
import { useAppStore } from '@/store/useAppStore';

/**
 * 项目文件操作 Hook
 * - saveFlow: 保存当前项目
 * - newFlow: 关闭当前项目，返回开始界面
 */
export function useProjectFileOps() {
  const saveFlow = useCallback(async (): Promise<boolean> => {
    const currentProject = useProjectStore.getState().currentProject;
    if (!currentProject) {
      console.warn('没有打开的项目');
      return false;
    }

    const { nodes, edges, environmentVariables } = useFlowStore.getState();
    const viewport = { x: 0, y: 0, zoom: 1 };
    
    const success = await useProjectStore.getState().saveCurrentProject(
      nodes, edges, environmentVariables, viewport
    );
    
    return success;
  }, []);

  const newFlow = useCallback(() => {
    useProjectStore.getState().closeCurrentProject();
    useAppStore.getState().showStartScreen();
  }, []);

  return { saveFlow, newFlow };
}
