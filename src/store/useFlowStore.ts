import { create } from 'zustand';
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
  InputVariable,
  OutputVariable,
  GlobalVariable,
} from '@/types';
import { generateNodeId, generateEdgeId, generateVarId } from '@/utils/idGenerator';
import { createDefaultNodeData } from '@/utils/nodeUtils';

interface FlowStore {
  // 状态
  nodes: FlowNode[];
  edges: FlowEdge[];
  globalVariables: GlobalVariable[];
  selectedNodeId: string | null;

  // ReactFlow 回调
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;

  // 节点操作
  addNode: (nodeType: NodeType, position: { x: number; y: number }) => void;
  removeNode: (nodeId: string) => void;
  updateNodeData: (nodeId: string, data: Partial<NodeData>) => void;
  setSelectedNode: (nodeId: string | null) => void;
  duplicateNodes: (nodeIds: string[]) => void;

  // 节点数据操作 - 输入变量
  addInputVar: (nodeId: string) => void;
  removeInputVar: (nodeId: string, varId: string) => void;
  updateInputVar: (nodeId: string, varId: string, updates: Partial<InputVariable>) => void;

  // 节点数据操作 - 输出变量
  addOutputVar: (nodeId: string) => void;
  removeOutputVar: (nodeId: string, varId: string) => void;
  updateOutputVar: (nodeId: string, varId: string, updates: Partial<OutputVariable>) => void;

  // 全局变量操作
  addGlobalVariable: () => void;
  removeGlobalVariable: (varId: string) => void;
  updateGlobalVariable: (varId: string, updates: Partial<GlobalVariable>) => void;

  // 执行状态
  setNodeExecutionStatus: (nodeId: string, status: NodeExecutionStatus) => void;
  resetAllExecutionStatus: () => void;

  // 画布操作
  getUpstreamNodes: (nodeId: string) => FlowNode[];
  findEventStartNode: () => FlowNode | undefined;

  // 序列化
  setFlow: (nodes: FlowNode[], edges: FlowEdge[], globalVariables?: GlobalVariable[]) => void;
}

export const useFlowStore = create<FlowStore>((set, get) => ({
  // 初始状态
  nodes: [],
  edges: [],
  globalVariables: [],
  selectedNodeId: null,

  // ReactFlow 回调
  onNodesChange: (changes) => {
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes) as FlowNode[],
    }));
  },

  onEdgesChange: (changes) => {
    set((state) => ({
      edges: applyEdgeChanges(changes, state.edges) as FlowEdge[],
    }));
  },

  onConnect: (connection) => {
    set((state) => ({
      edges: addEdge(
        { ...connection, id: generateEdgeId() },
        state.edges,
      ) as FlowEdge[],
    }));
  },

  // 节点操作
  addNode: (nodeType, position) => {
    const id = generateNodeId();
    const data = createDefaultNodeData(nodeType);
    const newNode: FlowNode = {
      id,
      type: 'custom',
      position,
      data,
    };
    set((state) => ({
      nodes: [...state.nodes, newNode],
    }));
  },

  removeNode: (nodeId) => {
    set((state) => ({
      nodes: state.nodes.filter((n) => n.id !== nodeId),
      edges: state.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId,
      ),
      selectedNodeId:
        state.selectedNodeId === nodeId ? null : state.selectedNodeId,
    }));
  },

  updateNodeData: (nodeId, data) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, ...data } }
          : node,
      ),
    }));
  },

  setSelectedNode: (nodeId) => {
    set({ selectedNodeId: nodeId });
  },

  duplicateNodes: (nodeIds) => {
    const { nodes, edges } = get();
    const nodesToDuplicate = nodes.filter((n) => nodeIds.includes(n.id));
    if (nodesToDuplicate.length === 0) return;

    const idMapping = new Map<string, string>();
    const newNodes: FlowNode[] = nodesToDuplicate.map((node) => {
      const newId = generateNodeId();
      idMapping.set(node.id, newId);
      return {
        ...node,
        id: newId,
        position: {
          x: node.position.x + 50,
          y: node.position.y + 50,
        },
        data: { ...node.data },
        selected: false,
      };
    });

    // 复制节点之间的内部连线
    const internalEdges = edges.filter(
      (e) => nodeIds.includes(e.source) && nodeIds.includes(e.target),
    );
    const newEdges: FlowEdge[] = internalEdges.map((edge) => ({
      ...edge,
      id: generateEdgeId(),
      source: idMapping.get(edge.source) ?? edge.source,
      target: idMapping.get(edge.target) ?? edge.target,
    }));

    set((state) => ({
      nodes: [...state.nodes, ...newNodes],
      edges: [...state.edges, ...newEdges],
    }));
  },

  // 输入变量操作
  addInputVar: (nodeId) => {
    const newVar: InputVariable = {
      id: generateVarId(),
      name: 'input',
      type: 'string',
      source: { type: 'manual', value: '' },
    };
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                inputVars: [...node.data.inputVars, newVar],
              },
            }
          : node,
      ),
    }));
  },

  removeInputVar: (nodeId, varId) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                inputVars: node.data.inputVars.filter((v) => v.id !== varId),
              },
            }
          : node,
      ),
    }));
  },

  updateInputVar: (nodeId, varId, updates) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                inputVars: node.data.inputVars.map((v) =>
                  v.id === varId ? { ...v, ...updates } : v,
                ),
              },
            }
          : node,
      ),
    }));
  },

  // 输出变量操作
  addOutputVar: (nodeId) => {
    const newVar: OutputVariable = {
      id: generateVarId(),
      name: 'output',
      type: 'string',
      description: '',
    };
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                outputVars: [...node.data.outputVars, newVar],
              },
            }
          : node,
      ),
    }));
  },

  removeOutputVar: (nodeId, varId) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                outputVars: node.data.outputVars.filter((v) => v.id !== varId),
              },
            }
          : node,
      ),
    }));
  },

  updateOutputVar: (nodeId, varId, updates) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                outputVars: node.data.outputVars.map((v) =>
                  v.id === varId ? { ...v, ...updates } : v,
                ),
              },
            }
          : node,
      ),
    }));
  },

  // 全局变量操作
  addGlobalVariable: () => {
    const newVar: GlobalVariable = {
      id: generateVarId(),
      name: 'globalVar',
      type: 'string',
      defaultValue: '""',
    };
    set((state) => ({
      globalVariables: [...state.globalVariables, newVar],
    }));
  },

  removeGlobalVariable: (varId) => {
    set((state) => ({
      globalVariables: state.globalVariables.filter((v) => v.id !== varId),
    }));
  },

  updateGlobalVariable: (varId, updates) => {
    set((state) => ({
      globalVariables: state.globalVariables.map((v) =>
        v.id === varId ? { ...v, ...updates } : v,
      ),
    }));
  },

  // 执行状态
  setNodeExecutionStatus: (nodeId, status) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, executionStatus: status } }
          : node,
      ),
    }));
  },

  resetAllExecutionStatus: () => {
    set((state) => ({
      nodes: state.nodes.map((node) => ({
        ...node,
        data: { ...node.data, executionStatus: 'idle' as const },
      })),
    }));
  },

  // 画布操作
  getUpstreamNodes: (nodeId) => {
    const { nodes, edges } = get();
    const upstreamEdges = edges.filter((e) => e.target === nodeId);
    const upstreamNodeIds = upstreamEdges.map((e) => e.source);
    return nodes.filter((n) => upstreamNodeIds.includes(n.id));
  },

  findEventStartNode: () => {
    const { nodes } = get();
    return nodes.find((n) => n.data.nodeType === 'event-start');
  },

  // 序列化
  setFlow: (nodes, edges, globalVariables = []) => {
    set({ nodes, edges, globalVariables, selectedNodeId: null });
  },
}));
