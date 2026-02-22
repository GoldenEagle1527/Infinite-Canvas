/**
 * __main__ 调度代码生成器
 * 基于 DAG 邻接表 + 指针遍历的调度循环
 */

import type { ParsedNode, ParsedEdge } from './jsFileParser';

// ==================== 类型定义 ====================

/** Jump 节点配置信息 */
interface JumpConfig {
  mode: 'condition' | 'count';
  targetNodeId: string;
  maxCount?: number;
}

/** 邻接表条目 */
interface GraphEntry {
  fn: string | null;
  label: string;
  next?: string | null;
  routes?: Record<string, string>;
  jump?: {
    target: string;
    mode: 'condition' | 'count';
    maxCount?: number;
  };
}

// ==================== 辅助函数 ====================

/**
 * 转义字符串中的特殊字符（用于生成 JavaScript 字符串字面量）
 */
function escapeString(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

/**
 * 从起始节点开始，BFS 收集所有可达节点（忽略 isJumpBack 回边）
 */
function collectReachableNodes(
  startNodeId: string,
  edges: ParsedEdge[]
): Set<string> {
  const reachable = new Set<string>();
  const queue: string[] = [startNodeId];
  reachable.add(startNodeId);

  while (queue.length > 0) {
    const current = queue.shift()!;
    
    // 查找当前节点的所有出边（排除跳转回边）
    const outEdges = edges.filter(
      e => e.source === current && !e.isJumpBack
    );

    for (const edge of outEdges) {
      if (!reachable.has(edge.target)) {
        reachable.add(edge.target);
        queue.push(edge.target);
      }
    }
  }

  // 额外收集所有 isJumpBack 边的目标节点（跳转目标）
  // 这些节点可能已经在 reachable 中，但确保包含
  for (const edge of edges) {
    if (edge.isJumpBack && reachable.has(edge.source)) {
      reachable.add(edge.target);
    }
  }

  return reachable;
}

/**
 * 获取节点的默认下游节点 ID（sourceHandle === 'default' 的出边）
 */
function getDefaultNext(
  nodeId: string,
  edges: ParsedEdge[],
  reachableIds: Set<string>
): string | null {
  const defaultEdge = edges.find(
    e => e.source === nodeId && 
         e.sourceHandle === 'default' && 
         reachableIds.has(e.target)
  );
  return defaultEdge ? defaultEdge.target : null;
}

/**
 * 获取节点的端口路由映射（用于分支节点）
 */
function getPortRoutes(
  nodeId: string,
  edges: ParsedEdge[],
  reachableIds: Set<string>
): Record<string, string> | null {
  const outEdges = edges.filter(
    e => e.source === nodeId && reachableIds.has(e.target)
  );

  if (outEdges.length === 0) {
    return null;
  }

  // 检查是否有非 'default' 的端口
  const hasNonDefaultPort = outEdges.some(e => e.sourceHandle !== 'default');

  if (!hasNonDefaultPort) {
    // 所有边都是 default 端口，不需要端口路由
    return null;
  }

  // 构建端口路由映射
  const routes: Record<string, string> = {};
  for (const edge of outEdges) {
    const portId = edge.sourceHandle;
    routes[portId] = edge.target;
  }

  return routes;
}

/**
 * 为单个节点生成邻接表条目
 */
function generateGraphEntry(
  node: ParsedNode,
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  jumpConfigs?: Map<string, JumpConfig>
): GraphEntry {
  const label = escapeString(node.label);

  // ── Jump 节点 ──
  if (node.nodeType === 'jump') {
    const jumpConfig = jumpConfigs?.get(node.id);
    const entry: GraphEntry = {
      fn: jumpConfig?.mode === 'count' ? null : node.id,
      label: label,
      next: getDefaultNext(node.id, edges, reachableIds),
    };

    if (jumpConfig) {
      entry.jump = {
        target: jumpConfig.targetNodeId,
        mode: jumpConfig.mode,
      };
      if (jumpConfig.mode === 'count' && jumpConfig.maxCount !== undefined) {
        entry.jump.maxCount = jumpConfig.maxCount;
      }
    } else {
      // 未配置 jump，设置默认值
      entry.jump = {
        target: '',
        mode: 'condition',
      };
    }

    return entry;
  }

  // ── 普通 / event-start / execute 节点 ──
  const routes = getPortRoutes(node.id, edges, reachableIds);

  if (routes) {
    // 有端口路由的节点（分支节点）
    return {
      fn: node.id,
      label: label,
      routes: routes,
    };
  } else {
    // 无端口路由的节点
    return {
      fn: node.id,
      label: label,
      next: getDefaultNext(node.id, edges, reachableIds),
    };
  }
}

/**
 * 生成邻接表的 JavaScript 代码字符串
 */
function generateGraphCode(
  nodes: ParsedNode[],
  edges: ParsedEdge[],
  reachableIds: Set<string>,
  jumpConfigs?: Map<string, JumpConfig>
): string {
  const entries: string[] = [];

  for (const node of nodes) {
    if (!reachableIds.has(node.id)) {
      continue; // 跳过不可达节点
    }

    const entry = generateGraphEntry(node, edges, reachableIds, jumpConfigs);
    
    // 构建条目字符串
    let entryStr = `    "${node.id}": { fn: ${entry.fn === null ? 'null' : entry.fn}, label: "${entry.label}"`;

    if (entry.jump) {
      entryStr += `, jump: { target: "${entry.jump.target}", mode: "${entry.jump.mode}"`;
      if (entry.jump.maxCount !== undefined) {
        entryStr += `, maxCount: ${entry.jump.maxCount}`;
      }
      entryStr += ' }';
    }

    if (entry.routes) {
      entryStr += ', routes: { ';
      const routeEntries = Object.entries(entry.routes).map(
        ([port, target]) => `"${port}": "${target}"`
      );
      entryStr += routeEntries.join(', ');
      entryStr += ' }';
    }

    if (entry.next !== undefined) {
      entryStr += `, next: ${entry.next === null ? 'null' : `"${entry.next}"`}`;
    }

    entryStr += ' },';
    entries.push(entryStr);
  }

  return entries.join('\n');
}

/**
 * 生成主调度函数代码
 */
export function generateMainFunction(
  nodes: ParsedNode[],
  edges: ParsedEdge[],
  jumpConfigs?: Map<string, { mode: 'condition' | 'count'; targetNodeId: string; maxCount?: number }>
): string {
  // ── 边界情况处理 ──
  if (nodes.length === 0) {
    return `async function __main__() {
  // 无节点
}`;
  }

  // 查找 event-start 节点
  const startNode = nodes.find(n => n.nodeType === 'event-start');
  if (!startNode) {
    return `async function __main__() {
  // 未找到 event-start 节点，无法启动执行流
}`;
  }

  // 收集可达节点
  const reachableIds = collectReachableNodes(startNode.id, edges);

  // 生成邻接表代码
  const graphCode = generateGraphCode(nodes, edges, reachableIds, jumpConfigs);

  // ── 生成完整的 __main__ 函数 ──
  return `async function __main__() {
  // DAG 邻接表（编译时从画布节点和边生成）
  const __graph__ = {
${graphCode}
  };

  const __jumpCounters__ = {};
  let __current__ = "${startNode.id}";

  while (__current__) {
    __checkStopped__();
    const __step__ = __graph__[__current__];
    if (!__step__) break;

    // ── 跳转节点处理 ──
    if (__step__.jump) {
      __updateConsoleContext__(__current__, __step__.label);
      await __nodeStart__(__current__, __step__.label);
      try {
        let __shouldJump__ = false;

        if (__step__.jump.mode === "count") {
          if (!__jumpCounters__[__current__]) __jumpCounters__[__current__] = 0;
          __jumpCounters__[__current__]++;
          if (__jumpCounters__[__current__] <= __step__.jump.maxCount) {
            __log__(__current__, __step__.label, "info",
              "计数跳转 " + __jumpCounters__[__current__] + "/" + __step__.jump.maxCount, true);
            __shouldJump__ = true;
          } else {
            __log__(__current__, __step__.label, "info",
              "计数完成，已执行 " + __step__.jump.maxCount + " 次", true);
            __jumpCounters__[__current__] = 0;
          }
        } else {
          // 条件模式：执行 jump 节点函数判断是否跳转
          if (__step__.fn && __step__.fn !== null) {
            __shouldJump__ = await __step__.fn();
            if (__shouldJump__) {
              __log__(__current__, __step__.label, "info",
                "条件跳转: 跳转到目标节点", true);
            } else {
              __log__(__current__, __step__.label, "info",
                "条件跳转: 继续执行下游节点", true);
            }
          }
        }

        __nodeComplete__(__current__);
        __current__ = __shouldJump__ ? __step__.jump.target : (__step__.next || null);
      } catch (__err__) {
        __nodeError__(__current__);
        const __errMsg__ = __err__ instanceof Error ? __err__.message : String(__err__);
        __log__(__current__, __step__.label, "error", "❌ 节点执行错误: " + __errMsg__);
        throw __err__;
      }
      continue;
    }

    // ── 普通 / execute / event-start 节点 ──
    __updateConsoleContext__(__current__, __step__.label);
    await __nodeStart__(__current__, __step__.label);
    try {
      const __result__ = await __step__.fn();
      __nodeComplete__(__current__);

      if (__step__.routes && __result__ && typeof __result__ === "object" && "__port__" in __result__) {
        const __port__ = String(__result__.__port__ || "default");
        __log__(__current__, __step__.label, "info", "端口路由: " + __port__, true);
        __current__ = __step__.routes[__port__] || __step__.routes["default"] || __step__.next || null;
      } else {
        __current__ = __step__.next || null;
      }
    } catch (__err__) {
      __nodeError__(__current__);
      const __errMsg__ = __err__ instanceof Error ? __err__.message : String(__err__);
      __log__(__current__, __step__.label, "error", "❌ 节点执行错误: " + __errMsg__);
      throw __err__;
    }
  }
}`;
}
