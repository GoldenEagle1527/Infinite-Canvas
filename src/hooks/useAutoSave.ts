import { useEffect, useRef } from 'react';
import { useProjectStores } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';

/**
 * 自动保存 Hook
 *
 * 监听 FlowStore 中 jsFileContent 的变化，
 * 1 秒防抖后自动保存 JS 文件内容。
 *
 * @param projectId - 当前画布所属的项目ID
 */
export function useAutoSave(projectId: string) {
  const { flowStore } = useProjectStores();
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const previousContentRef = useRef<string>('');

  useEffect(() => {
    const unsubscribe = flowStore.subscribe((state) => {
      const currentContent = state.jsFileContent;
      
      if (currentContent === previousContentRef.current) return;
      previousContentRef.current = currentContent;

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      saveTimerRef.current = setTimeout(async () => {
        try {
          if (!currentContent || !window.electronAPI?.saveProject) return;
          
          const success = await window.electronAPI.saveProject(projectId, currentContent);
          if (success) {
            const now = new Date().toISOString();
            useProjectStore.setState((state) => ({
              projects: state.projects.map((p) =>
                p.id === projectId ? { ...p, updatedAt: now } : p
              ),
              currentProject: state.currentProject?.id === projectId
                ? { ...state.currentProject, updatedAt: now }
                : state.currentProject,
            }));
            
            console.log(`Auto-save completed for project: ${projectId}`);
          }
        } catch (error) {
          console.error(`Auto-save failed for project ${projectId}:`, error);
        }
      }, 1000);
    });

    return () => {
      unsubscribe();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [flowStore, projectId]);
}
