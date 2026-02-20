import * as vm from "vm";
import type {
  CompileInput,
  CompileResult,
  CompileError,
  CacheEntry,
  InlineFlowNode,
  InlineFlowEdge,
} from "./types";
import { transformNodeCode, sanitizeNodeId } from "./codeTransformer";
import { CompileCache, computeContentHash } from "./compileCache";
import {
  generateStandaloneRuntime,
  generateAutoExecuteFooter,
} from "./standaloneRuntime";

// ─── 编译器版本 ────────────────────────────────────────────────────────────────

const COMPILER_VERSION = "2.0.0";

// ─── 全局编译缓存（单例，随主进程生命周期存活） ──────────────────────────────

const globalCache = new CompileCache();

// ─── 图遍历辅助函数 ─────────────────────────────────────────────────────────

/**
 * 从指定起始节点 BFS 收集所有可达节点 ID
 * 跳过 isFlashbackLink 装饰性连线
 */
function collectReachableNodeIds(
  startNodeId: string,
  edges: InlineFlowEdge[],
): Set<string> {
  const visited = new Set<string>();
  const queue: string[] = [startNodeId];

  while (queue.length > 0) {
    const nodeId = queue.shift()!;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);

    const outEdges = edges.filter(
      (e) => e.source === nodeId && !e.data?.isFlashbackLink,
    );
    for (const edge of outEdges) {
      if (!visited.has(edge.target)) {
        queue.push(edge.target);
      }
    }
  }

  return visited;
}

/**
 * 获取指定节点的直接下游节点 ID 列表
 * 跳过 isFlashbackLink 装饰性连线
 */
function getDownstreamNodeIds(
  nodeId: string,
  edges: InlineFlowEdge[],
  sourceHandleId?: string,
): string[] {
  return edges
    .filter((e) => {
      if (e.source !== nodeId) return false;
      if (e.data?.isFlashbackLink) return false;
      if (sourceHandleId !== undefined && e.sourceHandle !== sourceHandleId)
        return false;
      return true;
    })
    .map((e) => e.target);
}

/**
 * 拓扑排序（Kahn 算法）
 */
function topologicalSort(
  startNodeId: string,
  reachableNodes: InlineFlowNode[],
  edges: InlineFlowEdge[],
): InlineFlowNode[] {
  const reachableIds = new Set(reachableNodes.map((n) => n.id));

  const inDegree = new Map<string, number>();
  for (const id of reachableIds) {
    inDegree.set(id, 0);
  }

  for (const edge of edges) {
    if (edge.data?.isFlashbackLink) continue;
    if (reachableIds.has(edge.source) && reachableIds.has(edge.target)) {
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  if (inDegree.get(startNodeId) === 0) {
    queue.push(startNodeId);
  }
  for (const [id, degree] of inDegree) {
    if (degree === 0 && id !== startNodeId) {
      queue.push(id);
    }
  }

  const sorted: InlineFlowNode[] = [];
  const nodeMap = new Map(reachableNodes.map((n) => [n.id, n]));

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentNode = nodeMap.get(currentId);
    if (currentNode) {
      sorted.push(currentNode);
    }

    const downstreamIds = getDownstreamNodeIds(currentId, edges);
    for (const targetId of downstreamIds) {
      if (!reachableIds.has(targetId)) continue;
      const newDegree = (inDegree.get(targetId) ?? 1) - 1;
      inDegree.set(targetId, newDegree);
      if (newDegree === 0) {
        queue.push(targetId);
      }
    }
  }

  // 如有环，将未加入的节点追加
  if (sorted.length < reachableNodes.length) {
    const sortedIds = new Set(sorted.map((n) => n.id));
    for (const node of reachableNodes) {
      if (!sortedIds.has(node.id)) {
        sorted.push(node);
      }
    }
  }

  return sorted;
}

// ─── 端口路由信息 ─────────────────────────────────────────────────────────────

interface PortRouteInfo {
  // 按 sourceHandle 分组的下游节点 ID
  portRoutes: Record<string, string[]> | null;
  // 默认下游（无端口时）
  defaultDownstream: string[];
}

function getPortRouteInfo(
  nodeId: string,
  edges: InlineFlowEdge[],
  reachableIds: Set<string>,
): PortRouteInfo {
  // 新端口模型：所有端口都通过 sourceHandle 标识
  // - 'default': 主出口
  // - 其他字符串: 动态端口 ID
  
  const portRoutesMap: Record<string, string[]> = {};
  
  // 收集所有从该节点出发的边（排除闪回装饰线）
  const outEdges = edges.filter(
    (e) =>
      e.source === nodeId &&
      !e.data?.isFlashbackLink &&
      reachableIds.has(e.target),
  );

  for (const edge of outEdges) {
    // sourceHandle 为 null/undefined 时，视为 'default'
    const portId = edge.sourceHandle || 'default';
    if (!portRoutesMap[portId]) {
      portRoutesMap[portId] = [];
    }
    portRoutesMap[portId].push(edge.target);
  }

  // 如果有任何端口路由，返回完整映射
  const hasRoutes = Object.keys(portRoutesMap).length > 0;
  
  return {
    portRoutes: hasRoutes ? portRoutesMap : null,
    // defaultDownstream 保持为所有下游（用于兼容无端口路由的旧逻辑）
    defaultDownstream: outEdges.map((e) => e.target),
  };
}

// ─── __main__ 函数生成 ─────────────────────────────────────────────────────────

/**
 * 将 nodeId 转义为安全的 JS 标识符片段（用于变量名）
 */
function safeVarName(nodeId: string): string {
  return sanitizeNodeId(nodeId);
}

/**
 * 分析所有闪回节点，找出哪些节点是闪回目标
 * 返回：Map<目标节点ID, 所有指向它的闪回节点列表>
 */
function buildFlashbackTargetMap(
  nodes: InlineFlowNode[],
): Map<string, InlineFlowNode[]> {
  const targetMap = new Map<string, InlineFlowNode[]>();

  for (const node of nodes) {
    if (node.data.nodeType !== "flashback") continue;
    const cfg = node.data.flashbackConfig;
    if (!cfg) continue;
    // 只支持静态模式
    const targetId = cfg.targetSource.targetNodeId;
    if (!targetId) continue;

    if (!targetMap.has(targetId)) {
      targetMap.set(targetId, []);
    }
    targetMap.get(targetId)!.push(node);
  }

  return targetMap;
}

/**
 * 生成单个节点的执行代码块（用于 __main__ 函数内部）
 * 返回代码行数组（不含缩进）
 *
 * @param node           - 当前节点
 * @param sortedNodes    - 拓扑排序后的节点列表
 * @param edges          - 所有边
 * @param reachableIds   - 可达节点集合
 * @param flashbackTargetMap - 闪回目标节点映射
 * @param processedNodes - 已处理的节点 ID 集合（避免重复生成）
 * @param indent         - 当前缩进级别（单位：2空格）
 */
function generateNodeBlock(
  node: InlineFlowNode,
  sortedNodes: InlineFlowNode[],
  edges: InlineFlowEdge[],
  reachableIds: Set<string>,
  flashbackTargetMap: Map<string, InlineFlowNode[]>,
  processedNodes: Set<string>,
  indent: number,
): string[] {
  if (processedNodes.has(node.id)) return [];
  processedNodes.add(node.id);

  const pad = "  ".repeat(indent);
  const lines: string[] = [];
  const sanitizedId = safeVarName(node.id);
  const escapedLabel = node.data.label
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');

  switch (node.data.nodeType) {
    case "event-start": {
      lines.push(`${pad}// ── ${node.data.label} (${node.id}) ──`);
      lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
      lines.push(`${pad}__nodeComplete__("${node.id}");`);
      lines.push(
        `${pad}__log__("${node.id}", "${escapedLabel}", "info", "▶ 流程执行开始", true);`,
      );
      lines.push("");

      // 生成下游节点
      const downstream = getDownstreamNodeIds(node.id, edges).filter((id) =>
        reachableIds.has(id),
      );
      for (const nextId of downstream) {
        const nextNode = sortedNodes.find((n) => n.id === nextId);
        if (nextNode) {
          const subLines = generateNodeBlock(
            nextNode,
            sortedNodes,
            edges,
            reachableIds,
            flashbackTargetMap,
            processedNodes,
            indent,
          );
          lines.push(...subLines);
        }
      }
      break;
    }

    case "normal": {
      const isFlashbackTarget = flashbackTargetMap.has(node.id);
      const { portRoutes, defaultDownstream } = getPortRouteInfo(
        node.id,
        edges,
        reachableIds,
      );
      const resultVar = `__r_${sanitizedId}__`;

      if (isFlashbackTarget) {
        // 闪回目标节点：使用 labeled while loop
        // 先声明所有指向本节点的闪回节点的计数器
        const fbNodes = flashbackTargetMap.get(node.id) ?? [];
        for (const fbNode of fbNodes) {
          const fbSanitized = safeVarName(fbNode.id);
          lines.push(`${pad}let __fb_jump_${fbSanitized}__ = 0;`);
        }
        lines.push(`${pad}let __fb_hit_${sanitizedId}__ = 0;`);
        lines.push("");
        lines.push(`${pad}// ── ${node.data.label} (${node.id}) ── [闪回目标]`);
        lines.push(`${pad}__label_${sanitizedId}__:`);
        lines.push(`${pad}while (true) {`);
        indent++;
        const innerPad = "  ".repeat(indent);

        lines.push(`${innerPad}__checkStopped__();`);
        lines.push(
          `${innerPad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`,
        );
        lines.push(
          `${innerPad}await __nodeStart__("${node.id}", "${escapedLabel}");`,
        );
        lines.push(`${innerPad}try {`);
        const innerPad2 = "  ".repeat(indent + 1);
        lines.push(
          `${innerPad2}const ${resultVar} = await node_${sanitizedId}();`,
        );
        lines.push(
          `${innerPad2}if (${resultVar} != null && typeof ${resultVar} === "object") {`,
        );
        lines.push(
          `${innerPad2}  Object.assign(node_${sanitizedId}_map, ${resultVar});`,
        );
        lines.push(`${innerPad2}}`);
        lines.push(
          `${innerPad2}__nodeOutput__("${node.id}", node_${sanitizedId}_map);`,
        );

        // 生成端口路由或默认下游（在 while 内部）
        const innerSubLines = generateNormalNodeDownstream(
          node,
          resultVar,
          sanitizedId,
          escapedLabel,
          portRoutes,
          defaultDownstream,
          sortedNodes,
          edges,
          reachableIds,
          flashbackTargetMap,
          processedNodes,
          indent + 1,
        );
        lines.push(...innerSubLines);
        lines.push(`${innerPad}} catch (__err_${sanitizedId}__) {`);
        lines.push(`${innerPad2}__nodeError__("${node.id}");`);
        lines.push(`${innerPad2}const __errMsg_${sanitizedId}__ = __err_${sanitizedId}__ instanceof Error ? __err_${sanitizedId}__.message : String(__err_${sanitizedId}__);`);
        lines.push(`${innerPad2}const __errStack_${sanitizedId}__ = __err_${sanitizedId}__ instanceof Error && __err_${sanitizedId}__.stack ? __err_${sanitizedId}__.stack : '';`);
        lines.push(`${innerPad2}__log__("${node.id}", "${escapedLabel}", "error", "❌ 节点执行错误: " + __errMsg_${sanitizedId}__);`);
        lines.push(`${innerPad2}if (__errStack_${sanitizedId}__) {`);
        lines.push(`${innerPad2}  __log__("${node.id}", "${escapedLabel}", "error", "堆栈追踪:\\n" + __errStack_${sanitizedId}__);`);
        lines.push(`${innerPad2}}`);
        lines.push(`${innerPad2}throw __err_${sanitizedId}__;`);
        lines.push(`${innerPad}}`);

        indent--;
        lines.push(`${pad}}`);
        lines.push("");

        // 闪回目标节点的 while 循环结束后，生成所有指向它的闪回节点的下游
        // 这样当闪回节点 break 跳出循环时，会继续执行这些下游节点
        for (const fbNode of fbNodes) {
          const fbDownstream = getDownstreamNodeIds(fbNode.id, edges).filter(
            (id) => reachableIds.has(id),
          );
          for (const nextId of fbDownstream) {
            const nextNode = sortedNodes.find((n) => n.id === nextId);
            if (nextNode && !processedNodes.has(nextNode.id)) {
              const subLines = generateNodeBlock(
                nextNode,
                sortedNodes,
                edges,
                reachableIds,
                flashbackTargetMap,
                processedNodes,
                indent,
              );
              lines.push(...subLines);
            }
          }
        }
      } else {
        // 普通节点
        lines.push(`${pad}// ── ${node.data.label} (${node.id}) ──`);
        lines.push(`${pad}__checkStopped__();`);
        lines.push(
          `${pad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`,
        );
        lines.push(
          `${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`,
        );
        lines.push(`${pad}try {`);
        const innerPad2 = "  ".repeat(indent + 1);
        lines.push(`${innerPad2}const ${resultVar} = await node_${sanitizedId}();`);
        lines.push(
          `${innerPad2}if (${resultVar} != null && typeof ${resultVar} === "object") {`,
        );
        lines.push(
          `${innerPad2}  Object.assign(node_${sanitizedId}_map, ${resultVar});`,
        );
        lines.push(`${innerPad2}}`);
        lines.push(
          `${innerPad2}__nodeOutput__("${node.id}", node_${sanitizedId}_map);`,
        );

        const subLines = generateNormalNodeDownstream(
          node,
          resultVar,
          sanitizedId,
          escapedLabel,
          portRoutes,
          defaultDownstream,
          sortedNodes,
          edges,
          reachableIds,
          flashbackTargetMap,
          processedNodes,
          indent + 1,
        );
        lines.push(...subLines);
        lines.push(`${pad}} catch (__err_${sanitizedId}__) {`);
        lines.push(`${innerPad2}__nodeError__("${node.id}");`);
        lines.push(`${innerPad2}const __errMsg_${sanitizedId}__ = __err_${sanitizedId}__ instanceof Error ? __err_${sanitizedId}__.message : String(__err_${sanitizedId}__);`);
        lines.push(`${innerPad2}const __errStack_${sanitizedId}__ = __err_${sanitizedId}__ instanceof Error && __err_${sanitizedId}__.stack ? __err_${sanitizedId}__.stack : '';`);
        lines.push(`${innerPad2}__log__("${node.id}", "${escapedLabel}", "error", "❌ 节点执行错误: " + __errMsg_${sanitizedId}__);`);
        lines.push(`${innerPad2}if (__errStack_${sanitizedId}__) {`);
        lines.push(`${innerPad2}  __log__("${node.id}", "${escapedLabel}", "error", "堆栈追踪:\\n" + __errStack_${sanitizedId}__);`);
        lines.push(`${innerPad2}}`);
        lines.push(`${innerPad2}throw __err_${sanitizedId}__;`);
        lines.push(`${pad}}`);
        lines.push("");
      }
      break;
    }

    case "flashback": {
      const cfg = node.data.flashbackConfig;
      if (!cfg) {
        lines.push(`${pad}// ── [闪回节点 ${node.id} 缺少配置，跳过] ──`);
        break;
      }

      const targetId = cfg.targetSource.targetNodeId;
      const targetNode = sortedNodes.find((n) => n.id === targetId);
      const targetLabel = targetNode?.data.label ?? targetId;
      const escapedTargetLabel = targetLabel
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"');

      const fbSanitized = safeVarName(node.id);
      const targetSanitized = safeVarName(targetId);
      const maxJumps = cfg.maxJumps;
      const maxTargetHits = cfg.maxTargetHits;

      lines.push(
        `${pad}// ── ${node.data.label} (${node.id}) ── [闪回 → ${targetLabel}]`,
      );
      lines.push(`${pad}__checkStopped__();`);
      lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);

      // 构建跳转条件
      const jumpCondParts: string[] = [];
      if (maxJumps > 0) {
        jumpCondParts.push(`__fb_jump_${fbSanitized}__ < ${maxJumps}`);
      }
      if (maxTargetHits > 0) {
        jumpCondParts.push(`__fb_hit_${targetSanitized}__ < ${maxTargetHits}`);
      }
      const jumpCond =
        jumpCondParts.length > 0 ? jumpCondParts.join(" && ") : "true";
      const maxJumpsLabel = maxJumps > 0 ? String(maxJumps) : "∞";

      lines.push(`${pad}if (${jumpCond}) {`);
      lines.push(`${pad}  __fb_jump_${fbSanitized}__++;`);
      lines.push(`${pad}  __fb_hit_${targetSanitized}__++;`);
      lines.push(`${pad}  __log__("${node.id}", "${escapedLabel}", "info",`);
      lines.push(
        `${pad}    "⚡ 闪回到节点 \\"${escapedTargetLabel}\\" - 第 " + __fb_jump_${fbSanitized}__ + "/${maxJumpsLabel} 次", true);`,
      );
      lines.push(`${pad}  __nodeComplete__("${node.id}");`);
      lines.push(`${pad}  continue __label_${targetSanitized}__;`);
      lines.push(`${pad}} else {`);

      if (maxJumps > 0) {
        lines.push(
          `${pad}  __log__("${node.id}", "${escapedLabel}", "warn", "闪回跳转次数已达上限 - ${maxJumps}", true);`,
        );
      } else {
        lines.push(
          `${pad}  __log__("${node.id}", "${escapedLabel}", "warn", "目标节点命中次数已达上限 - ${maxTargetHits}", true);`,
        );
      }
      lines.push(`${pad}  __nodeComplete__("${node.id}");`);
      lines.push(`${pad}  break;`);
      lines.push(`${pad}}`);
      lines.push("");

      // 注意：闪回节点的下游节点不在这里生成
      // 而是在闪回目标节点的 while 循环后生成（见 normal case 的闪回目标处理）

      break;
    }

    case "execute": {
      const execCfg = node.data.executeConfig;
      if (!execCfg || !execCfg.compiledFilePath) {
        lines.push(`${pad}// ── [执行节点 ${node.id} 缺少配置，跳过] ──`);
        break;
      }

      lines.push(`${pad}// ── 执行画布节点: ${node.data.label} (${node.id}) ──`);
      lines.push(`${pad}__checkStopped__();`);
      lines.push(`${pad}await __nodeStart__("${node.id}", "${escapedLabel}");`);
      lines.push(`${pad}__updateConsoleContext__("${node.id}", "${escapedLabel}");`);
      lines.push(`${pad}try {`);
      
      const innerPad = pad + "  ";
      
      // 构建输入变量映射
      lines.push(`${innerPad}// 构建输入变量`);
      lines.push(`${innerPad}const __exec_input_${sanitizedId}__ = {`);
      lines.push(`${innerPad}  env: {},`);
      lines.push(`${innerPad}  threadVars: {`);
      
      // 遍历 inputVars 生成映射
      const inputVars = node.data.inputVars || [];
      for (let i = 0; i < inputVars.length; i++) {
        const iv = inputVars[i];
        const varName = iv.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        let valueExpr = "undefined";
        
        switch (iv.source.type) {
          case "upstream": {
            const upstreamSanitized = safeVarName(iv.source.nodeId);
            const upstreamVar = iv.source.variableName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
            valueExpr = `node_${upstreamSanitized}_map["${upstreamVar}"]`;
            break;
          }
          case "env": {
            const envVar = iv.source.variableName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
            valueExpr = `env["${envVar}"]`;
            break;
          }
          case "manual": {
            const rawValue = iv.source.value;
            try {
              JSON.parse(rawValue);
              const escapedValue = rawValue.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
              valueExpr = `JSON.parse('${escapedValue}')`;
            } catch {
              const escapedValue = rawValue.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
              valueExpr = `\`${escapedValue}\``;
            }
            break;
          }
        }
        
        const comma = i < inputVars.length - 1 ? "," : "";
        lines.push(`${innerPad}    "${varName}": ${valueExpr}${comma}`);
      }
      
      lines.push(`${innerPad}  },`);
      lines.push(`${innerPad}  threadOutVars: {}`);
      lines.push(`${innerPad}};`);
      lines.push("");
      
      // require 编译产物并执行
      const escapedPath = execCfg.compiledFilePath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      lines.push(`${innerPad}// require 编译产物并执行`);
      lines.push(`${innerPad}const __exec_module_${sanitizedId}__ = require("${escapedPath}");`);
      lines.push(`${innerPad}const __exec_result_${sanitizedId}__ = await __exec_module_${sanitizedId}__.run(__exec_input_${sanitizedId}__);`);
      lines.push("");
      
      // 提取输出变量 (从 outVars，不是 threadOutVars)
      lines.push(`${innerPad}// 提取输出变量并映射到节点输出`);
      lines.push(`${innerPad}const __r_${sanitizedId}__ = __exec_result_${sanitizedId}__.outVars || {};`);
      
      // 将子画布的输出变量映射到当前节点的输出变量
      const outputVars = node.data.outputVars || [];
      for (const ov of outputVars) {
        const ovName = ov.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        lines.push(`${innerPad}if ("${ovName}" in __r_${sanitizedId}__) {`);
        lines.push(`${innerPad}  node_${sanitizedId}_map["${ovName}"] = __r_${sanitizedId}__["${ovName}"];`);
        lines.push(`${innerPad}}`);
      }
      
      lines.push(`${innerPad}__nodeOutput__("${node.id}", node_${sanitizedId}_map);`);
      lines.push(`${innerPad}__nodeComplete__("${node.id}");`);
      
      lines.push(`${pad}} catch (err) {`);
      lines.push(`${innerPad}__nodeError__("${node.id}");`);
      lines.push(`${innerPad}const errMsg = err && err.message ? err.message : String(err);`);
      lines.push(`${innerPad}const errStack = err && err.stack ? err.stack : '';`);
      lines.push(`${innerPad}__log__("${node.id}", "${escapedLabel}", "error", "执行画布失败: " + errMsg, true);`);
      lines.push(`${innerPad}if (errStack) {`);
      lines.push(`${innerPad}  __log__("${node.id}", "${escapedLabel}", "error", "堆栈追踪: " + errStack, true);`);
      lines.push(`${innerPad}}`);
      lines.push(`${innerPad}throw err;`);
      lines.push(`${pad}}`);
      lines.push("");

      // 生成下游节点
      const downstream = getDownstreamNodeIds(node.id, edges).filter((id) =>
        reachableIds.has(id),
      );
      for (const nextId of downstream) {
        const nextNode = sortedNodes.find((n) => n.id === nextId);
        if (nextNode) {
          const subLines = generateNodeBlock(
            nextNode,
            sortedNodes,
            edges,
            reachableIds,
            flashbackTargetMap,
            processedNodes,
            indent,
          );
          lines.push(...subLines);
        }
      }
      
      break;
    }
  }

  return lines;
}

/**
 * 生成 normal 节点的下游执行代码（端口路由 or 默认下游）
 */
function generateNormalNodeDownstream(
  node: InlineFlowNode,
  resultVar: string,
  sanitizedId: string,
  escapedLabel: string,
  portRoutes: Record<string, string[]> | null,
  defaultDownstream: string[],
  sortedNodes: InlineFlowNode[],
  edges: InlineFlowEdge[],
  reachableIds: Set<string>,
  flashbackTargetMap: Map<string, InlineFlowNode[]>,
  processedNodes: Set<string>,
  indent: number,
): string[] {
  const pad = "  ".repeat(indent);
  const lines: string[] = [];

  if (portRoutes) {
    // 新端口模型：有端口路由（包含 'default' 和动态端口）
    lines.push("");
    lines.push(
      `${pad}if (${resultVar} && typeof ${resultVar} === "object" && "__port__" in ${resultVar}) {`,
    );
    lines.push(
      `${pad}  const __port__ = String(${resultVar}.__port__ || 'default');`,
    );
    lines.push(`${pad}  delete node_${sanitizedId}_map.__port__;`);
    lines.push(
      `${pad}  __log__("${node.id}", "${escapedLabel}", "info", "端口路由: " + __port__, true);`,
    );
    lines.push(`${pad}  __nodeComplete__("${node.id}");`);
    lines.push("");

    // 收集所有端口的下游 ID（用于确定 skipped 节点）
    const allPortTargets = new Set<string>();
    for (const targets of Object.values(portRoutes)) {
      for (const t of targets) allPortTargets.add(t);
    }

    let isFirst = true;
    for (const [portId, targets] of Object.entries(portRoutes)) {
      const escapedPort = portId.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const keyword = isFirst ? "if" : "} else if";
      lines.push(`${pad}  ${keyword} (__port__ === "${escapedPort}") {`);

      // 标记其他端口的下游为 skipped
      const skippedIds = [...allPortTargets].filter(
        (id) => !targets.includes(id),
      );
      for (const skippedId of skippedIds) {
        lines.push(`${pad}    __nodeSkip__("${skippedId}");`);
      }

      // 生成当前端口的下游节点
      for (const targetId of targets) {
        const targetNode = sortedNodes.find((n) => n.id === targetId);
        if (targetNode) {
          const branchProcessed = new Set(processedNodes);
          const subLines = generateNodeBlock(
            targetNode,
            sortedNodes,
            edges,
            reachableIds,
            flashbackTargetMap,
            branchProcessed,
            indent + 2,
          );
          lines.push(...subLines);
        }
      }

      isFirst = false;
    }

    lines.push(`${pad}  } else {`);
    lines.push(
      `${pad}    __log__("${node.id}", "${escapedLabel}", "warn", "端口 " + __port__ + " 没有连接下游节点", true);`,
    );
    lines.push(`${pad}  }`);
    lines.push(`${pad}} else {`);
    lines.push(`${pad}  // 无 __port__ 字段，走 default 端口`);
    lines.push(`${pad}  __nodeComplete__("${node.id}");`);

    // 无 __port__ 时，尝试走 default 端口
    const defaultTargets = portRoutes['default'] || [];
    if (defaultTargets.length > 0) {
      // 标记其他端口的下游为 skipped
      const skippedIds = [...allPortTargets].filter(
        (id) => !defaultTargets.includes(id),
      );
      for (const skippedId of skippedIds) {
        lines.push(`${pad}  __nodeSkip__("${skippedId}");`);
      }
      
      for (const nextId of defaultTargets) {
        const nextNode = sortedNodes.find((n) => n.id === nextId);
        if (nextNode) {
          const subLines = generateNodeBlock(
            nextNode,
            sortedNodes,
            edges,
            reachableIds,
            flashbackTargetMap,
            processedNodes,
            indent + 1,
          );
          lines.push(...subLines);
        }
      }
    }

    lines.push(`${pad}}`);
  } else {
    // 无端口路由，执行所有下游
    lines.push(`${pad}__nodeComplete__("${node.id}");`);

    for (const nextId of defaultDownstream) {
      const nextNode = sortedNodes.find((n) => n.id === nextId);
      if (nextNode) {
        const subLines = generateNodeBlock(
          nextNode,
          sortedNodes,
          edges,
          reachableIds,
          flashbackTargetMap,
          processedNodes,
          indent,
        );
        lines.push(...subLines);
      }
    }
  }

  return lines;
}

/**
 * 生成 __main__ 入口函数
 */
function generateMainFunction(
  startNodeId: string,
  sortedNodes: InlineFlowNode[],
  edges: InlineFlowEdge[],
  reachableIds: Set<string>,
): string {
  const flashbackTargetMap = buildFlashbackTargetMap(sortedNodes);
  const processedNodes = new Set<string>();

  const startNode = sortedNodes.find((n) => n.id === startNodeId);
  if (!startNode) {
    return `async function __main__() {\n  // 错误：找不到起始节点 "${startNodeId}"\n}\n`;
  }

  const bodyLines: string[] = [];
  const nodeLines = generateNodeBlock(
    startNode,
    sortedNodes,
    edges,
    reachableIds,
    flashbackTargetMap,
    processedNodes,
    1,
  );
  bodyLines.push(...nodeLines);

  return [
    "// ─── 入口函数 ────────────────────────────────────────────────────────────────",
    "",
    "async function __main__() {",
    ...bodyLines,
    "}",
    "",
  ].join("\n");
}

// ─── 文件头部注释 ──────────────────────────────────────────────────────────────

function generateFileHeader(startNodeLabel: string, standalone: boolean = false): string {
  const now = new Date().toISOString();
  
  if (standalone) {
    // Standalone 模式的文件头
    return [
      `/**`,
      ` * 自动生成的独立执行代码 (Standalone Mode)`,
      ` * 起始节点: ${startNodeLabel}`,
      ` * 编译时间: ${now}`,
      ` * 编译器版本: ${COMPILER_VERSION}`,
      ` *`,
      ` * 此文件可直接通过 Node.js 执行：`,
      ` *   node compiled.js`,
      ` *   node compiled.js --config vars.json`,
      ` *`,
      ` * 运行时 API 已内联，无需 runner.ts 或 vm context`,
      ` */`,
      ``,
    ].join("\n");
  }
  
  // VM 模式的文件头（保持原逻辑）
  return [
    `/**`,
    ` * 自动生成的执行代码`,
    ` * 起始节点: ${startNodeLabel}`,
    ` * 编译时间: ${now}`,
    ` * 编译器版本: ${COMPILER_VERSION}`,
    ` *`,
    ` * 运行时 API 说明（由 runner.ts 注入 vm context）：`,
    ` *   env          - 只读环境变量对象`,
    ` *   threadVars   - 线程变量池（只读代理，修改请使用 setVar）`,
    ` *   setVar(name, value)    - 更新线程变量`,
    ` *   outVars      - 线程输出变量池（只读代理，修改请使用 setOutVar）`,
    ` *   setOutVar(name, value) - 更新线程输出变量`,
    ` *   console.log / warn / error - 日志输出`,
    ` *   Port          - 端口枚举（用于条件路由）`,
    ` *   __nodeStart__(id, label)    - 标记节点开始执行`,
    ` *   __nodeComplete__(id)         - 标记节点执行完成`,
    ` *   __nodeError__(id)            - 标记节点执行出错`,
    ` *   __nodeSkip__(id)             - 标记节点跳过`,
    ` *   __nodeOutput__(id, map)      - 发送节点输出`,
    ` *   __log__(id, label, level, msg) - 发送日志`,
    ` *   __checkStopped__()           - 检查是否停止执行`,
    ` *   __normalizePort__(rawPort)   - 标准化端口名`,
    ` *   __updateConsoleContext__(id, label) - 更新 console 节点上下文`,
    ` */`,
    ``,
  ].join("\n");
}

/**
 * 生成所有可达节点的 outputMap 声明语句
 */
function generateMapDeclarations(reachableNodes: InlineFlowNode[]): string {
  const lines: string[] = [
    "// ─── 输出 Map 声明 ─────────────────────────────────────────────",
  ];
  for (const node of reachableNodes) {
    if (node.data.nodeType === "flashback") continue;
    const sanitizedId = sanitizeNodeId(node.id);
    lines.push(`const node_${sanitizedId}_map = {};`);
  }
  lines.push("");
  return lines.join("\n");
}

// ─── 编译主函数 ────────────────────────────────────────────────────────────────

/**
 * 编译流程图
 *
 * 编译步骤：
 * 1. BFS 收集从 startNodeId 可达的所有节点和边
 * 2. 计算内容哈希，命中缓存则直接返回
 * 3. 对可达节点进行拓扑排序
 * 4. 对每个节点的用户代码进行转换（提取 main 函数体，生成 node_xxx 函数）
 * 5. 生成 outputMap 声明
 * 6. 生成 __main__ 入口函数（内联所有执行调度逻辑）
 * 7. 组装完整 JS 代码文件
 * 8. 对编译后的 JS 代码进行语法检查
 * 9. 写入缓存并返回结果
 */
export function compile(input: CompileInput): CompileResult {
  const {
    startNodeId,
    nodes,
    edges,
    envVars,
    threadVars,
    threadOutVars,
    standalone = false,
  } = input;

  const allErrors: CompileError[] = [];

  // ── 步骤 1：收集可达节点 ──────────────────────────────────────────────────
  const reachableIds = collectReachableNodeIds(startNodeId, edges);
  const reachableNodes: InlineFlowNode[] = nodes.filter((n) =>
    reachableIds.has(n.id),
  );
  const reachableEdges: InlineFlowEdge[] = edges.filter(
    (e) => reachableIds.has(e.source) && reachableIds.has(e.target),
  );

  if (reachableNodes.length === 0) {
    return {
      success: false,
      errors: [
        {
          nodeId: startNodeId,
          nodeName: startNodeId,
          message: `未找到起始节点 "${startNodeId}"，请检查节点 ID 是否正确`,
        },
      ],
    };
  }

  // ── 步骤 2：计算内容哈希 + 缓存命中检查 ──────────────────────────────────
  // Standalone 模式跳过缓存（因为内联了变量值，不同变量会产生不同代码）
  const contentHash = computeContentHash(reachableNodes, reachableEdges);
  if (!standalone) {
    const cached = globalCache.get(startNodeId, contentHash);
    if (cached) {
      console.log(`[Compiler] 缓存命中，跳过编译 (startNodeId: ${startNodeId})`);
      return {
        success: true,
        jsCode: cached.jsCode,
        contentHash: cached.contentHash,
        fromCache: true,
      };
    }
  }

  // ── 步骤 3：拓扑排序 ──────────────────────────────────────────────────────
  const sortedNodes = topologicalSort(startNodeId, reachableNodes, edges);

  // ── 步骤 4：查找 startNode 用于头部注释 ──────────────────────────────────
  const startNode = nodes.find((n) => n.id === startNodeId);
  const startNodeLabel = startNode?.data.label ?? startNodeId;

  // ── 步骤 5：代码转换（生成 node_xxx 函数定义） ─────────────────────────
  const nodeFunctionCodes: string[] = [];

  for (const node of sortedNodes) {
    if (node.data.nodeType === "flashback") continue;

    const { transformedCode, errors } = transformNodeCode(
      node.id,
      node.data.label,
      node.data.code ?? "",
      node.data.inputVars ?? [],
    );

    if (errors.length > 0) {
      allErrors.push(...errors);
    }

    nodeFunctionCodes.push(`// ── 节点: ${node.data.label} (${node.id}) ──`);
    nodeFunctionCodes.push(transformedCode);
    nodeFunctionCodes.push("");
  }

  // ── 步骤 6：生成 __main__ 入口函数 ───────────────────────────────────────
  const mainFunction = generateMainFunction(
    startNodeId,
    sortedNodes,
    edges,
    reachableIds,
  );

  // ── 步骤 7：组装完整 JS 代码 ──────────────────────────────────────────────
  let jsCode: string;
  
  if (standalone) {
    // Standalone 模式：内联运行时 + 自执行尾部
    const standaloneRuntime = generateStandaloneRuntime(
      envVars || {},
      threadVars || {},
      threadOutVars || {},
    );
    const fileHeader = generateFileHeader(startNodeLabel, true);
    const mapDeclarations = generateMapDeclarations(sortedNodes);
    const autoExecuteFooter = generateAutoExecuteFooter();

    jsCode = [
      standaloneRuntime,
      fileHeader,
      "// ═══ 编译产物 ═════════════════════════════════════════════════════",
      "",
      mapDeclarations,
      "// ─── 节点函数定义 ──────────────────────────────────────────────────",
      "",
      ...nodeFunctionCodes,
      mainFunction,
      autoExecuteFooter,
    ].join("\n");
  } else {
    // VM 模式：保持原逻辑
    const fileHeader = generateFileHeader(startNodeLabel, false);
    const mapDeclarations = generateMapDeclarations(sortedNodes);

    jsCode = [
      fileHeader,
      mapDeclarations,
      "// ─── 节点函数定义 ──────────────────────────────────────────────────",
      "",
      ...nodeFunctionCodes,
      mainFunction,
    ].join("\n");
  }

  // ── 步骤 8：语法检查 ──────────────────────────────────────────────────────
  try {
    if (standalone) {
      // Standalone 模式：移除 shebang 后再检查语法
      // shebang 行在实际运行时会被 Node.js 忽略，但在语法检查时需要移除
      let codeToCheck = jsCode;
      if (jsCode.startsWith('#!')) {
        // 移除第一行 shebang
        const firstLineEnd = jsCode.indexOf('\n');
        if (firstLineEnd !== -1) {
          codeToCheck = jsCode.substring(firstLineEnd + 1);
        }
      }
      // 使用 vm.Script 检查（比 Function 构造器更准确）
      new vm.Script(codeToCheck, { filename: "compiled-standalone.js" });
    } else {
      // VM 模式：使用 vm.Script 检查
      new vm.Script(jsCode, { filename: "compiled-flow.js" });
    }
  } catch (syntaxError) {
    const errMsg =
      syntaxError instanceof Error ? syntaxError.message : String(syntaxError);
    allErrors.push({
      nodeId: startNodeId,
      nodeName: startNodeLabel,
      message: `JS 语法检查失败: ${errMsg}`,
    });
    return {
      success: false,
      errors: allErrors,
    };
  }

  // ── 步骤 9：如果有编译错误（但语法正确），仍返回失败 ─────────────────────
  if (allErrors.length > 0) {
    return {
      success: false,
      jsCode,
      errors: allErrors,
      contentHash,
    };
  }

  // ── 步骤 10：写入缓存（仅 VM 模式） ───────────────────────────────────────
  if (!standalone) {
    const cacheEntry: CacheEntry = {
      contentHash,
      jsCode,
      compiledAt: Date.now(),
    };
    globalCache.set(startNodeId, cacheEntry);
  }

  return {
    success: true,
    jsCode,
    contentHash,
    fromCache: false,
  };
}

/**
 * 使指定起始节点的编译缓存失效
 */
export function invalidateCache(startNodeId: string): void {
  globalCache.invalidate(startNodeId);
}

/**
 * 清空所有编译缓存
 */
export function clearCache(): void {
  globalCache.clear();
}

/**
 * 获取全局编译缓存实例（供测试或诊断使用）
 */
export function getCompileCache(): CompileCache {
  return globalCache;
}
