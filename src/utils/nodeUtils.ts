import type { NodeType, NodeData } from '@/types';
import { generateMainFunctionTemplate } from './functionParser';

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
