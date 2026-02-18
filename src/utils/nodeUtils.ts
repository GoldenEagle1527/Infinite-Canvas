import type { NodeType, NodeData } from '@/types';
import { generateMainFunctionTemplate } from './functionParser';

/**
 * Port 枚举对象 - 用于端口路由和沙箱注入
 */
export const PORT_ENUM = {
  TOP_LEFT: "top-left",
  TOP: "top-center",
  TOP_CENTER: "top-center",
  TOP_RIGHT: "top-right",
  LEFT: "middle-left",
  MIDDLE_LEFT: "middle-left",
  RIGHT: "middle-right",
  MIDDLE_RIGHT: "middle-right",
  BOTTOM_LEFT: "bottom-left",
  BOTTOM: "bottom-center",
  BOTTOM_CENTER: "bottom-center",
  BOTTOM_RIGHT: "bottom-right",
} as const;

/**
 * 有效的端口 ID 集合
 */
const VALID_HANDLE_IDS = new Set([
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
]);

/**
 * 标准化端口 ID - 支持位置词交换
 * 例如: "left-bottom" -> "bottom-left", "right-top" -> "top-right"
 * @param value - 待标准化的端口名
 * @returns 标准化后的端口名，如果无法识别则返回 null
 */
export function normalizeHandleId(value: string): string | null {
  const normalized = value.trim().toLowerCase();

  // 直接匹配
  if (VALID_HANDLE_IDS.has(normalized)) return normalized;

  // 尝试交换位置词
  const parts = normalized.split("-");
  if (parts.length === 2) {
    const swapped = `${parts[1]}-${parts[0]}`;
    if (VALID_HANDLE_IDS.has(swapped)) return swapped;
  }

  return null; // 无法识别
}

/**
 * 检查值是否为有效的端口位置
 * @param value - 待检查的值
 * @returns 是否为有效端口名
 */
export function isValidHandlePosition(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return normalizeHandleId(value) !== null;
}

/**
 * 根据节点类型返回默认标签名
 */
export function getDefaultLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'flashback':
      return '闪回';
    case 'execute':
      return '执行画布';
    case 'normal':
      return '普通节点';
    default:
      return '未知节点';
  }
}

/**
 * 创建默认节点数据的工厂函数
 */
export function createDefaultNodeData(nodeType: NodeType, label?: string): NodeData {
  const baseData: NodeData = {
    label: label ?? getDefaultLabel(nodeType),
    inputVars: [],
    outputVars: [],
    code: '',
    nodeType,
    executionStatus: 'idle',
  };

  switch (nodeType) {
    case 'event-start':
      // 事件开始节点无输入变量和输出变量，但有线程变量池
      baseData.threadVariables = [];
      baseData.threadOutVars = [];
      break;

    case 'flashback':
      // 闪回节点，初始化闪回配置
      baseData.flashbackConfig = {
        targetSource: { type: 'static', targetNodeId: '' },
        maxJumps: 10,
        maxTargetHits: 0,
      };
      break;

    case 'execute':
      // 执行画布节点，初始化空的执行配置
      baseData.executeConfig = {
        targetProjectId: '',
        targetProjectName: '',
        targetVersionId: '',
        targetVersionNumber: 0,
        compiledFilePath: '',
        remoteThreadVars: [],
        remoteThreadOutVars: [],
      };
      break;

    case 'normal':
      // 普通节点，使用 main 函数模板
      baseData.code = generateMainFunctionTemplate();
      break;
  }

  return baseData;
}

/**
 * 计算节点宽度（基于标签长度，最小120px，最大300px）
 */
export function calculateNodeWidth(label: string): number {
  // 中文字符宽度约14px，英文约8px
  const charWidth = label.split('').reduce((width, char) => {
    // 中文及全角字符
    if (/[\u4e00-\u9fff\uff00-\uffef]/.test(char)) {
      return width + 14;
    }
    return width + 8;
  }, 0);

  // 加上左右内边距 (约40px)
  const totalWidth = charWidth + 40;

  return Math.max(120, Math.min(300, totalWidth));
}
