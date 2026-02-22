/**
 * 节点工具函数（简化版 - 适配新 JS 文件架构）
 * 
 * 移除了 inputVars/outputVars/threadVariables 相关的默认数据生成
 * 现在只提供基础的辅助函数
 */

import type { NodeType } from '@/types';

/**
 * 根据节点类型返回默认标签名
 */
export function getDefaultLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'execute':
      return '执行画布';
    case 'jump':
      return '跳转节点';
    case 'normal':
      return '普通节点';
    default:
      return '未知节点';
  }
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
