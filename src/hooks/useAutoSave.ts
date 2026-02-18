import { useEffect, useRef } from 'react';
import { useProjectStores } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { serializeFlow } from '@/utils/serialization';

/**
 * 自动保存 Hook
 *
 * 监听 FlowStore 中 nodes/edges/globalVariables 的变化，
 * 1 秒防抖后自动保存项目和参数缓存文件。
 *
 * @param projectId - 当前画布所属的项目ID
 */
export function useAutoSave(projectId: string) {
  const { flowStore, paramsCacheStore } = useProjectStores();
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const previousStateRef = useRef<string>('');

  useEffect(() => {
    // 订阅 FlowStore 变化
    const unsubscribe = flowStore.subscribe((state) => {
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

          // 获取项目元数据
          const project = useProjectStore.getState().projects.find(p => p.id === projectId);
          if (!project || !window.electronAPI?.saveProject) {
            console.warn(`Auto-save skipped: project ${projectId} not found`);
            return;
          }

          // 序列化并保存 flow 文件
          const flowJson = serializeFlow(
            nodes,
            edges,
            environmentVariables,
            viewport,
            project.name
          );
          
          const flowSaveSuccess = await window.electronAPI.saveProject(projectId, flowJson);

          // 保存参数缓存文件
          if (flowSaveSuccess && window.electronAPI?.saveParamsCache) {
            const cacheJson = paramsCacheStore.getState().toJson();
            await window.electronAPI.saveParamsCache(projectId, cacheJson);
          }

          if (flowSaveSuccess) {
            // 更新项目的 updatedAt 时间戳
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
      }, 1000); // 1 秒防抖
    });

    // 清理
    return () => {
      unsubscribe();
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [flowStore, paramsCacheStore, projectId]);
}
