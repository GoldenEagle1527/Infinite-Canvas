import { createStore, type StoreApi } from "zustand/vanilla";
import type { ExecutionContext, ExecutionLog, CompileError } from "@/types";

export interface ExecutionStore {
  context: ExecutionContext;
  isRunning: boolean;

  // 编译状态管理
  compileStatus: "idle" | "compiling" | "compiled" | "error";
  compileErrors: CompileError[];
  lastCompileHash: string | null;

  // 终端输出
  terminalOutput: string; // 累积的终端文本
  hideSystemLogs: boolean; // 是否隐藏系统日志
  streamLineStartedByThread: Map<string, boolean>; // 按线程ID跟踪流式行状态

  // 编译控制
  setCompiling: () => void;
  setCompiled: (contentHash: string) => void;
  setCompileError: (errors: CompileError[]) => void;

  // 执行控制
  startExecution: () => void;
  stopExecution: () => void;

  // 状态更新（由执行引擎调用）
  setCurrentNode: (nodeId: string | null) => void;
  addLog: (log: ExecutionLog) => void;
  setNodeOutput: (nodeId: string, outputs: Record<string, unknown>) => void;
  appendStreamText: (nodeId: string | null, nodeName: string, text: string, threadId?: string) => void;
  endStream: (nodeId: string | null, nodeName: string, threadId?: string) => void;
  setError: (error: string) => void;
  setCompleted: () => void;

  // 重置
  resetExecution: () => void;
  clearLogs: () => void;

  // 日志过滤
  toggleSystemLogs: () => void;
}

export type ExecutionStoreApi = StoreApi<ExecutionStore>;

function createInitialContext(): ExecutionContext {
  return {
    nodeOutputs: {},
    logs: [],
    currentNodeId: null,
    status: "idle",
  };
}

// 终端输出最大长度限制（500KB）
const MAX_TERMINAL_OUTPUT_LENGTH = 500 * 1024;

// 格式化日志为终端文本行
function formatLogAsTerminalLine(
  log: ExecutionLog,
  hideSystemLogs: boolean,
): string {
  // 如果需要隐藏系统日志且当前日志是系统日志，返回空字符串
  if (hideSystemLogs && log.isSystem) {
    return "";
  }

  const d = new Date(log.timestamp);
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  const time = `${h}:${m}:${s}.${ms}`;

  const levelIcon =
    log.level === "error" ? "❌" : log.level === "warn" ? "⚠️" : "ℹ️";
  return `[${time}] ${levelIcon} [${log.nodeName}] ${log.message}\n`;
}

export function createExecutionStore() {
  return createStore<ExecutionStore>((set) => ({
    context: createInitialContext(),
    isRunning: false,
    compileStatus: "idle",
    compileErrors: [],
    lastCompileHash: null,
    terminalOutput: "",
    hideSystemLogs: false,
    streamLineStartedByThread: new Map<string, boolean>(),

    setCompiling: () => {
      set({
        compileStatus: "compiling",
        compileErrors: [],
      });
    },

    setCompiled: (contentHash) => {
      set({
        compileStatus: "compiled",
        compileErrors: [],
        lastCompileHash: contentHash,
      });
    },

    setCompileError: (errors) => {
      set({
        compileStatus: "error",
        compileErrors: errors,
      });
    },

    startExecution: () => {
      set({
        isRunning: true,
        context: {
          ...createInitialContext(),
          status: "running",
        },
      });
    },

    stopExecution: () => {
      set((state) => ({
        isRunning: false,
        context: {
          ...state.context,
          status: "idle",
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
      set(
        (state) => {
          // 1. 添加到结构化日志数组
          const newLogs = [...state.context.logs, log];

          // 2. 追加到终端输出（根据过滤设置）
          const newLine = formatLogAsTerminalLine(log, state.hideSystemLogs);
          let newOutput = state.terminalOutput + newLine;

          // 3. 限制长度，超过上限截断头部
          if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
            newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
          }

          return {
            context: {
              ...state.context,
              logs: newLogs,
            },
            terminalOutput: newOutput,
          };
        },
      );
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

    appendStreamText: (_nodeId, nodeName, text, threadId = 'default') => {
      set((state) => {
        let newOutput = state.terminalOutput;
        const newStreamMap = new Map(state.streamLineStartedByThread);

        // 如果是新的流式块，先添加行头（时间戳 + 节点名）
        if (!newStreamMap.get(threadId)) {
          const d = new Date();
          const h = String(d.getHours()).padStart(2, "0");
          const m = String(d.getMinutes()).padStart(2, "0");
          const s = String(d.getSeconds()).padStart(2, "0");
          const ms = String(d.getMilliseconds()).padStart(3, "0");
          const time = `${h}:${m}:${s}.${ms}`;
          newOutput += `[${time}] ℹ️ [${nodeName}] `;
        }

        // 追加文本（不换行）
        newOutput += text;

        // 限制长度
        if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
          newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
        }

        // 标记该线程的流式块已开始
        newStreamMap.set(threadId, true);

        return {
          terminalOutput: newOutput,
          streamLineStartedByThread: newStreamMap,
        };
      });
    },

    endStream: (_nodeId, _nodeName, threadId = 'default') => {
      set((state) => {
        let newOutput = state.terminalOutput;
        const newStreamMap = new Map(state.streamLineStartedByThread);

        // 如果流式块已开始，添加换行符结束
        if (newStreamMap.get(threadId)) {
          newOutput += "\n";
        }

        // 限制长度
        if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
          newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
        }

        // 清除该线程的流式状态
        newStreamMap.delete(threadId);

        return {
          terminalOutput: newOutput,
          streamLineStartedByThread: newStreamMap,
        };
      });
    },

    setError: (error) => {
      set((state) => ({
        isRunning: false,
        context: {
          ...state.context,
          status: "error",
          error,
        },
      }));
    },

    setCompleted: () => {
      set((state) => ({
        isRunning: false,
        context: {
          ...state.context,
          status: "completed",
          currentNodeId: null,
        },
      }));
    },

    resetExecution: () => {
      set({
        context: createInitialContext(),
        isRunning: false,
        compileStatus: "idle",
        compileErrors: [],
        lastCompileHash: null,
        terminalOutput: "",
        streamLineStartedByThread: new Map<string, boolean>(),
      });
    },

    clearLogs: () => {
      set((state) => ({
        context: {
          ...state.context,
          logs: [],
        },
        terminalOutput: "",
      }));
    },

    toggleSystemLogs: () => {
      set((state) => {
        const newHideSystemLogs = !state.hideSystemLogs;

        // 重新生成终端输出，应用新的过滤设置
        let newOutput = "";
        for (const log of state.context.logs) {
          newOutput += formatLogAsTerminalLine(log, newHideSystemLogs);
        }

        // 限制长度
        if (newOutput.length > MAX_TERMINAL_OUTPUT_LENGTH) {
          newOutput = newOutput.slice(-MAX_TERMINAL_OUTPUT_LENGTH);
        }

        return {
          hideSystemLogs: newHideSystemLogs,
          terminalOutput: newOutput,
        };
      });
    },
  }));
}
