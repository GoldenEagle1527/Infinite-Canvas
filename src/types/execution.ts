// 每个节点执行后的输出结果
// 外层 key 为 nodeId，内层 key 为输出变量名
export type NodeOutputResults = Record<string, Record<string, any>>;

export interface ExecutionContext {
  nodeOutputs: NodeOutputResults;
  globalVars: Record<string, any>;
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
}
