/**
 * __main__ 调度代码生成器
 * 根据解析出的节点和连接关系，生成可执行的调度代码
 */

import type { ParsedNode, ParsedEdge } from './jsFileParser';

// ==================== 类型定义 ====================

interface PortRouteInfo {
  /** 端口路由映射：端口ID -> 目标节点ID列表 */
  portRoutes: Record<string, string[]> | null;
  /** 默认下游节点ID列表（无端口路由时使用） */
  defaultDownstream: string[];
}

// ==================== 辅助函数 ====================

/**
 * 获取节点的下游节点ID列表（不考虑端口）
 */
function getDownstreamNodeIds(nodeId: string, edges: ParsedEdge[]): string[] {
  return edges
    .filter(e => e.source === nodeId)
    .map(e => e.target);
}

/**
 * 获取端口路由信息
 * @param nodeId 节点ID
 * @param edges 所有连接
 * @param reachableIds 可达节点集合（用于过滤）
 * @returns 端口路由信息
 */
function getPortRouteInfo(
  nodeId: string,
  edges: ParsedEdge[],
  reachableIds: Set<string>
): PortRouteInfo {
  const outEdges = edges.filter(e => e.source === nodeId && reachableIds.has(e.target));
  
  if (outEdges.length === 0) {
    return { portRoutes: null, defaultDownstream: [] };
  }
  
  // 检查是否有非 'default' 的端口
  const hasNonDefaultPort = outEdges.some(e => e.sourceHandle !== 'default');
  
  if (!hasNonDefaultPort) {
    // 所有边都是 default 端口，不需要端口路由
    return {
      portRoutes: null,
      defaultDownstream: outEdges.map(e => e.target)
    };
  }
  
  // 构建端口路由映射
  const portRoutes: Record<string, string[]> = {};
  for (const edge of outEdges) {
    const port = edge.sourceHandle || 'default';
    if (!portRoutes[port]) {
      portRoutes[port] = [];
    }
    portRoutes[port].push(edge.target);
  }
  
  return { portRoutes, defaultDownstream: [] };
}

/**
 * BFS 收集从起始节点可达的所有节点
 */
function collectReachableNodes(startNodeId: string, edges: ParsedEdge[]): Set<string> {
  const reachable = new Set<string>([startNodeId]);
  const queue = [startNodeId];
  
  while (queue.length > 0) {
    const current = queue.shift()!;
    const downstream = getDownstreamNodeIds(current, edges);
    
    for (const next of downstream) {
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    }
  }
  
  return reachable;
}

/**
 * 拓扑排序（Kahn 算法）
 * @param nodes 所有节点
 * @param edges 所有连接
 * @param reachableIds 可达节点集合
 * @returns 排序后的节点列表
 */
function topologicalSort(
  nodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>
): ParsedNode[] {
  // 只考虑可达节点和非循环边
  const validNodes = nodes.filter(n => reachableIds.has(n.id));
  const validEdges = edges.filter(e => 
    reachableIds.has(e.source) && 
    reachableIds.has(e.target) &&
    !e.isLoop
  );
  
  // 计算入度
  const inDegree = new Map<string, number>();
  for (const node of validNodes) {
    inDegree.set(node.id, 0);
  }
  for (const edge of validEdges) {
    inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
  }
  
  // 初始化队列（入度为0的节点）
  const queue: ParsedNode[] = [];
  for (const node of validNodes) {
    if (inDegree.get(node.id) === 0) {
      queue.push(node);
    }
  }
  
  // Kahn 算法
  const sorted: ParsedNode[] = [];
  while (queue.length > 0) {
    const node = queue.shift()!;
    sorted.push(node);
    
    // 减少下游节点的入度
    const downstream = validEdges.filter(e => e.source === node.id);
    for (const edge of downstream) {
      const targetId = edge.target;
      const newDegree = (inDegree.get(targetId) || 0) - 1;
      inDegree.set(targetId, newDegree);
      
      if (newDegree === 0) {
        const targetNode = validNodes.find(n => n.id === targetId);
        if (targetNode) {
          queue.push(targetNode);
        }
      }
    }
  }
  
  return sorted;
}

/**
 * 检查节点是否是循环头节点
 * 判断依据：节点有 'loop' 端口
 */
function isLoopNode(node: ParsedNode): boolean {
  return node.dynamicPorts.some(p => p.id === 'loop');
}

/**
 * 获取循环节点的端口分类
 * @returns { loopPorts: 循环端口列表, exitPorts: 退出端口列表 }
 */
function getLoopPortCategories(
  _node: ParsedNode,
  portRoutes: Record<string, string[]>
): { loopPorts: string[]; exitPorts: string[] } {
  const loopPorts: string[] = [];
  const exitPorts: string[] = [];
  
  for (const portId of Object.keys(portRoutes)) {
    if (portId === 'loop') {
      loopPorts.push(portId);
    } else {
      exitPorts.push(portId);
    }
  }
  
  return { loopPorts, exitPorts };
}

// ==================== 代码生成函数 ====================

/**
 * 生成 event-start 节点的代码块
 */
function generateEventStartNode(
  node: ParsedNode,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  indent: number
): string[] {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];
  const escapedLabel = node.label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  
  lines.push(`${pad}// ── ${node.label} (${node.id}) ──`);
  lines.push(`${pad}__checkStopped__();`);
  lines.push(`${pad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}__nodeComplete__("${node.id}");`);
  lines.push(`${pad}__log__("${node.id}", "${escapedLabel}", "info", "▶ 流程执行开始", true);`);
  lines.push('');
  
  // 生成下游节点
  const downstream = getDownstreamNodeIds(node.id, edges).filter(id => reachableIds.has(id));
  for (const nextId of downstream) {
    const nextNode = sortedNodes.find(n => n.id === nextId);
    if (nextNode) {
      const subLines = generateNodeBlock(
        nextNode,
        sortedNodes,
        edges,
        reachableIds,
        processedNodes,
        indent
      );
      lines.push(...subLines);
    }
  }
  
  return lines;
}

/**
 * 生成 execute 节点的代码块
 */
function generateExecuteNode(
  node: ParsedNode,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  indent: number
): string[] {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];
  const escapedLabel = node.label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  
  lines.push(`${pad}// ── 执行画布: ${node.label} (${node.id}) ──`);
  lines.push(`${pad}__checkStopped__();`);
  lines.push(`${pad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}try {`);
  
  const innerPad = '  '.repeat(indent + 1);
  lines.push(`${innerPad}await ${node.id}();`);
  lines.push(`${innerPad}__nodeComplete__("${node.id}");`);
  
  lines.push(`${pad}} catch (__err__) {`);
  lines.push(`${innerPad}__nodeError__("${node.id}");`);
  lines.push(`${innerPad}const __errMsg__ = __err__ instanceof Error ? __err__.message : String(__err__);`);
  lines.push(`${innerPad}__log__("${node.id}", "${escapedLabel}", "error", "❌ 节点执行错误: " + __errMsg__);`);
  lines.push(`${innerPad}throw __err__;`);
  lines.push(`${pad}}`);
  lines.push('');
  
  // 生成下游节点
  const downstream = getDownstreamNodeIds(node.id, edges).filter(id => reachableIds.has(id));
  for (const nextId of downstream) {
    const nextNode = sortedNodes.find(n => n.id === nextId);
    if (nextNode) {
      const subLines = generateNodeBlock(
        nextNode,
        sortedNodes,
        edges,
        reachableIds,
        processedNodes,
        indent
      );
      lines.push(...subLines);
    }
  }
  
  return lines;
}

/**
 * 生成 normal 节点（循环）的代码块
 */
function generateLoopNode(
  node: ParsedNode,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  portRoutes: Record<string, string[]>,
  indent: number
): string[] {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];
  const escapedLabel = node.label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const resultVar = `__r_${node.id}__`;
  
  const { loopPorts, exitPorts } = getLoopPortCategories(node, portRoutes);
  
  lines.push(`${pad}// ── 循环节点: ${node.label} (${node.id}) ──`);
  lines.push(`${pad}while (true) {`);
  
  const loopPad = '  '.repeat(indent + 1);
  lines.push(`${loopPad}__checkStopped__();`);
  lines.push(`${loopPad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`);
  lines.push(`${loopPad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
  lines.push(`${loopPad}try {`);
  
  const innerPad = '  '.repeat(indent + 2);
  lines.push(`${innerPad}const ${resultVar} = await ${node.id}();`);
  lines.push('');
  
  // 端口路由处理
  lines.push(`${innerPad}if (${resultVar} && typeof ${resultVar} === "object" && "__port__" in ${resultVar}) {`);
  lines.push(`${innerPad}  const __port__ = String(${resultVar}.__port__ || "default");`);
  lines.push(`${innerPad}  __log__("${node.id}", "${escapedLabel}", "info", "端口路由: " + __port__, true);`);
  lines.push(`${innerPad}  __nodeComplete__("${node.id}");`);
  lines.push('');
  
  // 收集所有端口的下游ID（用于 skip 逻辑）
  const allPortTargets = new Set<string>();
  for (const targets of Object.values(portRoutes)) {
    for (const t of targets) allPortTargets.add(t);
  }
  
  // 生成循环端口分支
  let isFirst = true;
  for (const portId of loopPorts) {
    const escapedPort = portId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const keyword = isFirst ? 'if' : '} else if';
    lines.push(`${innerPad}  ${keyword} (__port__ === "${escapedPort}") {`);
    
    // 标记其他端口的下游为 skipped
    const targets = portRoutes[portId];
    const skippedIds = Array.from(allPortTargets).filter(id => !targets.includes(id));
    for (const skippedId of skippedIds) {
      lines.push(`${innerPad}    __nodeSkip__("${skippedId}");`);
    }
    
    // 展开循环体下游节点
    for (const targetId of targets) {
      const targetNode = sortedNodes.find(n => n.id === targetId);
      if (targetNode) {
        const branchProcessed = new Set(processedNodes);
        branchProcessed.add(node.id); // 防止无限递归
        const subLines = generateNodeBlock(
          targetNode,
          sortedNodes,
          edges,
          reachableIds,
          branchProcessed,
          indent + 3
        );
        lines.push(...subLines);
      }
    }
    
    lines.push(`${innerPad}    continue;  // 回到循环顶部`);
    isFirst = false;
  }
  
  // 生成退出端口分支
  for (const portId of exitPorts) {
    const escapedPort = portId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const keyword = isFirst ? 'if' : '} else if';
    lines.push(`${innerPad}  ${keyword} (__port__ === "${escapedPort}") {`);
    
    // 标记循环端口的下游为 skipped
    const targets = portRoutes[portId];
    const skippedIds = Array.from(allPortTargets).filter(id => !targets.includes(id));
    for (const skippedId of skippedIds) {
      lines.push(`${innerPad}    __nodeSkip__("${skippedId}");`);
    }
    
    lines.push(`${innerPad}    break;  // 跳出循环`);
    isFirst = false;
  }
  
  lines.push(`${innerPad}  } else {`);
  lines.push(`${innerPad}    __log__("${node.id}", "${escapedLabel}", "warn", "端口 " + __port__ + " 没有连接", true);`);
  lines.push(`${innerPad}    break;`);
  lines.push(`${innerPad}  }`);
  
  // 无 __port__ 字段的情况
  lines.push(`${innerPad}} else {`);
  lines.push(`${innerPad}  __nodeComplete__("${node.id}");`);
  
  // 检查 default 端口
  if (portRoutes['default'] && loopPorts.includes('default')) {
    const targets = portRoutes['default'];
    const skippedIds = Array.from(allPortTargets).filter(id => !targets.includes(id));
    for (const skippedId of skippedIds) {
      lines.push(`${innerPad}  __nodeSkip__("${skippedId}");`);
    }
    // 展开 default 端口的下游
    for (const targetId of targets) {
      const targetNode = sortedNodes.find(n => n.id === targetId);
      if (targetNode) {
        const branchProcessed = new Set(processedNodes);
        branchProcessed.add(node.id);
        const subLines = generateNodeBlock(
          targetNode,
          sortedNodes,
          edges,
          reachableIds,
          branchProcessed,
          indent + 2
        );
        lines.push(...subLines);
      }
    }
    lines.push(`${innerPad}  continue;`);
  } else {
    lines.push(`${innerPad}  break;`);
  }
  
  lines.push(`${innerPad}}`);
  
  // catch 块
  lines.push(`${loopPad}} catch (__err__) {`);
  lines.push(`${innerPad}__nodeError__("${node.id}");`);
  lines.push(`${innerPad}const __errMsg__ = __err__ instanceof Error ? __err__.message : String(__err__);`);
  lines.push(`${innerPad}__log__("${node.id}", "${escapedLabel}", "error", "❌ 节点执行错误: " + __errMsg__);`);
  lines.push(`${innerPad}throw __err__;`);
  lines.push(`${loopPad}}`);
  lines.push(`${pad}}`);
  lines.push('');
  
  // while 循环外：展开所有退出端口的下游节点
  lines.push(`${pad}// ── 退出循环后的下游节点 ──`);
  for (const portId of exitPorts) {
    const targets = portRoutes[portId];
    for (const targetId of targets) {
      const targetNode = sortedNodes.find(n => n.id === targetId);
      if (targetNode) {
        const subLines = generateNodeBlock(
          targetNode,
          sortedNodes,
          edges,
          reachableIds,
          processedNodes,
          indent
        );
        lines.push(...subLines);
      }
    }
  }
  
  return lines;
}

/**
 * 生成 normal 节点（有分支）的下游代码
 */
function generateBranchNodeDownstream(
  node: ParsedNode,
  resultVar: string,
  escapedLabel: string,
  portRoutes: Record<string, string[]>,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  indent: number
): string[] {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];
  
  lines.push('');
  lines.push(`${pad}if (${resultVar} && typeof ${resultVar} === "object" && "__port__" in ${resultVar}) {`);
  lines.push(`${pad}  const __port__ = String(${resultVar}.__port__ || "default");`);
  lines.push(`${pad}  __log__("${node.id}", "${escapedLabel}", "info", "端口路由: " + __port__, true);`);
  lines.push(`${pad}  __nodeComplete__("${node.id}");`);
  lines.push('');
  
  // 收集所有端口的下游ID
  const allPortTargets = new Set<string>();
  for (const targets of Object.values(portRoutes)) {
    for (const t of targets) allPortTargets.add(t);
  }
  
  // 生成各端口分支
  let isFirst = true;
  for (const [portId, targets] of Object.entries(portRoutes)) {
    const escapedPort = portId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const keyword = isFirst ? 'if' : '} else if';
    lines.push(`${pad}  ${keyword} (__port__ === "${escapedPort}") {`);
    
    // 标记其他端口的下游为 skipped
    const skippedIds = Array.from(allPortTargets).filter(id => !targets.includes(id));
    for (const skippedId of skippedIds) {
      lines.push(`${pad}    __nodeSkip__("${skippedId}");`);
    }
    
    // 生成当前端口的下游节点
    for (const targetId of targets) {
      const targetNode = sortedNodes.find(n => n.id === targetId);
      if (targetNode) {
        const branchProcessed = new Set(processedNodes);
        const subLines = generateNodeBlock(
          targetNode,
          sortedNodes,
          edges,
          reachableIds,
          branchProcessed,
          indent + 2
        );
        lines.push(...subLines);
      }
    }
    
    isFirst = false;
  }
  
  lines.push(`${pad}  } else {`);
  lines.push(`${pad}    __log__("${node.id}", "${escapedLabel}", "warn", "端口 " + __port__ + " 没有连接", true);`);
  lines.push(`${pad}  }`);
  lines.push(`${pad}} else {`);
  lines.push(`${pad}  __nodeComplete__("${node.id}");`);
  
  // 无 __port__ 时，走 default 端口
  const defaultTargets = portRoutes['default'] || [];
  if (defaultTargets.length > 0) {
    // 标记其他端口的下游为 skipped
    const skippedIds = Array.from(allPortTargets).filter(id => !defaultTargets.includes(id));
    for (const skippedId of skippedIds) {
      lines.push(`${pad}  __nodeSkip__("${skippedId}");`);
    }
    
    for (const nextId of defaultTargets) {
      const nextNode = sortedNodes.find(n => n.id === nextId);
      if (nextNode) {
        const subLines = generateNodeBlock(
          nextNode,
          sortedNodes,
          edges,
          reachableIds,
          processedNodes,
          indent + 1
        );
        lines.push(...subLines);
      }
    }
  }
  
  lines.push(`${pad}}`);
  
  return lines;
}

/**
 * 生成 normal 节点（普通，无分支）的代码块
 */
function generateNormalNode(
  node: ParsedNode,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  indent: number
): string[] {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];
  const escapedLabel = node.label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const resultVar = `__r_${node.id}__`;
  
  const { portRoutes, defaultDownstream } = getPortRouteInfo(node.id, edges, reachableIds);
  
  // 检查是否是循环节点
  if (portRoutes && isLoopNode(node)) {
    return generateLoopNode(node, sortedNodes, edges, reachableIds, processedNodes, portRoutes, indent);
  }
  
  // 普通节点或分支节点
  lines.push(`${pad}// ── ${node.label} (${node.id}) ──`);
  lines.push(`${pad}__checkStopped__();`);
  lines.push(`${pad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
  lines.push(`${pad}try {`);
  
  const innerPad = '  '.repeat(indent + 1);
  lines.push(`${innerPad}const ${resultVar} = await ${node.id}();`);
  
  if (portRoutes) {
    // 有分支的节点
    const branchLines = generateBranchNodeDownstream(
      node,
      resultVar,
      escapedLabel,
      portRoutes,
      sortedNodes,
      edges,
      reachableIds,
      processedNodes,
      indent + 1
    );
    lines.push(...branchLines);
  } else {
    // 无分支的节点
    lines.push(`${innerPad}__nodeComplete__("${node.id}");`);
    
    // 生成下游节点
    for (const nextId of defaultDownstream) {
      const nextNode = sortedNodes.find(n => n.id === nextId);
      if (nextNode) {
        const subLines = generateNodeBlock(
          nextNode,
          sortedNodes,
          edges,
          reachableIds,
          processedNodes,
          indent + 1
        );
        lines.push(...subLines);
      }
    }
  }
  
  lines.push(`${pad}} catch (__err__) {`);
  lines.push(`${innerPad}__nodeError__("${node.id}");`);
  lines.push(`${innerPad}const __errMsg__ = __err__ instanceof Error ? __err__.message : String(__err__);`);
  lines.push(`${innerPad}__log__("${node.id}", "${escapedLabel}", "error", "❌ 节点执行错误: " + __errMsg__);`);
  lines.push(`${innerPad}throw __err__;`);
  lines.push(`${pad}}`);
  lines.push('');
  
  return lines;
}

/**
 * 递归生成节点代码块（主调度函数）
 */
function generateNodeBlock(
  node: ParsedNode,
  sortedNodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  processedNodes: Set<string>,
  indent: number
): string[] {
  // 避免重复生成
  if (processedNodes.has(node.id)) {
    return [];
  }
  processedNodes.add(node.id);
  
  // 根据节点类型分发
  switch (node.nodeType) {
    case 'event-start':
      return generateEventStartNode(node, sortedNodes, edges, reachableIds, processedNodes, indent);
    case 'execute':
      return generateExecuteNode(node, sortedNodes, edges, reachableIds, processedNodes, indent);
    case 'normal':
      return generateNormalNode(node, sortedNodes, edges, reachableIds, processedNodes, indent);
    default:
      return [];
  }
}

// ==================== 主函数 ====================

/**
 * 生成 __main__ 函数
 * @param nodes 解析出的节点列表
 * @param edges 解析出的连接列表
 * @returns 生成的 __main__ 函数代码字符串
 */
export function generateMainFunction(nodes: ParsedNode[], edges: ParsedEdge[]): string {
  // 1. 边界检查
  if (nodes.length === 0) {
    return [
      'async function __main__() {',
      '  // 错误：画布中没有节点',
      '}',
      ''
    ].join('\n');
  }
  
  // 2. 找到 event-start 节点
  const startNode = nodes.find(n => n.nodeType === 'event-start');
  if (!startNode) {
    return [
      'async function __main__() {',
      '  // 错误：找不到起始节点（event-start）',
      '}',
      ''
    ].join('\n');
  }
  
  // 3. 收集可达节点
  const reachableIds = collectReachableNodes(startNode.id, edges);
  
  // 4. 拓扑排序
  const sortedNodes = topologicalSort(nodes, edges, reachableIds);
  
  // 5. 生成节点代码块
  const processedNodes = new Set<string>();
  const bodyLines = generateNodeBlock(
    startNode,
    sortedNodes,
    edges,
    reachableIds,
    processedNodes,
    1
  );
  
  // 6. 组装 __main__ 函数
  return [
    'async function __main__() {',
    ...bodyLines,
    '}',
    ''
  ].join('\n');
}
