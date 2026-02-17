import { useEffect, useRef } from 'react';
import { useProjectStores } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';

/**
 * 自动保存 Hook
 * 
 * 监听 FlowStore 中 nodes/edges/globalVariables 的变化，
 * 1 秒防抖后自动保存项目和参数缓存文件。
 */
export function useAutoSave() {
  const { flowStore, paramsCacheStore } = useProjectStores();
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const previousStateRef = useRef<string>('');

  useEffect(() => {
    // 订阅 FlowStore 变化
    const unsubscribe = flowStore.subscribe((state) => {
      const currentProject = useProjectStore.getState().currentProject;
      
      // 如果没有打开的项目，跳过
      if (!currentProject) {
        return;
      }

      // 序列化当前状态用于对比
      const currentState = JSON.stringify({
        nodes: state.nodes,
        edges: state.edges,
        environmentVariables: state.environmentVariables,
      });

      // 如果状态没有变化，跳过
      if (currentState === previousStateRef.current) {
        return;
      }

      previousStateRef.current = currentState;

      // 清除之前的定时器
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      // 设置新的 1 秒防抖定时器
      saveTimerRef.current = setTimeout(async () => {
        try {
          const { nodes, edges, environmentVariables } = flowStore.getState();
          const viewport = { x: 0, y: 0, zoom: 1 };

          // 保存 flow 文件
          const flowSaveSuccess = await useProjectStore.getState().saveCurrentProject(
            nodes,
            edges,
            environmentVariables,
            viewport
          );

          // 保存参数缓存文件
          if (flowSaveSuccess && window.electronAPI?.saveParamsCache) {
            const cacheJson = paramsCacheStore.getState().toJson();
            await window.electronAPI.saveParamsCache(currentProject.id, cacheJson);
          }

          console.log('Auto-save completed');
        } catch (error) {
          console.error('Auto-save failed:', error);
        }
      }, 1000); // 1 秒防抖
    });

    // 清理
    return () => {
      unsubscribe();
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [flowStore, paramsCacheStore]);
}
