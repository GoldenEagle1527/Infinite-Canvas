import { Node, Edge } from 'reactflow';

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
}

// 输入变量的值来源
export type InputVariableSource =
  | { type: 'manual'; value: string }                          // 手动填写默认值
  | { type: 'upstream'; nodeId: string; variableName: string } // 引用上游节点输出
  | { type: 'global'; variableName: string };                  // 引用画布全局变量

// 输出变量
export interface OutputVariable {
  id: string;
  name: string;           // 输出变量名，在代码中通过 setOutput 设置
  type: VariableType;     // 变量类型
  description?: string;   // 可选描述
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
  | 'condition'          // 条件判断 - if/else 分支
  | 'loop'               // 循环
  | 'normal';            // 普通节点 - 自定义 JS 代码

// 节点执行状态（用于可视化反馈）
export type NodeExecutionStatus = 'idle' | 'running' | 'completed' | 'error' | 'skipped';

// 条件判断配置
export interface ConditionConfig {
  variableName: string;  // 指定作为判断条件的输入变量名
  trueHandleId: string;  // 条件为真时使用的输出端点 ID
  falseHandleId: string; // 条件为假时使用的输出端点 ID
}

// 循环配置
export interface LoopConfig {
  mode: 'count' | 'while';
  countExpression?: string;   // count 模式: 循环次数表达式
  whileExpression?: string;   // while 模式: 继续条件表达式
  iteratorVarName: string;    // 当前迭代索引变量名，默认 'i'
}

// 节点自定义数据
export interface NodeData {
  label: string;
  inputVars: InputVariable[];
  outputVars: OutputVariable[];
  code: string;
  nodeType: NodeType;
  executionStatus: NodeExecutionStatus;
  // 类型特有配置
  conditionConfig?: ConditionConfig;
  loopConfig?: LoopConfig;
}

// 类型别名
export type FlowNode = Node<NodeData>;
export type FlowEdge = Edge;

// 序列化格式 (保存/加载)
export interface FlowDocument {
  version: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  globalVariables: GlobalVariable[];
  viewport: { x: number; y: number; zoom: number };
  metadata: {
    name: string;
    createdAt: string;
    updatedAt: string;
  };
}
