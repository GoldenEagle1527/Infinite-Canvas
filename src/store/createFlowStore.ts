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
      // 过滤掉对 event-start 节点的删除操作
      const filteredChanges = changes.filter((change) => {
        if (change.type === 'remove') {
          const node = get().nodes.find((n) => n.id === change.id);
          if (node?.data.nodeType === 'event-start') {
            console.warn('事件开始节点不可删除');
            return false;
          }
        }
        return true;
      });

      set((state) => ({
        nodes: applyNodeChanges(filteredChanges, state.nodes) as FlowNode[],
      }));
    },

    onEdgesChange: (changes) => {
      set((state) => ({
        edges: applyEdgeChanges(changes, state.edges) as FlowEdge[],
      }));
    },

    onConnect: (connection) => {
      set((state) => {
        const targetNodeId = connection.target;
        const sourceNodeId = connection.source;
        const sourceHandleId = connection.sourceHandle;
        const targetHandleId = connection.targetHandle;

        // 新端口模型验证规则：
        // 1. 不能自连接
        if (sourceNodeId === targetNodeId) {
          console.warn('不能连接到自身节点');
          return state;
        }

        // 2. 目标端口（input）最多接受 1 条入边
        const hasExistingInput = state.edges.some(
          (edge) =>
            edge.target === targetNodeId &&
            edge.targetHandle === targetHandleId &&
            !edge.data?.isFlashbackLink
        );
        if (hasExistingInput) {
          console.warn(`目标端口已经有连接，无法添加更多`);
          return state;
        }

        // 3. 源端口（default 或动态端口）最多发出 1 条出边
        const hasExistingOutput = state.edges.some(
          (edge) =>
            edge.source === sourceNodeId &&
            edge.sourceHandle === sourceHandleId &&
            !edge.data?.isFlashbackLink
        );
        if (hasExistingOutput) {
          console.warn(`源端口已经有连接，无法添加更多`);
          return state;
        }

        // 更新目标节点的输入变量配置：将所有 upstream 类型的 source.nodeId 更新为新的上游节点
        const updatedNodes = state.nodes.map((node) => {
          if (node.id === targetNodeId && node.data.inputVars.length > 0) {
            const updatedInputVars = node.data.inputVars.map((iv) => {
              if (iv.source.type === 'upstream' && sourceNodeId) {
                // 将 upstream 引用更新为新的上游节点ID
                return {
                  ...iv,
                  source: { ...iv.source, nodeId: sourceNodeId },
                };
              }
              return iv;
            });
            return {
              ...node,
              data: { ...node.data, inputVars: updatedInputVars },
            };
          }
          return node;
        });

        return {
          nodes: updatedNodes,
          edges: addEdge(
            { ...connection, id: generateEdgeId() },
            state.edges,
          ) as FlowEdge[],
        };
      });
    },

    // 节点操作
    addNode: (nodeType, position) => {
      // 如果是 event-start 类型，检查画布中是否已有
      if (nodeType === 'event-start') {
        const { nodes } = get();
        const hasEventStart = nodes.some((n) => n.data.nodeType === 'event-start');
        if (hasEventStart) {
          console.warn('画布中已存在事件开始节点，无法添加更多');
          return;
        }
      }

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
      // 禁止删除 event-start 节点
      const { nodes } = get();
      const node = nodes.find((n) => n.id === nodeId);
      if (node?.data.nodeType === 'event-start') {
        console.warn('事件开始节点不可删除');
        return;
      }
      
      set((state) => {
        // 清理所有引用该节点的输入变量配置
        const updatedNodes = state.nodes
          .filter((n) => n.id !== nodeId)
          .map((n) => {
            // 检查该节点的输入变量是否引用了被删除的节点
            if (n.data.inputVars.length > 0) {
              const hasReference = n.data.inputVars.some(
                (iv) => iv.source.type === 'upstream' && iv.source.nodeId === nodeId
              );
              
              if (hasReference) {
                // 将引用重置为 manual 类型
                const updatedInputVars = n.data.inputVars.map((iv) => {
                  if (iv.source.type === 'upstream' && iv.source.nodeId === nodeId) {
                    return {
                      ...iv,
                      source: { type: 'manual' as const, value: '' },
                    };
                  }
                  return iv;
                });
                
                return {
                  ...n,
                  data: { ...n.data, inputVars: updatedInputVars },
                };
              }
            }
            return n;
          });
        
        return {
          nodes: updatedNodes,
          edges: state.edges.filter(
            (e) => e.source !== nodeId && e.target !== nodeId,
          ),
          selectedNodeId:
            state.selectedNodeId === nodeId ? null : state.selectedNodeId,
        };
      });
      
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

        // 过滤掉 __port__ 和 __ports__ 字段（这些是端口路由元数据，不是输出变量）
        const filteredKeys = outputKeys.filter((key) => {
          const keyName = typeof key === 'string' ? key : key.name;
          return keyName !== '__port__' && keyName !== '__ports__';
        });

        const newOutputVars: OutputVariable[] = filteredKeys.map((key) => {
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

    // 序列化
    setFlow: (nodes, edges, environmentVariables = []) => {
      set({ nodes, edges, environmentVariables, selectedNodeId: null });

      // 确保存在一个 event-start 节点
      const hasEventStart = nodes.some((n) => n.data.nodeType === 'event-start');
      if (!hasEventStart) {
        const id = generateNodeId();
        const data = createDefaultNodeData('event-start');
        const newNode: FlowNode = {
          id,
          type: 'custom',
          position: { x: 250, y: 200 },
          data,
        };
        set((state) => ({
          nodes: [...state.nodes, newNode],
        }));
      }
    },
  }));
}
