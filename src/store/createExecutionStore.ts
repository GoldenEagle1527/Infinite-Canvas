import { createStore, type StoreApi } from 'zustand/vanilla';
import type { ExecutionContext, ExecutionLog, ExecutionThread } from '@/types';

// 终端 Tab 信息
export interface TerminalTab {
  threadId: string;
  label: string;
  status: 'running' | 'completed' | 'error';
}

export interface ExecutionStore {
  context: ExecutionContext;
  isRunning: boolean;

  // 线程管理
  threads: ExecutionThread[];
  threadVars: Record<string, Record<string, any>>;     // threadId -> { varName: value }
  threadOutVars: Record<string, Record<string, any>>;  // threadId -> { varName: value }

  // 终端输出（新增）
  terminalOutputs: Record<string, string>;  // threadId -> 累积的终端文本
  terminalTabs: TerminalTab[];              // Tab 列表

  // 执行控制
  startExecution: () => void;
  stopExecution: () => void;

  // 状态更新（由执行引擎调用）
  setCurrentNode: (nodeId: string | null) => void;
  addLog: (log: ExecutionLog) => void;
  setNodeOutput: (nodeId: string, outputs: Record<string, unknown>) => void;
  setError: (error: string) => void;
  setCompleted: () => void;

  // 闪回/目标节点计数
  incrementTargetNodeHit: (nodeId: string) => number;
  incrementFlashbackJump: (nodeId: string) => number;

  // 重置
  resetExecution: () => void;
  clearLogs: () => void;

  // 线程操作
  addThread: (thread: ExecutionThread) => void;
  updateThread: (threadId: string, updates: Partial<ExecutionThread>) => void;
  clearThreads: () => void;
  setThreadVar: (threadId: string, name: string, value: any) => void;
  initThreadVars: (threadId: string, vars: Record<string, any>) => void;
  setThreadOutVar: (threadId: string, name: string, value: any) => void;
  initThreadOutVars: (threadId: string, vars: Record<string, any>) => void;

  // 终端操作（新增）
  appendTerminalOutput: (threadId: string, text: string) => void;
  clearTerminalOutputs: () => void;
  addTerminalTab: (tab: TerminalTab) => void;
  updateTerminalTab: (threadId: string, updates: Partial<TerminalTab>) => void;
}

export type ExecutionStoreApi = StoreApi<ExecutionStore>;

function createInitialContext(): ExecutionContext {
  return {
    nodeOutputs: {},
    logs: [],
    currentNodeId: null,
    status: 'idle',
    targetNodeHitCounts: {},
    flashbackJumpCounts: {},
  };
}

// 终端输出最大长度限制（500KB）
const MAX_TERMINAL_OUTPUT_LENGTH = 500 * 1024;

// 格式化日志为终端文本行
function formatLogAsTerminalLine(log: ExecutionLog): string {
  const d = new Date(log.timestamp);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  const time = `${h}:${m}:${s}.${ms}`;
  
  const levelIcon = log.level === 'error' ? '❌' : log.level === 'warn' ? '⚠️' : 'ℹ️';
  return `[${time}] ${levelIcon} [${log.nodeName}] ${log.message}\n`;
}

export function createExecutionStore() {
  return createStore<ExecutionStore>((set) => ({
    context: createInitialContext(),
    isRunning: false,
    threads: [],
    threadVars: {},
    threadOutVars: {},
    terminalOutputs: {},
    terminalTabs: [],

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
      set((state) => {
        // 1. 添加到结构化日志数组
        const newLogs = [...state.context.logs, log];
        
        // 2. 追加到对应线程的终端输出
        const threadId = log.threadId || 'main';
        const currentOutput = state.terminalOutputs[threadId] || '';
        const newLine = formatLogAsTerminalLine(log);
        let newOutput = currentOutput + newLine;
        
        // 3. 限制长度，超过上限截断头部
        if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
          newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
        }
        
        return {
          context: {
            ...state.context,
            logs: newLogs,
          },
          terminalOutputs: {
            ...state.terminalOutputs,
            [threadId]: newOutput,
          },
        };
      });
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

    incrementTargetNodeHit: (nodeId) => {
      let newCount = 0;
      set((state) => {
        newCount = (state.context.targetNodeHitCounts[nodeId] ?? 0) + 1;
        return {
          context: {
            ...state.context,
            targetNodeHitCounts: {
              ...state.context.targetNodeHitCounts,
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
        threads: [],
        threadVars: {},
        threadOutVars: {},
        terminalOutputs: {},
        terminalTabs: [],
      });
    },

    clearLogs: () => {
      set((state) => ({
        context: {
          ...state.context,
          logs: [],
        },
        terminalOutputs: {},
      }));
    },

    addThread: (thread) => {
      set((state) => ({
        threads: [...state.threads, thread],
      }));
    },

    updateThread: (threadId, updates) => {
      set((state) => ({
        threads: state.threads.map((t) =>
          t.threadId === threadId ? { ...t, ...updates } : t,
        ),
      }));
    },

    clearThreads: () => {
      set({ threads: [], threadVars: {}, threadOutVars: {}, terminalOutputs: {}, terminalTabs: [] });
    },

    setThreadVar: (threadId, name, value) => {
      set((state) => ({
        threadVars: {
          ...state.threadVars,
          [threadId]: {
            ...(state.threadVars[threadId] ?? {}),
            [name]: value,
          },
        },
      }));
    },

    initThreadVars: (threadId, vars) => {
      set((state) => ({
        threadVars: {
          ...state.threadVars,
          [threadId]: { ...vars },
        },
      }));
    },

    setThreadOutVar: (threadId, name, value) => {
      set((state) => ({
        threadOutVars: {
          ...state.threadOutVars,
          [threadId]: {
            ...(state.threadOutVars[threadId] ?? {}),
            [name]: value,
          },
        },
      }));
    },

    initThreadOutVars: (threadId, vars) => {
      set((state) => ({
        threadOutVars: {
          ...state.threadOutVars,
          [threadId]: { ...vars },
        },
      }));
    },

    // 终端操作
    appendTerminalOutput: (threadId, text) => {
      set((state) => {
        const currentOutput = state.terminalOutputs[threadId] || '';
        let newOutput = currentOutput + text;
        
        // 限制长度
        if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
          newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
        }
        
        return {
          terminalOutputs: {
            ...state.terminalOutputs,
            [threadId]: newOutput,
          },
        };
      });
    },

    clearTerminalOutputs: () => {
      set({ terminalOutputs: {} });
    },

    addTerminalTab: (tab) => {
      set((state) => ({
        terminalTabs: [...state.terminalTabs, tab],
      }));
    },

    updateTerminalTab: (threadId, updates) => {
      set((state) => ({
        terminalTabs: state.terminalTabs.map((t) =>
          t.threadId === threadId ? { ...t, ...updates } : t,
        ),
      }));
    },
  }));
}
