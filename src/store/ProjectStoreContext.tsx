import { createContext, useContext, useRef } from 'react';
import { useStore } from 'zustand';
import { createFlowStore, type FlowStore, type FlowStoreApi } from './createFlowStore';
import { createExecutionStore, type ExecutionStore, type ExecutionStoreApi } from './createExecutionStore';
import { createHistoryStore, type HistoryStore, type HistoryStoreApi } from './createHistoryStore';

/** 每个项目标签页对应的一组 store 实例 */
export interface ProjectStores {
  projectId: string;
  flowStore: FlowStoreApi;
  executionStore: ExecutionStoreApi;
  historyStore: HistoryStoreApi;
}

const ProjectStoreContext = createContext<ProjectStores | null>(null);

/** 获取原始 store 实例（用于非 React 环境，如执行引擎） */
export function useProjectStores(): ProjectStores {
  const stores = useContext(ProjectStoreContext);
  if (!stores) throw new Error('useProjectStores must be used within ProjectStoreProvider');
  return stores;
}

/** 获取当前画布关联的 projectId */
export function useCurrentProjectId(): string {
  const stores = useContext(ProjectStoreContext);
  if (!stores) throw new Error('useCurrentProjectId must be used within ProjectStoreProvider');
  return stores.projectId;
}

/** Provider 组件：为每个项目创建独立的 store 实例集 */
export function ProjectStoreProvider({
  children,
  projectId
}: {
  children: React.ReactNode;
  projectId: string;
}) {
  // 使用 useRef 确保 store 实例在组件生命周期内保持稳定
  const storesRef = useRef<ProjectStores | null>(null);
  
  if (!storesRef.current) {
    const flowStore = createFlowStore();
    const executionStore = createExecutionStore();
    const historyStore = createHistoryStore();
    
    storesRef.current = {
      projectId,
      flowStore,
      executionStore,
      historyStore,
    };
  }

  return (
    <ProjectStoreContext.Provider value={storesRef.current}>
      {children}
    </ProjectStoreContext.Provider>
  );
}

// ==========================================
// 便捷 hooks — 组件中使用
// ==========================================

/** 使用项目级 FlowStore */
export function useProjectFlowStore<T>(selector: (state: FlowStore) => T): T {
  const { flowStore } = useProjectStores();
  return useStore(flowStore, selector);
}

/** 使用项目级 ExecutionStore */
export function useProjectExecutionStore<T>(selector: (state: ExecutionStore) => T): T {
  const { executionStore } = useProjectStores();
  return useStore(executionStore, selector);
}

/** 使用项目级 HistoryStore */
export function useProjectHistoryStore<T>(selector: (state: HistoryStore) => T): T {
  const { historyStore } = useProjectStores();
  return useStore(historyStore, selector);
}
