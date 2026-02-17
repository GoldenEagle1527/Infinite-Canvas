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
  InputVariable,
  OutputVariable,
  GlobalVariable,
} from '@/types';
import { generateNodeId, generateEdgeId, generateVarId } from '@/utils/idGenerator';
import { createDefaultNodeData } from '@/utils/nodeUtils';
import type { ParameterInfo } from '@/utils/functionParser';
import type { ParamsCacheStoreApi } from './createParamsCacheStore';

export interface FlowStore {
  // 状态
  nodes: FlowNode[];
  edges: FlowEdge[];
  environmentVariables: GlobalVariable[];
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

  // 闪回连线管理
  setFlashbackLink: (flashbackNodeId: string, targetNodeId: string | null) => void;

  // 节点数据操作 - 输入变量
  addInputVar: (nodeId: string) => void;
  removeInputVar: (nodeId: string, varId: string) => void;
  updateInputVar: (nodeId: string, varId: string, updates: Partial<InputVariable>) => void;

  // 节点数据操作 - 输出变量
  addOutputVar: (nodeId: string) => void;
  removeOutputVar: (nodeId: string, varId: string) => void;
  updateOutputVar: (nodeId: string, varId: string, updates: Partial<OutputVariable>) => void;

  // 变量同步方法
  syncInputVariablesWithSignature: (nodeId: string, params: ParameterInfo[]) => void;
  syncOutputVariablesWithResult: (nodeId: string, outputKeys: Array<string | { name: string; type: import('@/types').VariableType }>) => void;

  // 环境变量操作
  addEnvironmentVariable: () => void;
  removeEnvironmentVariable: (varId: string) => void;
  updateEnvironmentVariable: (varId: string, updates: Partial<GlobalVariable>) => void;

  // 线程变量池操作（event-start 节点）
  addThreadVariable: (nodeId: string) => void;
  removeThreadVariable: (nodeId: string, varId: string) => void;
  updateThreadVariable: (nodeId: string, varId: string, updates: Partial<import('@/types').ThreadVariable>) => void;

  // 线程输出变量池操作（event-start 节点）
  addThreadOutVar: (nodeId: string) => void;
  removeThreadOutVar: (nodeId: string, varId: string) => void;
  updateThreadOutVar: (nodeId: string, varId: string, updates: Partial<import('@/types').ThreadOutVariable>) => void;

  // 执行状态
  setNodeExecutionStatus: (nodeId: string, status: NodeExecutionStatus) => void;
  resetAllExecutionStatus: () => void;

  // 画布操作
  getUpstreamNodes: (nodeId: string) => FlowNode[];
  findEventStartNode: () => FlowNode | undefined;
  findAllEventStartNodes: () => FlowNode[];
  findOwnerEventStart: (nodeId: string) => FlowNode | undefined;
  getReachableNodesFromEventStart: (nodeId: string) => Set<string>;

  // 序列化
  setFlow: (nodes: FlowNode[], edges: FlowEdge[], environmentVariables?: GlobalVariable[]) => void;
}

export type FlowStoreApi = StoreApi<FlowStore>;

export function createFlowStore(paramsCacheStore: ParamsCacheStoreApi) {
  return createStore<FlowStore>((set, get) => ({
    // 初始状态
    nodes: [],
    edges: [],
    environmentVariables: [],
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
      set((state) => {
        // 检查目标节点是否已经有输入连接（闪回装饰连线不计入）
        const targetNodeId = connection.target;
        const hasExistingInput = state.edges.some(
          (edge) => edge.target === targetNodeId && !edge.data?.isFlashbackLink
        );

        // 如果目标节点已经有输入连接，则不允许新建连接
        if (hasExistingInput) {
          console.warn(`节点 ${targetNodeId} 已经有一个输入连接，无法添加更多输入`);
          return state;
        }

        return {
          edges: addEdge(
            { ...connection, id: generateEdgeId() },
            state.edges,
          ) as FlowEdge[],
        };
      });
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
      // 同时清理参数缓存
      paramsCacheStore.getState().removeNodeCache(nodeId);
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
          selected: true,
        };
      });

      // 修复闪回节点的目标引用：如果目标节点也在复制范围内，则映射到新ID
      for (const newNode of newNodes) {
        if (newNode.data.nodeType === 'flashback' && newNode.data.flashbackConfig) {
          const config = newNode.data.flashbackConfig;
          if (config.targetSource.type === 'static' && config.targetSource.targetNodeId) {
            const newTargetId = idMapping.get(config.targetSource.targetNodeId);
            if (newTargetId) {
              // 目标节点也被复制了，更新引用到新的ID
              newNode.data = {
                ...newNode.data,
                flashbackConfig: {
                  ...config,
                  targetSource: { type: 'static', targetNodeId: newTargetId },
                },
              };
            }
            // 如果目标不在复制范围内，保持原ID（用户需要手动重新绑定）
          }
          // dynamic 类型的 targetSource 中如果引用了被复制的节点ID，也需要映射
          if (config.targetSource.type === 'dynamic' && config.targetSource.nodeId) {
            const newNodeId = idMapping.get(config.targetSource.nodeId);
            if (newNodeId) {
              newNode.data = {
                ...newNode.data,
                flashbackConfig: {
                  ...config,
                  targetSource: {
                    type: 'dynamic',
                    nodeId: newNodeId,
                    variableName: config.targetSource.variableName
                  },
                },
              };
            }
          }
        }
        
        // 同时修复输入变量中的 upstream 引用
        if (newNode.data.inputVars.length > 0) {
          const updatedInputVars = newNode.data.inputVars.map((iv) => {
            if (iv.source.type === 'upstream' && iv.source.nodeId) {
              const newSourceId = idMapping.get(iv.source.nodeId);
              if (newSourceId) {
                return { ...iv, source: { ...iv.source, nodeId: newSourceId } };
              }
            }
            return iv;
          });
          newNode.data = { ...newNode.data, inputVars: updatedInputVars };
        }
      }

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
        // 取消原有节点的选中状态，添加新节点并选中
        nodes: [
          ...state.nodes.map((node) =>
            nodeIds.includes(node.id) ? { ...node, selected: false } : node
          ),
          ...newNodes
        ],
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

    // 变量同步方法
    syncInputVariablesWithSignature: (nodeId, params) => {
      set((state) => {
        const node = state.nodes.find((n) => n.id === nodeId);
        if (!node) return state;

        const existingVars = node.data.inputVars;
        const existingMap = new Map<string, InputVariable>();
        existingVars.forEach((v) => existingMap.set(v.name, v));

        const newInputVars: InputVariable[] = params.map((param) => {
          const existing = existingMap.get(param.name);
          if (existing) {
            // 保留原有的绑定配置(source)和 required 状态,但更新类型
            return {
              ...existing,
              type: param.type,
            };
          } else {
            // 创建新的输入变量，根据是否有默认值设置 required
            return {
              id: generateVarId(),
              name: param.name,
              type: param.type,
              source: {
                type: 'manual',
                value: param.hasDefault ? (param.defaultValue || '') : '',
              },
              required: !param.hasDefault, // 没有默认值的参数默认为必填
            };
          }
        });

        return {
          ...state,
          nodes: state.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    inputVars: newInputVars,
                  },
                }
              : n,
          ),
        };
      });
    },

    syncOutputVariablesWithResult: (nodeId, outputKeys) => {
      set((state) => {
        const node = state.nodes.find((n) => n.id === nodeId);
        if (!node) return state;

        const existingVars = node.data.outputVars;
        const existingMap = new Map<string, OutputVariable>();
        existingVars.forEach((v) => existingMap.set(v.name, v));

        const newOutputVars: OutputVariable[] = outputKeys.map((key) => {
          const keyName = typeof key === 'string' ? key : key.name;
          const inferredType = typeof key === 'string' ? undefined : key.type;
          const existing = existingMap.get(keyName);
          if (existing) {
            // 保留原有的描述，但如果有推断类型且原类型为默认的 string，则更新类型
            if (inferredType && existing.type === 'string' && inferredType !== 'string') {
              return { ...existing, type: inferredType };
            }
            return existing;
          } else {
            // 创建新的输出变量，使用推断类型或默认 string
            return {
              id: generateVarId(),
              name: keyName,
              type: inferredType ?? 'string',
              description: '',
            };
          }
        });

        return {
          ...state,
          nodes: state.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    outputVars: newOutputVars,
                  },
                }
              : n,
          ),
        };
      });
    },

    // 环境变量操作
    addEnvironmentVariable: () => {
      const newVar: GlobalVariable = {
        id: generateVarId(),
        name: 'globalVar',
        type: 'string',
        defaultValue: '""',
      };
      set((state) => ({
        environmentVariables: [...state.environmentVariables, newVar],
      }));
    },

    removeEnvironmentVariable: (varId) => {
      set((state) => ({
        environmentVariables: state.environmentVariables.filter((v) => v.id !== varId),
      }));
    },

    updateEnvironmentVariable: (varId, updates) => {
      set((state) => ({
        environmentVariables: state.environmentVariables.map((v) =>
          v.id === varId ? { ...v, ...updates } : v,
        ),
      }));
    },

    // 线程变量池操作
    addThreadVariable: (nodeId) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadVariables: [
                    ...(n.data.threadVariables ?? []),
                    {
                      id: generateVarId(),
                      name: '',
                      type: 'string' as const,
                      defaultValue: '',
                    },
                  ],
                },
              }
            : n,
        ),
      }));
    },

    removeThreadVariable: (nodeId, varId) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadVariables: (n.data.threadVariables ?? []).filter(
                    (v) => v.id !== varId,
                  ),
                },
              }
            : n,
        ),
      }));
    },

    updateThreadVariable: (nodeId, varId, updates) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadVariables: (n.data.threadVariables ?? []).map((v) =>
                    v.id === varId ? { ...v, ...updates } : v,
                  ),
                },
              }
            : n,
        ),
      }));
    },

    // 线程输出变量池操作
    addThreadOutVar: (nodeId) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadOutVars: [
                    ...(n.data.threadOutVars ?? []),
                    {
                      id: generateVarId(),
                      name: '',
                      type: 'string' as const,
                      defaultValue: '',
                    },
                  ],
                },
              }
            : n,
        ),
      }));
    },

    removeThreadOutVar: (nodeId, varId) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadOutVars: (n.data.threadOutVars ?? []).filter(
                    (v) => v.id !== varId,
                  ),
                },
              }
            : n,
        ),
      }));
    },

    updateThreadOutVar: (nodeId, varId, updates) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  threadOutVars: (n.data.threadOutVars ?? []).map((v) =>
                    v.id === varId ? { ...v, ...updates } : v,
                  ),
                },
              }
            : n,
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

    // 闪回连线管理
    setFlashbackLink: (flashbackNodeId, targetNodeId) => {
      set((state) => {
        // 先移除该闪回节点已有的闪回连线
        const filteredEdges = state.edges.filter(
          (e) => !(e.source === flashbackNodeId && e.data?.isFlashbackLink)
        );

        // 如果有新的目标节点，验证后创建新的闪回连线
        if (targetNodeId) {
          // 验证目标节点存在且类型正确（必须是普通节点）
          const targetNode = state.nodes.find((n) => n.id === targetNodeId);
          if (!targetNode || targetNode.data.nodeType !== 'normal') {
            console.warn(`setFlashbackLink: 目标节点 ${targetNodeId} 不是有效的普通节点`);
            return { edges: filteredEdges };
          }
          const newEdge: FlowEdge = {
            id: generateEdgeId(),
            source: flashbackNodeId,
            target: targetNodeId,
            type: 'smoothstep',
            animated: false,
            data: { isFlashbackLink: true },
            style: { stroke: 'var(--node-flashback)', strokeDasharray: '6 4', opacity: 0.7 },
          };
          return { edges: [...filteredEdges, newEdge] };
        }

        return { edges: filteredEdges };
      });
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

    findAllEventStartNodes: () => {
      const { nodes } = get();
      return nodes.filter((n) => n.data.nodeType === 'event-start');
    },

    findOwnerEventStart: (nodeId) => {
      const { nodes, edges } = get();
      const visited = new Set<string>();
      const queue = [nodeId];

      while (queue.length > 0) {
        const currentId = queue.shift()!;
        if (visited.has(currentId)) continue;
        visited.add(currentId);

        const currentNode = nodes.find((n) => n.id === currentId);
        if (currentNode?.data.nodeType === 'event-start') {
          return currentNode;
        }

        // 查找所有上游节点（不跟随闪回连线）
        const upstreamEdges = edges.filter((e) => e.target === currentId && !e.data?.isFlashbackLink);
        for (const edge of upstreamEdges) {
          if (!visited.has(edge.source)) {
            queue.push(edge.source);
          }
        }
      }

      return undefined;
    },

    getReachableNodesFromEventStart: (nodeId) => {
      const { nodes, edges } = get();
      
      // 找到该节点所属的 event-start（向上回溯）
      const visited = new Set<string>();
      const queue = [nodeId];
      let eventStartId: string | null = null;
      
      // 向上查找 event-start
      while (queue.length > 0) {
        const currentId = queue.shift()!;
        if (visited.has(currentId)) continue;
        visited.add(currentId);
        
        const currentNode = nodes.find((n) => n.id === currentId);
        if (currentNode?.data.nodeType === 'event-start') {
          eventStartId = currentId;
          break;
        }
        
        // 查找所有上游节点（不跟随闪回连线）
        const upstreamEdges = edges.filter((e) => e.target === currentId && !e.data?.isFlashbackLink);
        for (const edge of upstreamEdges) {
          if (!visited.has(edge.source)) {
            queue.push(edge.source);
          }
        }
      }
      
      // 如果没找到 event-start，返回空集合
      if (!eventStartId) {
        return new Set<string>();
      }
      
      // 从 event-start 向下计算所有可达节点（不跟随闪回连线）
      const reachable = new Set<string>();
      const downQueue = [eventStartId];
      
      while (downQueue.length > 0) {
        const currentId = downQueue.shift()!;
        if (reachable.has(currentId)) continue;
        reachable.add(currentId);
        
        // 获取所有非闪回连线的下游节点
        const downstreamEdges = edges.filter((e) => e.source === currentId && !e.data?.isFlashbackLink);
        for (const edge of downstreamEdges) {
          if (!reachable.has(edge.target)) {
            downQueue.push(edge.target);
          }
        }
      }
      
      return reachable;
    },

    // 序列化
    setFlow: (nodes, edges, environmentVariables = []) => {
      set({ nodes, edges, environmentVariables, selectedNodeId: null });
    },
  }));
}
