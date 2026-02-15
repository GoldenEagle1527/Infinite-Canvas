import { create } from 'zustand';
import type { ExecutionContext, ExecutionLog } from '@/types';

interface ExecutionStore {
  context: ExecutionContext;
  isRunning: boolean;

  // 执行控制
  startExecution: () => void;
  stopExecution: () => void;

  // 状态更新（由执行引擎调用）
  setCurrentNode: (nodeId: string | null) => void;
  addLog: (log: ExecutionLog) => void;
  setNodeOutput: (nodeId: string, outputs: Record<string, unknown>) => void;
  setGlobalVar: (name: string, value: unknown) => void;
  setError: (error: string) => void;
  setCompleted: () => void;

  // 信标/闪回计数
  incrementBeaconHit: (nodeId: string) => number;
  incrementFlashbackJump: (nodeId: string) => number;

  // 重置
  resetExecution: () => void;
  clearLogs: () => void;
}

function createInitialContext(): ExecutionContext {
  return {
    nodeOutputs: {},
    globalVars: {},
    logs: [],
    currentNodeId: null,
    status: 'idle',
    beaconHitCounts: {},
    flashbackJumpCounts: {},
  };
}

export const useExecutionStore = create<ExecutionStore>((set) => ({
  context: createInitialContext(),
  isRunning: false,

  startExecution: () => {
    set({
      isRunning: true,
      context: {
        ...createInitialContext(),
        status: 'running',
      },
    });
  },

  stopExecution: () => {
    set((state) => ({
      isRunning: false,
      context: {
        ...state.context,
        status: 'idle',
        currentNodeId: null,
      },
    }));
  },

  setCurrentNode: (nodeId) => {
    set((state) => ({
      context: {
        ...state.context,
        currentNodeId: nodeId,
      },
    }));
  },

  addLog: (log) => {
    set((state) => ({
      context: {
        ...state.context,
        logs: [...state.context.logs, log],
      },
    }));
  },

  setNodeOutput: (nodeId, outputs) => {
    set((state) => ({
      context: {
        ...state.context,
        nodeOutputs: {
          ...state.context.nodeOutputs,
          [nodeId]: outputs,
        },
      },
    }));
  },

  setGlobalVar: (name, value) => {
    set((state) => ({
      context: {
        ...state.context,
        globalVars: {
          ...state.context.globalVars,
          [name]: value,
        },
      },
    }));
  },

  setError: (error) => {
    set((state) => ({
      isRunning: false,
      context: {
        ...state.context,
        status: 'error',
        error,
      },
    }));
  },

  setCompleted: () => {
    set((state) => ({
      isRunning: false,
      context: {
        ...state.context,
        status: 'completed',
        currentNodeId: null,
      },
    }));
  },

  incrementBeaconHit: (nodeId) => {
    let newCount = 0;
    set((state) => {
      newCount = (state.context.beaconHitCounts[nodeId] ?? 0) + 1;
      return {
        context: {
          ...state.context,
          beaconHitCounts: {
            ...state.context.beaconHitCounts,
            [nodeId]: newCount,
          },
        },
      };
    });
    return newCount;
  },

  incrementFlashbackJump: (nodeId) => {
    let newCount = 0;
    set((state) => {
      newCount = (state.context.flashbackJumpCounts[nodeId] ?? 0) + 1;
      return {
        context: {
          ...state.context,
          flashbackJumpCounts: {
            ...state.context.flashbackJumpCounts,
            [nodeId]: newCount,
          },
        },
      };
    });
    return newCount;
  },

  resetExecution: () => {
    set({
      context: createInitialContext(),
      isRunning: false,
    });
  },

  clearLogs: () => {
    set((state) => ({
      context: {
        ...state.context,
        logs: [],
      },
    }));
  },
}));
