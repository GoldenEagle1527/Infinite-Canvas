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
  | 'execute'            // 执行画布节点
  | 'jump';              // 跳转节点

// ─── 跳转模式 ─────────────────────────────────────────────────────
export type JumpMode = 'condition' | 'count';

// ─── 跳转配置 ─────────────────────────────────────────────────────
export interface JumpConfig {
  /** 跳转模式：条件跳转 或 计数跳转 */
  mode: JumpMode;
  /** 跳转目标节点ID（上游节点） */
  targetNodeId: string;
  /** 跳转次数（仅计数模式使用） */
  maxCount?: number;
}

// ─── 节点执行状态 ─────────────────────────────────────────────────
export type NodeExecutionStatus = 'idle' | 'running' | 'completed' | 'error' | 'skipped';

// ─── 执行画布节点配置 ─────────────────────────────────────────────
// 保留 execute 节点配置（简化版）

// 新增：入参映射条目
export interface InputMapping {
  /** 子工作流的 input 字段名 */
  targetField: string;
  /** 值来源类型 */
  sourceType: 'input' | 'vars' | 'literal';
  /** 来源字段名（input.xxx 或 vars.get("xxx")）或字面量值 */
  sourceValue: string;
}

// 新增：出参映射条目
export interface OutputMapping {
  /** 子工作流的 output 字段名 */
  sourceField: string;
  /** 写回目标类型 */
  targetType: 'vars' | 'output';
  /** 写回的变量名或 output 字段名 */
  targetName: string;
}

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
  /** 入参映射：父画布变量 → 子工作流 input */
  inputMapping?: InputMapping[];
  /** 出参映射：子工作流 output → 父画布变量 */
  outputMapping?: OutputMapping[];
  /** 子工作流的 Input Schema 快照（用于 UI 展示） */
  targetInputSchema?: IOField[];
  /** 子工作流的 Output Schema 快照（用于 UI 展示） */
  targetOutputSchema?: IOField[];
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
  /** 跳转配置（仅 jump 节点使用） */
  jumpConfig?: JumpConfig;
}

// ─── Edge 数据 ─────────────────────────────────────────────────────
export interface EdgeData {
  /** 是否是跳转回边（替代原 isLoop） */
  isJumpBack?: boolean;
  /** 连线颜色 */
  color?: string;
}

// ─── 类型别名 ─────────────────────────────────────────────────────
export type FlowNode = Node<NodeData>;
export type FlowEdge = Edge<EdgeData>;

// ─── IO Schema & 变量池 ───────────────────────────────────────────

/** IO Schema 字段定义 */
export interface IOField {
  /** 字段名 */
  name: string;
  /** 字段类型 */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  /** 字段描述（可选） */
  description?: string;
  /** 默认值（JSON 字符串） */
  defaultValue?: string;
  /** 是否必填（仅 input） */
  required?: boolean;
}

/** 变量池条目 */
export interface VarDeclaration {
  /** 变量名（唯一标识） */
  name: string;
  /** 变量描述（可选，用于 API 文档） */
  description?: string;
  /** 首次 vars.set 的默认值表达式（字符串形式，自动解析） */
  defaultValue?: string;
  /** 变量类型（根据默认值推断） */
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'unknown';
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
  /** 输入参数 schema（用于 API 文档） */
  inputSchema?: IOField[];
  /** 输出参数 schema（用于 API 文档） */
  outputSchema?: IOField[];
}
