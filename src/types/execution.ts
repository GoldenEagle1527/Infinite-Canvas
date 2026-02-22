// 每个节点执行后的输出结果
// 外层 key 为 nodeId，内层 key 为输出变量名
export type NodeOutputResults = Record<string, Record<string, any>>;

export interface ExecutionContext {
  nodeOutputs: NodeOutputResults;
  logs: ExecutionLog[];
  currentNodeId: string | null;
  status: 'idle' | 'running' | 'completed' | 'error';
  error?: string;
}

export interface ExecutionLog {
  timestamp: number;
  nodeId: string;
  nodeName: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  threadId?: string;         // 所属线程ID（已废弃，保留用于日志显示）
  startNodeName?: string;    // 起始节点名称
  isSystem?: boolean;        // 是否为系统日志（事件并发、跳转、闪回等）
}

// ─── 编译相关类型 ─────────────────────────────────────────────────────────────

// 编译错误
export interface CompileError {
  nodeId: string;
  nodeName: string;
  message: string;
  line?: number;
  column?: number;
}

// 编译结果（用于前端显示）
export interface CompileResult {
  success: boolean;
  errors?: CompileError[];
  contentHash?: string;
}

// ─── Worker 消息类型（扁平格式，与 runner.ts 发送的格式对齐） ─────────────────

// Worker 启动消息（传给 IPC 的格式）
export interface WorkerStartMessage {
  type: 'start';
  payload: {
    threadId: string;
    startNodeId: string;
    startNodeName: string;
    nodes: any[];
    edges: any[];
    envVars: Record<string, any>;
  };
}

// Worker 停止消息
export interface WorkerStopMessage {
  type: 'stop';
}

export type WorkerInMessage = WorkerStartMessage | WorkerStopMessage;

/**
 * Worker 发回主线程的消息（扁平结构，与 runner.ts 实际发送格式一致）
 *
 * runner.ts 发送扁平消息，例如：
 *   { type: 'node-status', nodeId, status, threadId }
 *   { type: 'log', nodeId, nodeName, level, message, threadId, startNodeName }
 *   { type: 'node-output', nodeId, output, threadId }
 *   { type: 'var-update', threadId, varName, value }
 *   { type: 'outvar-update', threadId, varName, value }
 *   { type: 'completed', threadId }
 *   { type: 'error', threadId, message, nodeId? }
 *   { type: 'compile-error', threadId, errors }  (由 executionHandlers 生成)
 */
export type WorkerOutMessage =
  | {
      type: 'node-status';
      threadId: string;
      nodeId: string;
      status: string;
    }
  | {
      type: 'log';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
      level: string;
      message: string;
      startNodeName: string;
      isSystem?: boolean;
    }
  | {
      type: 'node-output';
      threadId: string;
      nodeId: string;
      output: Record<string, any>;
    }
  | {
      type: 'stream-write';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
      text: string;
    }
  | {
      type: 'stream-end';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
    }
  | {
      type: 'completed';
      threadId: string;
    }
  | {
      type: 'error';
      threadId: string;
      message: string;
      nodeId?: string;
    }
  | {
      type: 'compile-error';
      threadId: string;
      errors: CompileError[];
    };
