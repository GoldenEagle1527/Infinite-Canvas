import type { NodeType, NodeData } from '@/types';
import { generateVarId } from './idGenerator';

/**
 * 根据节点类型返回默认标签名
 */
export function getDefaultLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'condition':
      return '条件判断';
    case 'loop':
      return '循环';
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
      // 事件开始节点无输入变量，有一个默认输出
      baseData.outputVars = [
        { id: generateVarId(), name: 'trigger', type: 'boolean', description: '触发信号' },
      ];
      break;

    case 'condition':
      // 条件判断节点，初始化条件配置
      baseData.conditionConfig = {
        expression: 'true',
        trueHandleId: 'condition-true',
        falseHandleId: 'condition-false',
      };
      break;

    case 'loop':
      // 循环节点，初始化循环配置
      baseData.loopConfig = {
        mode: 'count',
        countExpression: '10',
        iteratorVarName: 'i',
      };
      break;

    case 'normal':
      // 普通节点，默认空代码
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
