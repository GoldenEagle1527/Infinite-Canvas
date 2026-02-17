import { createStore, type StoreApi } from 'zustand/vanilla';
import type { FlowNode, FlowEdge } from '@/types';

const MAX_HISTORY_SIZE = 50;

export interface HistoryEntry {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface HistoryStore {
  past: HistoryEntry[];
  future: HistoryEntry[];

  pushHistory: (entry: HistoryEntry) => void;
  undo: () => HistoryEntry | null;
  redo: () => HistoryEntry | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;
}

export type HistoryStoreApi = StoreApi<HistoryStore>;

export function createHistoryStore() {
  return createStore<HistoryStore>((set, get) => ({
    past: [],
    future: [],

    pushHistory: (entry) => {
      set((state) => {
        const newPast = [...state.past, entry];
        // 限制历史记录数量
        if (newPast.length > MAX_HISTORY_SIZE) {
          newPast.shift();
        }
        return {
          past: newPast,
          future: [], // 新操作清空 future
        };
      });
    },

    undo: () => {
      const { past } = get();
      if (past.length === 0) return null;

      const previous = past[past.length - 1];
      set((state) => ({
        past: state.past.slice(0, -1),
        // 注意：调用方需要将当前状态推入 future
      }));
      return previous;
    },

    redo: () => {
      const { future } = get();
      if (future.length === 0) return null;

      const next = future[future.length - 1];
      set((state) => ({
        future: state.future.slice(0, -1),
        // 注意：调用方需要将当前状态推入 past
      }));
      return next;
    },

    canUndo: () => get().past.length > 0,

    canRedo: () => get().future.length > 0,

    clearHistory: () => {
      set({ past: [], future: [] });
    },
  }));
}
