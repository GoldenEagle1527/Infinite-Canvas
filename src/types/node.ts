import { Node, Edge } from 'reactflow';
import type { FunctionSignature } from '@/utils/functionParser';

// 端点位置枚举 - 8个端点
export enum HandlePosition {
  TopLeft = 'top-left',
  TopCenter = 'top-center',
  TopRight = 'top-right',
  MiddleLeft = 'middle-left',
  MiddleRight = 'middle-right',
  BottomLeft = 'bottom-left',
  BottomCenter = 'bottom-center',
  BottomRight = 'bottom-right',
}

// 变量类型
export type VariableType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array'
  | 'map'
  | 'set';

// 输入变量 - 支持手动填写或引用上游节点的输出变量
export interface InputVariable {
  id: string;
  name: string;                        // 本节点中使用的变量名
  type: VariableType;                  // 变量类型
  source: InputVariableSource;         // 值来源
  description?: string;                // 可选描述，用于代码智能提示
  required?: boolean;                  // 是否为必填变量，默认为 false
}

// 输入变量的值来源
export type InputVariableSource =
  | { type: 'manual'; value: string }                          // 手动填写默认值
  | { type: 'upstream'; nodeId: string; variableName: string } // 引用上游节点输出
  | { type: 'env'; variableName: string };                     // 环境变量

// 输出变量
export interface OutputVariable {
  id: string;
  name: string;           // 输出变量名，在代码中通过 setOutput 设置
  type: VariableType;     // 变量类型
  description?: string;   // 可选描述
}

// 线程变量定义（event-start 节点的变量池）
export interface ThreadVariable {
  id: string;
  name: string;
  type: VariableType;
  defaultValue: string;  // JSON 字符串
  description?: string;  // 可选描述，用于代码智能提示
  required?: boolean;    // 是否为必填变量，默认为 false
}

// 线程输出变量定义（event-start 节点的输出变量池）
export interface ThreadOutVariable {
  id: string;
  name: string;
  type: VariableType;
  defaultValue: string;  // JSON 字符串
  description?: string;  // 可选描述，用于代码智能提示
}

// 全局变量定义
export interface GlobalVariable {
  id: string;
  name: string;
  type: VariableType;     // 变量类型
  defaultValue: string;   // JSON 字符串
}

// 节点类型
export type NodeType =
  | 'event-start'        // 事件开始 - 执行入口
  | 'flashback'          // 闪回 - 跳回指定普通节点
  | 'normal'             // 普通节点 - 自定义 JS 代码
  | 'execute';           // 执行画布节点

// 节点执行状态（用于可视化反馈）
export type NodeExecutionStatus = 'idle' | 'running' | 'completed' | 'error' | 'skipped';

// 闪回目标来源（只支持静态模式）
export type FlashbackTargetSource = {
  type: 'static';
  targetNodeId: string;
};

// 闪回配置
export interface FlashbackConfig {
  targetSource: FlashbackTargetSource;  // 目标节点来源
  maxJumps: number;                     // 闪回节点自身的最大跳转次数，默认 10
  maxTargetHits: number;                // 目标节点最大被跳转到的次数，0 = 无限制，默认 0
}

// 执行画布节点配置
export interface ExecuteConfig {
  /** 目标项目 ID */
  targetProjectId: string;
  /** 目标项目名称 (用于显示) */
  targetProjectName: string;
  /** 选中的版本 ID */
  targetVersionId: string;
  /** 选中的版本号 (用于显示) */
  targetVersionNumber: number;
  /** 编译产物文件的绝对路径 */
  compiledFilePath: string;
  /** 从版本快照中读取的 threadVars 元数据 */
  remoteThreadVars: Array<{
    name: string;
    type: VariableType;
    defaultValue: string;
    description?: string;
  }>;
  /** 从版本快照中读取的 threadOutVars 元数据 */
  remoteThreadOutVars: Array<{
    name: string;
    type: VariableType;
    defaultValue: string;
    description?: string;
  }>;
}

// 节点自定义数据
export interface NodeData {
  label: string;
  inputVars: InputVariable[];
  outputVars: OutputVariable[];
  code: string;
  nodeType: NodeType;
  executionStatus: NodeExecutionStatus;
  // 缓存解析的函数签名
  functionSignature?: FunctionSignature;
  // 类型特有配置
  flashbackConfig?: FlashbackConfig;
  executeConfig?: ExecuteConfig;       // 执行画布配置（仅 execute 节点使用）
  // 线程变量池（仅 event-start 节点使用）
  threadVariables?: ThreadVariable[];
  // 线程输出变量池（仅 event-start 节点使用）
  threadOutVars?: ThreadOutVariable[];
}

// Edge 数据
export interface EdgeData {
  isFlashbackLink?: boolean;
}

// 类型别名
export type FlowNode = Node<NodeData>;
export type FlowEdge = Edge<EdgeData>;

// 序列化格式 (保存/加载)
export interface FlowDocument {
  version: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  environmentVariables: GlobalVariable[];
  viewport: { x: number; y: number; zoom: number };
  metadata: {
    name: string;
    createdAt: string;
    updatedAt: string;
  };
  /** 关联的项目信息（可选） */
  project?: {
    id: string;
    name: string;
    description: string;
  };
}

// 工作流版本快照
export interface WorkflowVersion {
  /** 版本唯一标识，格式: wf-{projectId}-v{number} */
  id: string;
  /** 所属项目 ID */
  projectId: string;
  /** 版本号（自增） */
  versionNumber: number;
  /** 版本说明 */
  description: string;
  /** 发布时间 ISO 字符串 */
  publishedAt: string;
  /** 工作流完整快照 */
  snapshot: {
    nodes: FlowNode[];
    edges: FlowEdge[];
    environmentVariables: GlobalVariable[];
  };
}
