// 每个节点执行后的输出结果
// 外层 key 为 nodeId，内层 key 为输出变量名
export type NodeOutputResults = Record<string, Record<string, any>>;

export interface ExecutionContext {
  nodeOutputs: NodeOutputResults;
  logs: ExecutionLog[];
  currentNodeId: string | null;
  status: 'idle' | 'running' | 'completed' | 'error';
  error?: string;
  // 闪回和目标节点计数器
  targetNodeHitCounts: Record<string, number>;  // nodeId -> 目标节点被跳转到的次数
  flashbackJumpCounts: Record<string, number>;  // nodeId -> 闪回已跳转次数
}

export interface ExecutionLog {
  timestamp: number;
  nodeId: string;
  nodeName: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  threadId?: string;         // 新增：所属线程ID
  startNodeName?: string;    // 新增：起始节点名称
}

// 执行线程状态
export interface ExecutionThread {
  threadId: string;
  startNodeId: string;
  startNodeName: string;
  status: 'running' | 'completed' | 'error';
  error?: string;
}

// Worker 启动消息
export interface WorkerStartMessage {
  type: 'start';
  payload: {
    threadId: string;
    startNodeId: string;
    startNodeName: string;
    nodes: any[];                      // 序列化后的节点数据
    edges: any[];                      // 序列化后的边数据
    envVars: Record<string, any>;      // 环境变量（只读）
    threadVars: Record<string, any>;   // 线程变量池初始值
    threadOutVars: Record<string, any>; // 线程输出变量池初始值
  };
}

// Worker 停止消息
export interface WorkerStopMessage {
  type: 'stop';
}

export type WorkerInMessage = WorkerStartMessage | WorkerStopMessage;

// Worker 发回主线程的消息
export type WorkerOutMessage =
  | { type: 'node-status'; threadId: string; payload: { nodeId: string; status: string } }
  | { type: 'log'; threadId: string; payload: ExecutionLog }
  | { type: 'node-output'; threadId: string; payload: { nodeId: string; outputs: Record<string, any> } }
  | { type: 'var-update'; threadId: string; payload: { name: string; value: any } }
  | { type: 'outvar-update'; threadId: string; payload: { name: string; value: any } }
  | { type: 'completed'; threadId: string; payload: null }
  | { type: 'error'; threadId: string; payload: { message: string } };
