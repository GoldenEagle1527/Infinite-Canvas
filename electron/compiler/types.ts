/**
 * 编译器类型定义
 *
 * 定义编译器相关的所有类型，包括编译输入、编译结果、编译错误和编译缓存条目。
 *
 * 注意：此文件运行在主进程，不能使用 @/ 别名或引用 src/ 目录，
 * 因此将必要的类型内联定义（与 nodeWorker.ts 的做法一致）。
 */

// ─── 内联节点数据类型（与 src/types/node.ts 保持一致） ───────────────────────

export interface InlineInputVariable {
  id: string;
  name: string;
  type: string;
  source:
    | { type: 'manual'; value: string }
    | { type: 'upstream'; nodeId: string; variableName: string }
    | { type: 'env'; variableName: string };
}

export interface InlineOutputVariable {
  id: string;
  name: string;
  type: string;
  description?: string;
}

// 闪回配置（只支持静态模式）
export interface InlineFlashbackConfig {
  targetSource: { type: 'static'; targetNodeId: string };
  maxJumps: number;
  maxTargetHits: number;
}

// 执行画布节点配置
export interface InlineExecuteConfig {
  targetProjectId: string;
  targetProjectName: string;
  targetVersionId: string;
  targetVersionNumber: number;
  compiledFilePath: string;
  remoteThreadVars: Array<{
    name: string;
    type: string;
    defaultValue: string;
    description?: string;
  }>;
  remoteThreadOutVars: Array<{
    name: string;
    type: string;
    defaultValue: string;
    description?: string;
  }>;
}

export interface InlineNodeData {
  label: string;
  inputVars: InlineInputVariable[];
  outputVars: InlineOutputVariable[];
  code: string;
  nodeType: 'event-start' | 'flashback' | 'normal' | 'execute';
  executionStatus: string;
  dynamicPorts?: Array<{ id: string; label?: string }>;
  flashbackConfig?: InlineFlashbackConfig;
  executeConfig?: InlineExecuteConfig;
}

export interface InlineFlowNode {
  id: string;
  data: InlineNodeData;
  [key: string]: any;
}

export interface InlineFlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  data?: { isFlashbackLink?: boolean; [key: string]: any };
  [key: string]: any;
}

// 编译输入
export interface CompileInput {
  startNodeId: string;
  nodes: InlineFlowNode[];
  edges: InlineFlowEdge[];
  envVars: Record<string, any>;
  threadVars: Record<string, any>;
  threadOutVars: Record<string, any>;
  standalone?: boolean; // 是否生成独立可执行的 JS 文件（可直接用 node 运行）
}

// 编译结果
export interface CompileResult {
  success: boolean;
  jsCode?: string;
  errors?: CompileError[];
  contentHash?: string;
  fromCache?: boolean; // 标识是否来自缓存
}

// 编译错误
export interface CompileError {
  nodeId: string;
  nodeName: string;
  message: string;
  line?: number;
  column?: number;
}

// 编译缓存条目
export interface CacheEntry {
  contentHash: string;
  jsCode: string;
  compiledAt: number;
}
