/**
 * FlowStore - 画布状态管理（适配新 IO/Vars 架构）
 *
 * 核心变更：
 * - 移除旧的 VarEntry 状态
 * - 新增 inputSchema、outputSchema、varDeclarations 状态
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
  IOField,
  VarDeclaration,
  JumpConfig,
} from '@/types';
import { parseJsFile, parseDynamicPorts } from '@/utils/jsFileParser';
import type { ParsedNode, ParsedEdge } from '@/utils/jsFileParser';
import {
  generateFullJsFile,
  addNodeFunction,
  removeNodeFunction,
  updateNodePosition,
  updateNodeLabel,
  updateNodeCode,
  updateSchemaBlock,
  regenerateMain,
  generateExecuteNodeCode,
  updateJSDocTag,
} from '@/utils/jsFileUpdater';
import { scanVarsFromNodes } from '@/utils/varsParser';

// ═══════════════════════════════════════════════════════════════════
// 类型定义
// ═══════════════════════════════════════════════════════════════════

export interface FlowStore {
  // ─── 状态 ────────────────────────────────────────────────────
  nodes: FlowNode[];
  edges: FlowEdge[];
  inputSchema: IOField[];           // API 输入 Schema
  outputSchema: IOField[];          // API 输出 Schema
  varDeclarations: VarDeclaration[]; // 变量池声明
  selectedNodeId: string | null;
  jsFileContent: string;            // 当前 JS 文件的完整内容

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
  /** 更新跳转节点配置 */
  updateJumpConfig: (nodeId: string, config: Partial<JumpConfig>) => void;

  // ─── Input Schema 操作 ──────────────────────────────────────
  addInputField: () => void;
  removeInputField: (name: string) => void;
  updateInputField: (oldName: string, field: IOField) => void;
  /** 批量设置整个 Input Schema（用于源码模式） */
  setInputSchema: (fields: IOField[]) => void;

  // ─── Output Schema 操作 ─────────────────────────────────────
  addOutputField: () => void;
  removeOutputField: (name: string) => void;
  updateOutputField: (oldName: string, field: IOField) => void;
  /** 批量设置整个 Output Schema（用于源码模式） */
  setOutputSchema: (fields: IOField[]) => void;

  // ─── 变量池操作（已移除手动操作，改为自动解析） ─────────────
  // 变量声明现在通过 scanVarsFromNodes 自动解析生成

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
  setFlow: (nodes: FlowNode[], edges: FlowEdge[], inputSchema?: IOField[], outputSchema?: IOField[], varDeclarations?: VarDeclaration[]) => void;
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
      jumpConfig: parsed.jumpConfig ? { ...parsed.jumpConfig } : undefined,
      executeConfig: parsed.executeConfig ? { ...parsed.executeConfig } : undefined,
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
    jumpConfig: node.data.jumpConfig ? { ...node.data.jumpConfig } : undefined,
    executeConfig: node.data.executeConfig ? { ...node.data.executeConfig } : undefined,
  };
}

/**
 * ParsedEdge → FlowEdge
 */
function parsedEdgeToFlowEdge(parsed: ParsedEdge, index: number): FlowEdge {
  const baseEdge: FlowEdge = {
    id: `e-${parsed.source}-${parsed.target}-${index}`,
    source: parsed.source,
    target: parsed.target,
    sourceHandle: parsed.sourceHandle || 'default',
    targetHandle: parsed.isJumpBack ? 'jumpBackTarget' : 'input',
    type: 'smoothstep',
    data: {
      isJumpBack: parsed.isJumpBack,
      color: parsed.color
    },
  };

  // 如果是 jumpBack 边，添加样式
  if (parsed.isJumpBack) {
    baseEdge.animated = true;
    baseEdge.style = {
      strokeDasharray: '5,5',
      stroke: parsed.color || '#f59e0b'
    };
  }

  return baseEdge;
}

/**
 * FlowEdge → ParsedEdge
 */
function flowEdgeToParsedEdge(edge: FlowEdge): ParsedEdge {
  return {
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle || 'default',
    isJumpBack: edge.data?.isJumpBack,
    color: edge.data?.color,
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
    case 'jump':
      return '跳转节点';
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
  
  if (nodeType === 'jump') {
    return '  // return true 跳转到目标节点\n  // return false 继续往下走\n  return true;';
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
  return createStore<FlowStore>((set, get) => {
    /**
     * 刷新 parsedVars：扫描所有节点并更新变量声明
     * 同时将结果缓存到 JS 文件的 @var-declarations 中
     */
    const refreshParsedVars = () => {
      const state = get();
      
      // 1. 扫描所有节点，自动解析 vars 使用情况
      const parsedVars = scanVarsFromNodes(state.nodes);
      
      // 2. 更新 JS 文件中的 @var-declarations 块
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          state.inputSchema,
          state.outputSchema,
          parsedVars
        );
        
        // 3. 更新状态
        set({
          varDeclarations: parsedVars,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('[refreshParsedVars] 更新变量声明时出错:', error);
      }
    };

    return {
      // ─── 初始状态 ─────────────────────────────────────────────
      nodes: [],
      edges: [],
      inputSchema: [],
      outputSchema: [],
      varDeclarations: [],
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
      // 过滤掉对 jumpBack 边的删除操作
      const filteredChanges = changes.filter(change => {
        if (change.type === 'remove') {
          const edge = get().edges.find(e => e.id === change.id);
          if (edge?.data?.isJumpBack) {
            console.warn('不允许删除 jumpBack 边，请通过修改 jump 节点配置来管理');
            return false;  // 不允许删除 jumpBack 边
          }
        }
        return true;
      });

      set((state) => ({
        edges: applyEdgeChanges(filteredChanges, state.edges),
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

      // 创建 ReactFlow 节点数据
      const newNodeData: NodeData = {
        label,
        nodeType,
        executionStatus: 'idle',
        code,
      };

      // jump 节点默认配置
      if (nodeType === 'jump') {
        newNodeData.jumpConfig = {
          mode: 'condition',
          targetNodeId: '',
          maxCount: 10,
        };
      }

      // 创建 ReactFlow 节点
      const newFlowNode: FlowNode = {
        id: nodeId,
        type: 'custom',
        position,
        data: newNodeData,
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
        jumpConfig: newNodeData.jumpConfig,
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
        
        // 触发 vars 解析（创建新节点后）
        refreshParsedVars();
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
      let newNodes = state.nodes.filter((n) => n.id !== nodeId);
      let newEdges = state.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      );

      // 如果删除的是被 jump 节点指向的目标节点，清空相关 jump 节点的 targetNodeId
      const affectedJumpNodes = state.nodes.filter(
        (n) => n.data.nodeType === 'jump' && n.data.jumpConfig?.targetNodeId === nodeId
      );

      if (affectedJumpNodes.length > 0) {
        newNodes = newNodes.map((n) => {
          if (n.data.nodeType === 'jump' && n.data.jumpConfig?.targetNodeId === nodeId) {
            return {
              ...n,
              data: {
                ...n.data,
                jumpConfig: {
                  ...n.data.jumpConfig,
                  targetNodeId: '',
                },
              },
            };
          }
          return n;
        });

        // 删除这些 jump 节点的 jumpBack 边
        newEdges = newEdges.filter(
          (e) => !(affectedJumpNodes.some(jn => jn.id === e.source) && e.data?.isJumpBack)
        );
      }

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
        
        // 触发 vars 解析（删除节点后）
        refreshParsedVars();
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
        // 其他字段（dynamicPorts、executionStatus）也只更新内存状态
        
        // 如果更新了 executeConfig，同步生成代码到 JS 文件
        if (data.executeConfig !== undefined) {
          const updatedState = get();
          const targetNode = updatedState.nodes.find(n => n.id === nodeId);
          if (targetNode && targetNode.data.nodeType === 'execute') {
            try {
              let updatedContent = updatedState.jsFileContent;
              
              // 1. 将 executeConfig 元数据保存到 JSDoc 的 @execute-config 标记
              const configJson = JSON.stringify(targetNode.data.executeConfig);
              updatedContent = updateJSDocTag(updatedContent, nodeId, 'execute-config', configJson);
              
              if (targetNode.data.executeConfig?.compiledFilePath) {
                // 2. 生成新的函数体代码
                const newCode = generateExecuteNodeCode(targetNode.data.executeConfig);
                
                // 3. 同步更新节点的 code 字段
                const updatedNodesWithCode = updatedState.nodes.map(n =>
                  n.id === nodeId ? { ...n, data: { ...n.data, code: newCode } } : n
                );
                
                // 4. 更新 JS 文件中的函数体
                updatedContent = updateNodeCode(updatedContent, nodeId, newCode);
                
                // 5. 重新生成 __main__（因为 execute 配置可能改变了标签等）
                const parsedNodes = updatedNodesWithCode.map(flowNodeToParsedNode);
                const parsedEdges = updatedState.edges.map(flowEdgeToParsedEdge);
                updatedContent = regenerateMain(updatedContent, parsedNodes, parsedEdges);
                
                set({ nodes: updatedNodesWithCode, jsFileContent: updatedContent });
                
                // 触发 vars 解析（execute 节点配置变化后）
                refreshParsedVars();
              } else {
                set({ jsFileContent: updatedContent });
                
                // 触发 vars 解析（execute 节点配置变化后）
                refreshParsedVars();
              }
            } catch (error) {
              console.error('同步 execute 配置到 JS 文件时出错:', error);
            }
          }
        }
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
        
        // 触发 vars 解析（代码编辑器失焦后）
        refreshParsedVars();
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

    /**
     * 更新跳转节点配置
     * 自动管理 jumpBack 边的创建和删除
     */
    updateJumpConfig: (nodeId, config) => {
      const state = get();
      const node = state.nodes.find(n => n.id === nodeId);
      
      if (!node || node.data.nodeType !== 'jump') {
        console.warn(`节点 ${nodeId} 不是 jump 节点`);
        return;
      }

      // 合并新配置
      const oldConfig = node.data.jumpConfig || { mode: 'condition', targetNodeId: '', maxCount: 10 };
      const newConfig = { ...oldConfig, ...config };

      // 更新内存中的节点
      const updatedNodes = state.nodes.map(n =>
        n.id === nodeId
          ? { ...n, data: { ...n.data, jumpConfig: newConfig } }
          : n
      );

      // 管理 jumpBack 边
      // 1. 删除该 jump 节点的旧 jumpBack 边
      let updatedEdges = state.edges.filter(e =>
        !(e.source === nodeId && e.data?.isJumpBack === true)
      );
      
      // 2. 如果新的 targetNodeId 不为空，创建新的 jumpBack 边
      if (newConfig.targetNodeId) {
        const jumpBackEdge: FlowEdge = {
          id: `e-jumpback-${nodeId}-${newConfig.targetNodeId}`,
          source: nodeId,
          target: newConfig.targetNodeId,
          sourceHandle: 'jumpBack',
          targetHandle: 'jumpBackTarget',
          type: 'smoothstep',
          animated: true,
          style: { strokeDasharray: '5,5', stroke: '#f59e0b' },
          data: { isJumpBack: true, color: '#f59e0b' },
        };
        updatedEdges = [...updatedEdges, jumpBackEdge];
      }

      // 同步到 JS 文件
      // 精确定位目标节点的 JSDoc，避免匹配到其他函数的注释
      let updatedContent = state.jsFileContent;
      
      try {
        // 方法：先找到目标函数声明，然后向前查找紧挨着的 JSDoc 块
        // 步骤1: 找到函数声明的位置
        const functionDeclRegex = new RegExp(
          `(async\\s+)?function\\s+${nodeId}\\s*\\(`,
          'g'
        );
        
        const functionMatch = functionDeclRegex.exec(updatedContent);
        
        if (functionMatch) {
          const functionStart = functionMatch.index;
          
          // 步骤2: 从函数声明位置向前查找紧挨着的 JSDoc 块
          const beforeFunction = updatedContent.substring(0, functionStart);
          // 匹配紧挨着函数声明前的 JSDoc（允许中间有空白字符）
          const jsdocPattern = /\/\*\*(?:[^*]|\*(?!\/))*\*\/\s*$/;
          const jsdocMatch = beforeFunction.match(jsdocPattern);
          
          if (jsdocMatch) {
            const jsdocStart = functionStart - jsdocMatch[0].length;
            const jsdocEnd = functionStart;
            let jsdocBlock = jsdocMatch[0];
            
            // 更新 JSDoc 标记
            // 修复：使用 [^\n]* 替代 \S*，避免匹配到换行符后的 */
            jsdocBlock = jsdocBlock.replace(/@jump-mode\s+\S+/g, `@jump-mode ${newConfig.mode}`);
            jsdocBlock = jsdocBlock.replace(/@jump-target[^\n]*/g, `@jump-target ${newConfig.targetNodeId || ''}`);
            
            if (newConfig.mode === 'count') {
              // 确保有 @jump-count 标记
              if (/@jump-count/.test(jsdocBlock)) {
                jsdocBlock = jsdocBlock.replace(/@jump-count\s+\d+/g, `@jump-count ${newConfig.maxCount || 10}`);
              } else {
                // 在 */ 之前插入新行，保持正确的缩进
                jsdocBlock = jsdocBlock.replace(/(\n\s*)\*\/\s*$/, `$1 * @jump-count ${newConfig.maxCount || 10}\n */`);
              }
            } else {
              // 条件模式：移除 @jump-count 标记整行（包括前导空格、星号和换行符）
              jsdocBlock = jsdocBlock.replace(/^\s*\*\s*@jump-count\s+\d+\n/gm, '');
            }
            
            updatedContent = updatedContent.substring(0, jsdocStart) + jsdocBlock + updatedContent.substring(jsdocEnd);
          }
        }

        // 重新生成 __main__
        const parsedNodes = updatedNodes.map(flowNodeToParsedNode);
        const parsedEdges = updatedEdges.map(flowEdgeToParsedEdge);
        updatedContent = regenerateMain(updatedContent, parsedNodes, parsedEdges);

      } catch (e) {
        console.error('更新 JS 文件失败:', e);
      }

      set({
        nodes: updatedNodes,
        edges: updatedEdges,
        jsFileContent: updatedContent,
      });
    },

    // ─── Input Schema 操作 ────────────────────────────────────

    /**
     * 添加新 Input 字段
     */
    addInputField: () => {
      const state = get();
      
      // 生成唯一的字段名
      const existingNames = new Set(state.inputSchema.map(f => f.name));
      let counter = 1;
      let newName = 'field1';
      
      while (existingNames.has(newName)) {
        counter++;
        newName = `field${counter}`;
      }

      const newField: IOField = {
        name: newName,
        type: 'string',
      };

      const updatedInputSchema = [...state.inputSchema, newField];

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          updatedInputSchema,
          state.outputSchema,
          state.varDeclarations
        );

        set({
          inputSchema: updatedInputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('添加 Input 字段时出错:', error);
      }
    },

    /**
     * 删除 Input 字段
     */
    removeInputField: (name) => {
      const state = get();
      const updatedInputSchema = state.inputSchema.filter((f) => f.name !== name);

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          updatedInputSchema,
          state.outputSchema,
          state.varDeclarations
        );

        set({
          inputSchema: updatedInputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('删除 Input 字段时出错:', error);
      }
    },

    /**
     * 更新 Input 字段
     */
    updateInputField: (oldName, field) => {
      const state = get();
      
      // 检查新字段名是否已存在（除了当前字段）
      if (field.name !== oldName) {
        const existingField = state.inputSchema.find(f => f.name === field.name);
        if (existingField) {
          console.warn(`字段名 "${field.name}" 已存在`);
          return;
        }
      }

      const updatedInputSchema = state.inputSchema.map((f) =>
        f.name === oldName ? field : f
      );

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          updatedInputSchema,
          state.outputSchema,
          state.varDeclarations
        );

        set({
          inputSchema: updatedInputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('更新 Input 字段时出错:', error);
      }
    },

    /**
     * 批量设置整个 Input Schema（用于源码模式）
     */
    setInputSchema: (fields) => {
      const state = get();

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          fields,
          state.outputSchema,
          state.varDeclarations
        );

        set({
          inputSchema: fields,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('批量设置 Input Schema 时出错:', error);
      }
    },

    // ─── Output Schema 操作 ───────────────────────────────────

    /**
     * 添加新 Output 字段
     */
    addOutputField: () => {
      const state = get();
      
      // 生成唯一的字段名
      const existingNames = new Set(state.outputSchema.map(f => f.name));
      let counter = 1;
      let newName = 'field1';
      
      while (existingNames.has(newName)) {
        counter++;
        newName = `field${counter}`;
      }

      const newField: IOField = {
        name: newName,
        type: 'string',
      };

      const updatedOutputSchema = [...state.outputSchema, newField];

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          state.inputSchema,
          updatedOutputSchema,
          state.varDeclarations
        );

        set({
          outputSchema: updatedOutputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('添加 Output 字段时出错:', error);
      }
    },

    /**
     * 删除 Output 字段
     */
    removeOutputField: (name) => {
      const state = get();
      const updatedOutputSchema = state.outputSchema.filter((f) => f.name !== name);

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          state.inputSchema,
          updatedOutputSchema,
          state.varDeclarations
        );

        set({
          outputSchema: updatedOutputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('删除 Output 字段时出错:', error);
      }
    },

    /**
     * 更新 Output 字段
     */
    updateOutputField: (oldName, field) => {
      const state = get();
      
      // 检查新字段名是否已存在（除了当前字段）
      if (field.name !== oldName) {
        const existingField = state.outputSchema.find(f => f.name === field.name);
        if (existingField) {
          console.warn(`字段名 "${field.name}" 已存在`);
          return;
        }
      }

      const updatedOutputSchema = state.outputSchema.map((f) =>
        f.name === oldName ? field : f
      );

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          state.inputSchema,
          updatedOutputSchema,
          state.varDeclarations
        );

        set({
          outputSchema: updatedOutputSchema,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('更新 Output 字段时出错:', error);
      }
    },

    /**
     * 批量设置整个 Output Schema（用于源码模式）
     */
    setOutputSchema: (fields) => {
      const state = get();

      // 更新 JS 文件
      try {
        const updatedContent = updateSchemaBlock(
          state.jsFileContent,
          state.inputSchema,
          fields,
          state.varDeclarations
        );

        set({
          outputSchema: fields,
          jsFileContent: updatedContent,
        });
      } catch (error) {
        console.error('批量设置 Output Schema 时出错:', error);
      }
    },

    // ─── 变量池操作（已移除手动操作，改为自动解析） ───────────────
    // 变量声明现在通过 refreshParsedVars() 自动解析生成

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
     * 获取所有上游节点（递归获取所有可达的上游节点）
     */
    getUpstreamNodes: (nodeId) => {
      const state = get();
      const visited = new Set<string>();
      const result: FlowNode[] = [];
      
      // BFS 向上遍历获取所有上游节点
      const queue: string[] = [nodeId];
      visited.add(nodeId); // 标记起始节点，避免包含自己
      
      while (queue.length > 0) {
        const currentId = queue.shift()!;
        
        // 找到所有指向当前节点的边
        const incomingEdges = state.edges.filter((edge) => edge.target === currentId);
        
        for (const edge of incomingEdges) {
          const sourceId = edge.source;
          
          // 如果未访问过，添加到结果和队列中
          if (!visited.has(sourceId)) {
            visited.add(sourceId);
            const sourceNode = state.nodes.find((n) => n.id === sourceId);
            if (sourceNode) {
              result.push(sourceNode);
              queue.push(sourceId);
            }
          }
        }
      }
      
      return result;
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
          inputSchemaCount: parsed.inputSchema.length,
          outputSchemaCount: parsed.outputSchema.length,
          varDeclarationsCount: parsed.varDeclarations.length,
          nodes: parsed.nodes.map(n => ({ id: n.id, label: n.label, type: n.nodeType, position: n.position }))
        });

        // 转换为 FlowNode/FlowEdge
        const nodes = parsed.nodes.map(parsedNodeToFlowNode);
        const edges = parsed.edges.map((e, i) => parsedEdgeToFlowEdge(e, i));
        const { inputSchema, outputSchema, varDeclarations } = parsed;

        set({
          nodes,
          edges,
          inputSchema,
          outputSchema,
          varDeclarations,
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
    setFlow: (nodes, edges, inputSchema = [], outputSchema = [], varDeclarations = []) => {
      // 转换为 ParsedNode/ParsedEdge
      const parsedNodes = nodes.map(flowNodeToParsedNode);
      const parsedEdges = edges.map(flowEdgeToParsedEdge);

      // 生成完整的 JS 文件
      try {
        const jsContent = generateFullJsFile(parsedNodes, parsedEdges, inputSchema, outputSchema, varDeclarations);

        set({
          nodes,
          edges,
          inputSchema,
          outputSchema,
          varDeclarations,
          jsFileContent: jsContent,
          selectedNodeId: null,
        });
      } catch (error) {
        console.error('设置画布状态时出错:', error);
      }
    },
    };
  });
}
