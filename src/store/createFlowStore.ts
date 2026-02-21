/**
 * FlowStore - 画布状态管理（适配新 JS 文件架构）
 * 
 * 核心变更：
 * - 移除 inputVars/outputVars/environmentVariables/threadVariables
 * - 使用统一的全局 vars Map（VarEntry[]）
 * - 节点 ID = 函数名
 * - 每次操作同步更新 JS 文件内容
 */

import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  type Connection,
  type NodeChange,
  type EdgeChange,
} from 'reactflow';
import type {
  FlowNode,
  FlowEdge,
  NodeType,
  NodeData,
  NodeExecutionStatus,
  VarEntry,
} from '@/types';
import { parseJsFile, parseDynamicPorts } from '@/utils/jsFileParser';
import type { ParsedNode, ParsedEdge, ParsedVar } from '@/utils/jsFileParser';
import {
  generateFullJsFile,
  addNodeFunction,
  removeNodeFunction,
  updateNodePosition,
  updateNodeLabel,
  updateNodeCode,
  updateVarsMap,
  regenerateMain,
} from '@/utils/jsFileUpdater';

// ═══════════════════════════════════════════════════════════════════
// 类型定义
// ═══════════════════════════════════════════════════════════════════

export interface FlowStore {
  // ─── 状态 ────────────────────────────────────────────────────
  nodes: FlowNode[];
  edges: FlowEdge[];
  vars: VarEntry[];           // 全局变量池（替代 environmentVariables）
  selectedNodeId: string | null;
  jsFileContent: string;      // 当前 JS 文件的完整内容

  // ─── ReactFlow 回调 ─────────────────────────────────────────
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;

  // ─── 节点操作 ───────────────────────────────────────────────
  addNode: (nodeType: NodeType, position: { x: number; y: number }) => void;
  removeNode: (nodeId: string) => void;
  updateNodeData: (nodeId: string, data: Partial<NodeData>) => void;
  /** 将内存中节点的最新 code 同步到 JS 文件（解析端口 + 重新生成 __main__） */
  flushNodeCodeToFile: (nodeId: string) => void;
  setSelectedNode: (nodeId: string | null) => void;
  duplicateNodes: (nodeIds: string[]) => void;

  // ─── 变量池操作 ─────────────────────────────────────────────
  addVar: () => void;
  removeVar: (key: string) => void;
  updateVar: (oldKey: string, newKey: string, newValue: any) => void;

  // ─── 执行状态 ───────────────────────────────────────────────
  setNodeExecutionStatus: (nodeId: string, status: NodeExecutionStatus) => void;
  resetAllExecutionStatus: () => void;

  // ─── 画布操作 ───────────────────────────────────────────────
  getUpstreamNodes: (nodeId: string) => FlowNode[];
  findEventStartNode: () => FlowNode | undefined;

  // ─── JS 文件同步 ────────────────────────────────────────────
  /** 从 JS 文件内容加载画布状态（打开项目时调用） */
  loadFromJsFile: (jsContent: string) => void;
  /** 获取当前的 JS 文件内容 */
  getJsFileContent: () => string;
  /** 设置画布状态（兼容方法） */
  setFlow: (nodes: FlowNode[], edges: FlowEdge[], vars?: VarEntry[]) => void;
}

export type FlowStoreApi = StoreApi<FlowStore>;

// ═══════════════════════════════════════════════════════════════════
// 转换函数：ParsedNode/ParsedEdge ↔ FlowNode/FlowEdge
// ═══════════════════════════════════════════════════════════════════

/**
 * ParsedNode → FlowNode
 */
function parsedNodeToFlowNode(parsed: ParsedNode): FlowNode {
  return {
    id: parsed.id,
    type: 'custom',
    position: parsed.position,
    data: {
      label: parsed.label,
      nodeType: parsed.nodeType,
      executionStatus: 'idle',
      code: parsed.code,
      dynamicPorts: parsed.dynamicPorts.length > 0 ? parsed.dynamicPorts : undefined,
    },
  };
}

/**
 * FlowNode → ParsedNode
 */
function flowNodeToParsedNode(node: FlowNode): ParsedNode {
  return {
    id: node.id,
    label: node.data.label,
    nodeType: node.data.nodeType,
    position: node.position,
    code: node.data.code,
    fullCode: '',  // 生成器会重新生成
    dynamicPorts: node.data.dynamicPorts || [],
  };
}

/**
 * ParsedEdge → FlowEdge
 */
function parsedEdgeToFlowEdge(parsed: ParsedEdge, index: number): FlowEdge {
  return {
    id: `e-${parsed.source}-${parsed.target}-${index}`,
    source: parsed.source,
    target: parsed.target,
    sourceHandle: parsed.sourceHandle || 'default',
    targetHandle: 'input',
    type: 'smoothstep',
    data: { isLoop: parsed.isLoop },
  };
}

/**
 * FlowEdge → ParsedEdge
 */
function flowEdgeToParsedEdge(edge: FlowEdge): ParsedEdge {
  return {
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle || 'default',
    isLoop: edge.data?.isLoop,
  };
}

/**
 * ParsedVar → VarEntry
 */
function parsedVarToVarEntry(parsed: ParsedVar): VarEntry {
  return {
    key: parsed.key,
    value: parsed.value,
  };
}

/**
 * VarEntry → ParsedVar
 */
function varEntryToParsedVar(varEntry: VarEntry): ParsedVar {
  return {
    key: varEntry.key,
    value: varEntry.value,
  };
}

// ═══════════════════════════════════════════════════════════════════
// 辅助函数
// ═══════════════════════════════════════════════════════════════════

/**
 * 根据节点类型返回默认标签名
 */
function getDefaultLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'execute':
      return '执行画布';
    case 'normal':
      return '普通节点';
    default:
      return '未知节点';
  }
}

/**
 * 根据节点类型返回默认代码
 */
function getDefaultCode(nodeType: NodeType): string {
  if (nodeType === 'event-start') {
    return '';
  }
  
  if (nodeType === 'execute') {
    return '  // 执行画布节点\n  // 配置将在右侧面板中设置';
  }
  
  // normal 节点的默认代码
  return `  // 在这里编写代码
  // 读取变量: const value = vars.get("key");
  // 写入变量: vars.set("key", value);
  
  // 返回值示例（可选）:
  // return { data: "some result" };
  
  // 分支路由示例（需要在代码中定义 __ports__）:
  // const __ports__ = ["success", "fail"];
  // return { __port__: "success", data: "..." };`;
}

/**
 * 生成唯一的节点函数名
 */
function generateUniqueFunctionName(existingNodes: FlowNode[]): string {
  const existingIds = new Set(existingNodes.map(n => n.id));
  let counter = 1;
  
  while (true) {
    const candidateId = `node_${counter}`;
    if (!existingIds.has(candidateId)) {
      return candidateId;
    }
    counter++;
  }
}

// ═══════════════════════════════════════════════════════════════════
// Store 创建函数
// ═══════════════════════════════════════════════════════════════════

export function createFlowStore(): StoreApi<FlowStore> {
  return createStore<FlowStore>((set, get) => ({
    // ─── 初始状态 ─────────────────────────────────────────────
    nodes: [],
    edges: [],
    vars: [],
    selectedNodeId: null,
    jsFileContent: '',

    // ─── ReactFlow 回调 ───────────────────────────────────────

    /**
     * 处理节点变更（位置、选中、删除等）
     */
    onNodesChange: (changes) => {
      // 过滤掉对 event-start 节点的删除操作
      const filteredChanges = changes.filter((change) => {
        if (change.type === 'remove') {
          const node = get().nodes.find((n) => n.id === change.id);
          if (node?.data.nodeType === 'event-start') {
            console.warn('不允许删除 event-start 节点');
            return false;
          }
        }
        return true;
      });

      // 应用节点变更
      set((state) => ({
        nodes: applyNodeChanges(filteredChanges, state.nodes),
      }));

      // 检查是否有位置变更，需要同步更新 JS 文件
      const positionChanges = filteredChanges.filter(
        (change) => change.type === 'position' && change.position
      );

      if (positionChanges.length > 0) {
        let updatedContent = get().jsFileContent;

        for (const change of positionChanges) {
          if (change.type === 'position' && change.position) {
            const nodeId = change.id;
            const newPosition = change.position;
            
            try {
              updatedContent = updateNodePosition(updatedContent, nodeId, newPosition);
            } catch (error) {
              console.error(`更新节点 ${nodeId} 位置时出错:`, error);
            }
          }
        }

        set({ jsFileContent: updatedContent });
      }
    },

    /**
     * 处理边变更
     */
    onEdgesChange: (changes) => {
      set((state) => ({
        edges: applyEdgeChanges(changes, state.edges),
      }));

      // 边变更后需要重新生成 __main__
      const state = get();
      const parsedNodes = state.nodes.map(flowNodeToParsedNode);
      const parsedEdges = state.edges.map(flowEdgeToParsedEdge);

      try {
        const updatedContent = regenerateMain(
          state.jsFileContent,
          parsedNodes,
          parsedEdges
        );
        set({ jsFileContent: updatedContent });
      } catch (error) {
        console.error('重新生成 __main__ 时出错:', error);
      }
    },

    /**
     * 处理新连接
     */
    onConnect: (connection) => {
      const { source, target, sourceHandle, targetHandle } = connection;

      // 验证连接
      if (!source || !target) return;
      if (source === target) {
        console.warn('不允许自连接');
        return;
      }

      const state = get();

      // 检查目标端口是否已有连接（每个输入端口最多1条边）
      const existingEdgeToTarget = state.edges.find(
        (edge) => edge.target === target && edge.targetHandle === targetHandle
      );

      if (existingEdgeToTarget) {
        console.warn('目标端口已有连接');
        return;
      }

      // 检查源端口是否已有连接（每个输出端口最多1条边）
      const existingEdgeFromSource = state.edges.find(
        (edge) => edge.source === source && edge.sourceHandle === sourceHandle
      );

      if (existingEdgeFromSource) {
        console.warn('源端口已有连接');
        return;
      }

      // 添加新边
      const newEdge = addEdge(
        {
          ...connection,
          type: 'smoothstep',
        },
        state.edges
      ) as FlowEdge[];

      set({ edges: newEdge });

      // 重新生成 __main__
      const parsedNodes = state.nodes.map(flowNodeToParsedNode);
      const parsedEdges = newEdge.map(flowEdgeToParsedEdge);

      try {
        const updatedContent = regenerateMain(
          state.jsFileContent,
          parsedNodes,
          parsedEdges
        );
        set({ jsFileContent: updatedContent });
      } catch (error) {
        console.error('重新生成 __main__ 时出错:', error);
      }
    },

    // ─── 节点操作 ─────────────────────────────────────────────

    /**
     * 添加新节点
     */
    addNode: (nodeType, position) => {
      const state = get();

      // event-start 节点只能有一个
      if (nodeType === 'event-start') {
        const existingStart = state.nodes.find((n) => n.data.nodeType === 'event-start');
        if (existingStart) {
          console.warn('画布中已存在 event-start 节点');
          return;
        }
      }

      // 生成唯一函数名
      const nodeId = nodeType === 'event-start' 
        ? 'event_start' 
        : generateUniqueFunctionName(state.nodes);

      const label = getDefaultLabel(nodeType);
      const code = getDefaultCode(nodeType);

      // 创建 ReactFlow 节点
      const newFlowNode: FlowNode = {
        id: nodeId,
        type: 'custom',
        position,
        data: {
          label,
          nodeType,
          executionStatus: 'idle',
          code,
        },
      };

      // 创建 ParsedNode（用于更新 JS 文件）
      const newParsedNode: ParsedNode = {
        id: nodeId,
        label,
        nodeType,
        position,
        code,
        fullCode: '',
        dynamicPorts: [],
      };

      // 更新 JS 文件
      try {
        const parsedEdges = state.edges.map(flowEdgeToParsedEdge);
        const updatedContent = addNodeFunction(
          state.jsFileContent,
          newParsedNode,
          parsedEdges
        );

        set({
          nodes: [...state.nodes, newFlowNode],
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('添加节点函数时出错:', error);
      }
    },

    /**
     * 删除节点
     */
    removeNode: (nodeId) => {
      const state = get();
      const node = state.nodes.find((n) => n.id === nodeId);

      if (!node) return;

      // 不允许删除 event-start 节点
      if (node.data.nodeType === 'event-start') {
        console.warn('不允许删除 event-start 节点');
        return;
      }

      // 删除节点和相关边
      const newNodes = state.nodes.filter((n) => n.id !== nodeId);
      const newEdges = state.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      );

      // 更新 JS 文件
      try {
        const parsedNodes = newNodes.map(flowNodeToParsedNode);
        const parsedEdges = newEdges.map(flowEdgeToParsedEdge);
        const updatedContent = removeNodeFunction(
          state.jsFileContent,
          nodeId,
          parsedNodes,
          parsedEdges
        );

        set({
          nodes: newNodes,
          edges: newEdges,
          jsFileContent: updatedContent,
          selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
        });
      } catch (error) {
        console.error('删除节点函数时出错:', error);
      }
    },

    /**
     * 更新节点数据（内存状态）
     * code 字段的变更只更新内存，不立即写入 JS 文件。
     * JS 文件的同步由 flushNodeCodeToFile 在编辑器失焦时触发。
     */
    updateNodeData: (nodeId, data) => {
      const state = get();
      const node = state.nodes.find((n) => n.id === nodeId);

      if (!node) return;

      // 更新内存中的节点数据
      let updatedNodes = state.nodes.map((n) =>
        n.id === nodeId
          ? { ...n, data: { ...n.data, ...data } }
          : n
      );

      set({ nodes: updatedNodes });

      // 只有非 code 的字段变更才立即同步到 JS 文件
      let updatedContent = state.jsFileContent;

      try {
        // 更新 label（需要同步到 JSDoc @node 标记 + 重新生成 __main__）
        if (data.label !== undefined && data.label !== node.data.label) {
          // 如果同时传入了 code，说明是模板插入场景
          // 需要先将 code 写入 JS 文件，同时解析 dynamicPorts
          if (data.code !== undefined && data.code !== node.data.code) {
            updatedContent = updateNodeCode(updatedContent, nodeId, data.code);
            // 解析新代码中的 dynamicPorts 并更新到内存节点
            const newPorts = parseDynamicPorts(data.code);
            updatedNodes = updatedNodes.map((n) =>
              n.id === nodeId
                ? { ...n, data: { ...n.data, dynamicPorts: newPorts } }
                : n
            );
            set({ nodes: updatedNodes });
          }
          const parsedNodes = updatedNodes.map(flowNodeToParsedNode);
          const parsedEdges = state.edges.map(flowEdgeToParsedEdge);
          updatedContent = updateNodeLabel(
            updatedContent,
            nodeId,
            data.label,
            parsedNodes,
            parsedEdges
          );
          set({ jsFileContent: updatedContent });
          return;
        }

        // 如果只改了 code，不写入 JS 文件（等 blur 时 flushNodeCodeToFile 处理）
        // 其他字段（dynamicPorts、executionStatus、executeConfig）也只更新内存状态
      } catch (error) {
        console.error('更新节点数据时出错:', error);
      }
    },

    /**
     * 将节点的最新 code 同步到 JS 文件
     * 在编辑器失去焦点时调用：
     * 1. 从内存中的 code 解析 dynamicPorts
     * 2. 更新 JS 文件中的函数体
     * 3. 如果端口发生变化，重新生成 __main__
     */
    flushNodeCodeToFile: (nodeId) => {
      const state = get();
      const node = state.nodes.find((n) => n.id === nodeId);

      if (!node) return;

      try {
        let updatedContent = state.jsFileContent;

        // 1. 写入代码到 JS 文件
        updatedContent = updateNodeCode(updatedContent, nodeId, node.data.code);

        // 2. 解析新代码中的 dynamicPorts
        const newPorts = parseDynamicPorts(node.data.code);
        const oldPortIds = (node.data.dynamicPorts || []).map(p => p.id).sort().join(',');
        const newPortIds = newPorts.map(p => p.id).sort().join(',');
        const portsChanged = oldPortIds !== newPortIds;

        // 3. 更新内存中的 dynamicPorts
        if (portsChanged) {
          const updatedNodes = state.nodes.map((n) =>
            n.id === nodeId
              ? { ...n, data: { ...n.data, dynamicPorts: newPorts } }
              : n
          );
          set({ nodes: updatedNodes });

          // 4. 端口变化时重新生成 __main__
          const parsedNodes = updatedNodes.map(flowNodeToParsedNode);
          const parsedEdges = state.edges.map(flowEdgeToParsedEdge);
          updatedContent = regenerateMain(updatedContent, parsedNodes, parsedEdges);
        }

        set({ jsFileContent: updatedContent });
      } catch (error) {
        console.error('同步节点代码到文件时出错:', error);
      }
    },

    /**
     * 设置选中的节点
     */
    setSelectedNode: (nodeId) => {
      set({ selectedNodeId: nodeId });
    },

    /**
     * 复制节点
     */
    duplicateNodes: (nodeIds) => {
      const state = get();
      const nodesToDuplicate = state.nodes.filter((n) => nodeIds.includes(n.id));

      if (nodesToDuplicate.length === 0) return;

      const newNodes: FlowNode[] = [];
      const parsedNodes: ParsedNode[] = [];

      for (const node of nodesToDuplicate) {
        // 不允许复制 event-start 节点
        if (node.data.nodeType === 'event-start') {
          continue;
        }

        // 生成新的节点 ID
        const newNodeId = generateUniqueFunctionName([...state.nodes, ...newNodes]);

        // 创建新节点（位置偏移）
        const newNode: FlowNode = {
          ...node,
          id: newNodeId,
          position: {
            x: node.position.x + 50,
            y: node.position.y + 50,
          },
          data: {
            ...node.data,
            label: `${node.data.label} (副本)`,
            executionStatus: 'idle',
          },
        };

        newNodes.push(newNode);

        // 创建 ParsedNode
        const parsedNode: ParsedNode = {
          id: newNodeId,
          label: newNode.data.label,
          nodeType: newNode.data.nodeType,
          position: newNode.position,
          code: newNode.data.code,
          fullCode: '',
          dynamicPorts: newNode.data.dynamicPorts || [],
        };

        parsedNodes.push(parsedNode);
      }

      if (newNodes.length === 0) return;

      // 更新 JS 文件（批量添加节点）
      let updatedContent = state.jsFileContent;

      try {
        const currentEdges = state.edges.map(flowEdgeToParsedEdge);

        for (const parsedNode of parsedNodes) {
          updatedContent = addNodeFunction(updatedContent, parsedNode, currentEdges);
        }

        set({
          nodes: [...state.nodes, ...newNodes],
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('复制节点时出错:', error);
      }
    },

    // ─── 变量池操作 ───────────────────────────────────────────

    /**
     * 添加新变量
     */
    addVar: () => {
      const state = get();
      
      // 生成唯一的变量名
      const existingKeys = new Set(state.vars.map(v => v.key));
      let counter = 1;
      let newKey = 'newVar';
      
      while (existingKeys.has(newKey)) {
        newKey = `newVar${counter}`;
        counter++;
      }

      const newVar: VarEntry = {
        key: newKey,
        value: null,
      };

      const updatedVars = [...state.vars, newVar];

      // 更新 JS 文件
      try {
        const parsedVars = updatedVars.map(varEntryToParsedVar);
        const updatedContent = updateVarsMap(state.jsFileContent, parsedVars);

        set({
          vars: updatedVars,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('添加变量时出错:', error);
      }
    },

    /**
     * 删除变量
     */
    removeVar: (key) => {
      const state = get();
      const updatedVars = state.vars.filter((v) => v.key !== key);

      // 更新 JS 文件
      try {
        const parsedVars = updatedVars.map(varEntryToParsedVar);
        const updatedContent = updateVarsMap(state.jsFileContent, parsedVars);

        set({
          vars: updatedVars,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('删除变量时出错:', error);
      }
    },

    /**
     * 更新变量
     */
    updateVar: (oldKey, newKey, newValue) => {
      const state = get();
      
      // 检查新键名是否已存在（除了当前变量）
      const existingVar = state.vars.find(v => v.key === newKey && v.key !== oldKey);
      if (existingVar) {
        console.warn(`变量名 "${newKey}" 已存在`);
        return;
      }

      const updatedVars = state.vars.map((v) =>
        v.key === oldKey ? { key: newKey, value: newValue } : v
      );

      // 更新 JS 文件
      try {
        const parsedVars = updatedVars.map(varEntryToParsedVar);
        const updatedContent = updateVarsMap(state.jsFileContent, parsedVars);

        set({
          vars: updatedVars,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('更新变量时出错:', error);
      }
    },

    // ─── 执行状态 ─────────────────────────────────────────────

    /**
     * 设置节点执行状态
     */
    setNodeExecutionStatus: (nodeId, status) => {
      set((state) => ({
        nodes: state.nodes.map((node) =>
          node.id === nodeId
            ? { ...node, data: { ...node.data, executionStatus: status } }
            : node
        ),
      }));
    },

    /**
     * 重置所有节点的执行状态
     */
    resetAllExecutionStatus: () => {
      set((state) => ({
        nodes: state.nodes.map((node) => ({
          ...node,
          data: { ...node.data, executionStatus: 'idle' as NodeExecutionStatus },
        })),
      }));
    },

    // ─── 画布操作 ─────────────────────────────────────────────

    /**
     * 获取上游节点
     */
    getUpstreamNodes: (nodeId) => {
      const state = get();
      const upstreamEdges = state.edges.filter((edge) => edge.target === nodeId);
      const upstreamNodeIds = upstreamEdges.map((edge) => edge.source);
      return state.nodes.filter((node) => upstreamNodeIds.includes(node.id));
    },

    /**
     * 查找 event-start 节点
     */
    findEventStartNode: () => {
      return get().nodes.find((node) => node.data.nodeType === 'event-start');
    },

    // ─── JS 文件同步 ──────────────────────────────────────────

    /**
     * 从 JS 文件内容加载画布状态
     */
    loadFromJsFile: (jsContent) => {
      try {
        const parsed = parseJsFile(jsContent);
        
        console.log('[FlowStore] 解析结果:', {
          nodeCount: parsed.nodes.length,
          edgeCount: parsed.edges.length,
          varCount: parsed.vars.length,
          nodes: parsed.nodes.map(n => ({ id: n.id, label: n.label, type: n.nodeType, position: n.position }))
        });

        // 转换为 FlowNode/FlowEdge/VarEntry
        const nodes = parsed.nodes.map(parsedNodeToFlowNode);
        const edges = parsed.edges.map((e, i) => parsedEdgeToFlowEdge(e, i));
        const vars = parsed.vars.map(parsedVarToVarEntry);

        set({
          nodes,
          edges,
          vars,
          jsFileContent: jsContent,
          selectedNodeId: null,
        });
      } catch (error) {
        console.error('从 JS 文件加载画布状态时出错:', error);
      }
    },

    /**
     * 获取当前的 JS 文件内容
     */
    getJsFileContent: () => {
      return get().jsFileContent;
    },

    /**
     * 设置画布状态（兼容方法）
     */
    setFlow: (nodes, edges, vars = []) => {
      // 转换为 ParsedNode/ParsedEdge/ParsedVar
      const parsedNodes = nodes.map(flowNodeToParsedNode);
      const parsedEdges = edges.map(flowEdgeToParsedEdge);
      const parsedVars = vars.map(varEntryToParsedVar);

      // 生成完整的 JS 文件
      try {
        const jsContent = generateFullJsFile(parsedNodes, parsedEdges, parsedVars);

        set({
          nodes,
          edges,
          vars,
          jsFileContent: jsContent,
          selectedNodeId: null,
        });
      } catch (error) {
        console.error('设置画布状态时出错:', error);
      }
    },
  }));
}
