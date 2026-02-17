import { createContext, useContext, useRef } from 'react';
import { useStore } from 'zustand';
import { createFlowStore, type FlowStore, type FlowStoreApi } from './createFlowStore';
import { createExecutionStore, type ExecutionStore, type ExecutionStoreApi } from './createExecutionStore';
import { createHistoryStore, type HistoryStore, type HistoryStoreApi } from './createHistoryStore';
import { createParamsCacheStore, type ParamsCacheStore, type ParamsCacheStoreApi } from './createParamsCacheStore';

/** 每个项目标签页对应的一组 store 实例 */
export interface ProjectStores {
  flowStore: FlowStoreApi;
  executionStore: ExecutionStoreApi;
  historyStore: HistoryStoreApi;
  paramsCacheStore: ParamsCacheStoreApi;
}

const ProjectStoreContext = createContext<ProjectStores | null>(null);

/** 获取原始 store 实例（用于非 React 环境，如执行引擎） */
export function useProjectStores(): ProjectStores {
  const stores = useContext(ProjectStoreContext);
  if (!stores) throw new Error('useProjectStores must be used within ProjectStoreProvider');
  return stores;
}

/** Provider 组件：为每个项目创建独立的 store 实例集 */
export function ProjectStoreProvider({
  children,
  projectId: _projectId
}: {
  children: React.ReactNode;
  projectId: string;
}) {
  // 使用 useRef 确保 store 实例在组件生命周期内保持稳定
  const storesRef = useRef<ProjectStores | null>(null);
  
  if (!storesRef.current) {
    const paramsCacheStore = createParamsCacheStore();
    const flowStore = createFlowStore(paramsCacheStore);
    const executionStore = createExecutionStore();
    const historyStore = createHistoryStore();
    
    storesRef.current = {
      flowStore,
      executionStore,
      historyStore,
      paramsCacheStore,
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

/** 使用项目级 ParamsCacheStore */
export function useProjectParamsCacheStore<T>(selector: (state: ParamsCacheStore) => T): T {
  const { paramsCacheStore } = useProjectStores();
  return useStore(paramsCacheStore, selector);
}
