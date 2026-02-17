import { createStore, type StoreApi } from 'zustand/vanilla';
import type { NodeParamsCache, ParamsCacheDocument } from '@/types/paramsCache';

export interface ParamsCacheStore {
  // 状态：nodeId -> NodeParamsCache
  cache: Record<string, NodeParamsCache>;

  // 操作
  setNodeCache: (nodeId: string, cache: NodeParamsCache) => void;
  getNodeCache: (nodeId: string) => NodeParamsCache | undefined;
  removeNodeCache: (nodeId: string) => void;
  clearCache: () => void;
  
  // 序列化/反序列化
  loadFromJson: (json: string) => void;
  toJson: () => string;
}

export type ParamsCacheStoreApi = StoreApi<ParamsCacheStore>;

export function createParamsCacheStore() {
  return createStore<ParamsCacheStore>((set, get) => ({
    cache: {},

    setNodeCache: (nodeId, cache) => {
      set((state) => ({
        cache: {
          ...state.cache,
          [nodeId]: cache,
        },
      }));
    },

    getNodeCache: (nodeId) => {
      return get().cache[nodeId];
    },

    removeNodeCache: (nodeId) => {
      set((state) => {
        const newCache = { ...state.cache };
        delete newCache[nodeId];
        return { cache: newCache };
      });
    },

    clearCache: () => {
      set({ cache: {} });
    },

    loadFromJson: (json) => {
      try {
        const doc = JSON.parse(json) as ParamsCacheDocument;
        set({ cache: doc.nodes || {} });
      } catch (error) {
        console.error('Failed to load params cache from JSON:', error);
        set({ cache: {} });
      }
    },

    toJson: () => {
      const { cache } = get();
      const doc: ParamsCacheDocument = {
        version: '1.0.0',
        updatedAt: new Date().toISOString(),
        nodes: cache,
      };
      return JSON.stringify(doc, null, 2);
    },
  }));
}
