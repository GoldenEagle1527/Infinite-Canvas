/**
 * 编译缓存管理
 *
 * 基于内容哈希（SHA-256）缓存已编译的结果，
 * 避免对未修改的流程图重复编译。
 */

import * as crypto from 'crypto';
import type { CacheEntry } from './types';

export class CompileCache {
  private cache = new Map<string, CacheEntry>();

  /**
   * 根据 startNodeId 和 contentHash 查找缓存条目
   *
   * @param startNodeId - 起始节点 ID
   * @param contentHash - 内容哈希（由 computeContentHash 生成）
   * @returns 匹配的缓存条目，若未命中则返回 null
   */
  get(startNodeId: string, contentHash: string): CacheEntry | null {
    const entry = this.cache.get(startNodeId);
    if (entry && entry.contentHash === contentHash) {
      return entry;
    }
    return null;
  }

  /**
   * 存储编译缓存条目
   *
   * @param startNodeId - 起始节点 ID
   * @param entry       - 缓存条目
   */
  set(startNodeId: string, entry: CacheEntry): void {
    this.cache.set(startNodeId, entry);
  }

  /**
   * 使指定起始节点的缓存失效
   *
   * @param startNodeId - 起始节点 ID
   */
  invalidate(startNodeId: string): void {
    this.cache.delete(startNodeId);
  }

  /**
   * 清空所有缓存
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * 获取当前缓存条目数量
   */
  get size(): number {
    return this.cache.size;
  }
}

/**
 * 计算节点和边的内容哈希（SHA-256）
 *
 * 对于已过滤为可达节点的数组，计算其代码、输入变量、输出变量、
 * 节点类型和闪回配置以及边拓扑结构的哈希。
 *
 * @param nodes - 可达节点数组（已过滤）
 * @param edges - 可达边数组（已过滤）
 * @returns SHA-256 十六进制哈希字符串
 */
export function computeContentHash(nodes: any[], edges: any[]): string {
  const content = JSON.stringify({
    nodes: nodes.map((n) => ({
      id: n.id,
      code: n.data?.code,
      inputVars: n.data?.inputVars,
      outputVars: n.data?.outputVars,
      nodeType: n.data?.nodeType,
      flashbackConfig: n.data?.flashbackConfig,
    })),
    edges: edges.map((e) => ({
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle,
      data: e.data,
    })),
  });
  return crypto.createHash('sha256').update(content).digest('hex');
}
