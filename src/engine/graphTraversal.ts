/**
 * 图遍历算法
 *
 * 提供从指定节点出发获取下游节点、环检测、拓扑排序等功能。
 */

import type { FlowNode, FlowEdge } from '@/types';

/**
 * 从指定节点出发，获取下游直接连接的节点列表
 *
 * @param nodeId - 当前节点 ID
 * @param edges - 所有边
 * @param nodes - 所有节点
 * @param sourceHandleId - 可选，指定从哪个输出端点出发（用于条件分支）
 * @returns 下游节点数组（保持连线顺序）
 */
export function getDownstreamNodes(
  nodeId: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
  sourceHandleId?: string,
  includeJumpBack: boolean = true,
): FlowNode[] {
  // 过滤出从当前节点出发的边
  const outEdges = edges.filter((e) => {
    if (e.source !== nodeId) return false;
    // 如果指定了 sourceHandleId，则只匹配该端点的边
    if (sourceHandleId !== undefined && e.sourceHandle !== sourceHandleId) return false;
    // 如果不包含跳转回边，则过滤掉 isJumpBack 边
    if (!includeJumpBack && e.data?.isJumpBack) return false;
    return true;
  });

  // 根据边找到下游节点
  const downstream: FlowNode[] = [];
  for (const edge of outEdges) {
    const targetNode = nodes.find((n) => n.id === edge.target);
    if (targetNode) {
      downstream.push(targetNode);
    }
  }

  return downstream;
}

/**
 * 检测图中是否存在循环（从指定节点出发的 DFS）
 *
 * 注意：跳转回边（isJumpBack）是合法的跳转，不算环，因此在环检测时会被忽略。
 *
 * @param startNodeId - 起始节点 ID
 * @param edges - 所有边
 * @param nodes - 所有节点
 * @returns 如果有循环返回循环路径（节点 ID 数组），否则返回 null
 */
export function detectCycle(
  startNodeId: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
): string[] | null {
  const visited = new Set<string>();
  const recursionStack = new Set<string>();
  const path: string[] = [];

  function dfs(nodeId: string): string[] | null {
    visited.add(nodeId);
    recursionStack.add(nodeId);
    path.push(nodeId);

    // 获取下游节点时排除跳转回边（isJumpBack = false）
    const downstream = getDownstreamNodes(nodeId, edges, nodes, undefined, false);
    for (const next of downstream) {
      if (!visited.has(next.id)) {
        const cycle = dfs(next.id);
        if (cycle) return cycle;
      } else if (recursionStack.has(next.id)) {
        // 找到循环，提取循环路径
        const cycleStart = path.indexOf(next.id);
        return [...path.slice(cycleStart), next.id];
      }
    }

    path.pop();
    recursionStack.delete(nodeId);
    return null;
  }

  return dfs(startNodeId);
}

/**
 * 获取从起始节点到所有可达节点的拓扑排序
 *
 * 使用 Kahn 算法（BFS），只对从 startNodeId 可达的子图排序。
 *
 * @param startNodeId - 起始节点 ID
 * @param edges - 所有边
 * @param nodes - 所有节点
 * @returns 拓扑排序后的节点数组
 */
export function topologicalSort(
  startNodeId: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
): FlowNode[] {
  // 1. 收集从 startNodeId 可达的所有节点
  const reachable = new Set<string>();
  const queue: string[] = [startNodeId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reachable.has(current)) continue;
    reachable.add(current);
    const downstream = getDownstreamNodes(current, edges, nodes);
    for (const next of downstream) {
      if (!reachable.has(next.id)) {
        queue.push(next.id);
      }
    }
  }

  // 2. 在可达子图上计算入度
  const inDegree = new Map<string, number>();
  for (const id of reachable) {
    inDegree.set(id, 0);
  }
  for (const edge of edges) {
    if (reachable.has(edge.source) && reachable.has(edge.target)) {
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  // 3. Kahn 算法
  const sorted: FlowNode[] = [];
  const kahnQueue: string[] = [];

  for (const [id, degree] of inDegree) {
    if (degree === 0) {
      kahnQueue.push(id);
    }
  }

  while (kahnQueue.length > 0) {
    const currentId = kahnQueue.shift()!;
    const currentNode = nodes.find((n) => n.id === currentId);
    if (currentNode) {
      sorted.push(currentNode);
    }

    const downstream = getDownstreamNodes(currentId, edges, nodes);
    for (const next of downstream) {
      if (!reachable.has(next.id)) continue;
      const newDegree = (inDegree.get(next.id) ?? 1) - 1;
      inDegree.set(next.id, newDegree);
      if (newDegree === 0) {
        kahnQueue.push(next.id);
      }
    }
  }

  return sorted;
}
