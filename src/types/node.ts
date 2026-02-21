import { Node, Edge } from 'reactflow';

// ─── 动态端口 ─────────────────────────────────────────────────────
// 保留，用于分支路由和循环（从函数体中的 __ports__ 解析）
export interface DynamicPort {
  id: string;           // 端口 ID（如 'loop', 'exit', 'fail'）
  label?: string;       // 端口显示标签
}

// ─── 节点类型 ─────────────────────────────────────────────────────
export type NodeType =
  | 'event-start'        // 事件开始 - 执行入口（函数体为空）
  | 'normal'             // 普通节点 - 用户代码
  | 'execute';           // 执行画布节点

// ─── 节点执行状态 ─────────────────────────────────────────────────
export type NodeExecutionStatus = 'idle' | 'running' | 'completed' | 'error' | 'skipped';

// ─── 执行画布节点配置 ─────────────────────────────────────────────
// 保留 execute 节点配置（简化版）
export interface ExecuteConfig {
  /** 目标项目 ID */
  targetProjectId: string;
  /** 目标项目名称 (用于显示) */
  targetProjectName: string;
  /** 目标版本 ID */
  targetVersionId: string;
  /** 目标版本号 (用于显示) */
  targetVersionNumber: number;
  /** 编译产物文件路径 */
  compiledFilePath: string;
}

// ─── 节点数据 ─────────────────────────────────────────────────────
export interface NodeData {
  /** 节点显示名称（JSDoc @node 标记） */
  label: string;
  /** 节点类型（JSDoc @type 标记） */
  nodeType: NodeType;
  /** 节点执行状态（用于可视化反馈） */
  executionStatus: NodeExecutionStatus;
  /** 节点函数体代码（不含函数声明和花括号） */
  code: string;
  /** 动态端口列表（从代码中的 __ports__ 解析） */
  dynamicPorts?: DynamicPort[];
  /** 执行画布配置（仅 execute 节点使用） */
  executeConfig?: ExecuteConfig;
}

// ─── Edge 数据 ─────────────────────────────────────────────────────
export interface EdgeData {
  /** 是否循环回边 */
  isLoop?: boolean;
}

// ─── 类型别名 ─────────────────────────────────────────────────────
export type FlowNode = Node<NodeData>;
export type FlowEdge = Edge<EdgeData>;

// ─── 变量类型 ─────────────────────────────────────────────────────
export type VariableType = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'set' | 'map';

// vars Map 条目
export interface VarEntry {
  key: string;
  value: any;
}

// 全局变量（兼容旧版本 functionParser）
export interface GlobalVariable {
  name: string;
  type: VariableType;
  defaultValue: string;
  description?: string;
}

// ─── 工作流版本快照 ───────────────────────────────────────────────
// 保留版本控制支持，但简化快照格式
export interface WorkflowVersion {
  /** 版本唯一标识 */
  id: string;
  /** 所属项目 ID */
  projectId: string;
  /** 版本号（自增） */
  versionNumber: number;
  /** 版本说明 */
  description: string;
  /** 发布时间 ISO 字符串 */
  publishedAt: string;
  /** JS 文件内容快照 */
  jsFileContent: string;
}
