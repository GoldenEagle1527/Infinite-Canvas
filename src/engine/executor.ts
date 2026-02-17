/**
 * 主执行器 —— Electron IPC 调度器
 *
 * 负责协调整个流程的执行：
 * 1. 查找所有 event-start 节点
 * 2. 通过 Electron IPC 在主进程中为每个 event-start 创建独立的 worker_threads
 * 3. 监听 IPC 消息并更新主线程状态（节点状态、日志、输出等）
 * 4. 支持全局执行（并行所有线程）和单线执行（指定 event-start）
 */

import type { FlowNode, FlowEdge, GlobalVariable, ThreadVariable, ThreadOutVariable, WorkerOutMessage } from '@/types';
import type { FlowStoreApi } from '@/store/createFlowStore';
import type { ExecutionStoreApi } from '@/store/createExecutionStore';
import type { NodeExecutionStatus } from '@/types';

/** 用于清理 IPC 监听器的函数 */
let cleanupIPCListener: (() => void) | null = null;

/** 用于等待线程完成的 Promise resolvers */
const threadResolvers = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();

/**
 * 构建环境变量（从 GlobalVariable[] 解析为 Record<string, any>）
 */
function buildEnvVars(environmentVariables: GlobalVariable[]): Record<string, any> {
  const envVars: Record<string, any> = {};
  for (const gv of environmentVariables) {
    try {
      envVars[gv.name] = JSON.parse(gv.defaultValue);
    } catch {
      envVars[gv.name] = gv.defaultValue;
    }
  }
  return envVars;
}

/**
 * 构建线程变量池初始值（从 ThreadVariable[] 解析为 Record<string, any>）
 */
function buildThreadVars(threadVariables: ThreadVariable[]): Record<string, any> {
  const vars: Record<string, any> = {};
  for (const tv of threadVariables) {
    try {
      vars[tv.name] = JSON.parse(tv.defaultValue);
    } catch {
      vars[tv.name] = tv.defaultValue;
    }
  }
  return vars;
}

/**
 * 构建线程输出变量池初始值（从 ThreadOutVariable[] 解析为 Record<string, any>）
 */
function buildThreadOutVars(threadOutVariables: ThreadOutVariable[]): Record<string, any> {
  const vars: Record<string, any> = {};
  for (const tv of threadOutVariables) {
    try {
      vars[tv.name] = JSON.parse(tv.defaultValue);
    } catch {
      vars[tv.name] = tv.defaultValue;
    }
  }
  return vars;
}

/**
 * 处理 Worker 发回的消息，更新主线程 Store 状态
 */
function handleWorkerMessage(
  msg: WorkerOutMessage,
  flowStoreApi: FlowStoreApi,
  executionStoreApi: ExecutionStoreApi,
): void {
  const flowStore = flowStoreApi.getState();
  const executionStore = executionStoreApi.getState();

  switch (msg.type) {
    case 'node-status':
      flowStore.setNodeExecutionStatus(
        msg.payload.nodeId,
        msg.payload.status as NodeExecutionStatus,
      );
      break;

    case 'log':
      executionStore.addLog(msg.payload);
      break;

    case 'node-output':
      executionStore.setNodeOutput(msg.payload.nodeId, msg.payload.outputs);
      // 同步输出变量到节点数据
      const outputKeys = Object.keys(msg.payload.outputs);
      if (outputKeys.length > 0) {
        flowStore.syncOutputVariablesWithResult(msg.payload.nodeId, outputKeys);
      }
      break;

    case 'var-update':
      executionStore.setThreadVar(msg.threadId, msg.payload.name, msg.payload.value);
      break;

    case 'outvar-update':
      executionStore.setThreadOutVar(msg.threadId, msg.payload.name, msg.payload.value);
      break;

    case 'completed': {
      // 线程完成
      const resolver = threadResolvers.get(msg.threadId);
      if (resolver) {
        executionStore.updateThread(msg.threadId, { status: 'completed' });
        executionStore.updateTerminalTab(msg.threadId, { status: 'completed' });
        resolver.resolve();
        threadResolvers.delete(msg.threadId);
      }
      break;
    }

    case 'error': {
      // 线程出错
      const resolver = threadResolvers.get(msg.threadId);
      if (resolver) {
        executionStore.updateThread(msg.threadId, {
          status: 'error',
          error: msg.payload.message,
        });
        executionStore.updateTerminalTab(msg.threadId, { status: 'error' });
        resolver.reject(new Error(msg.payload.message));
        threadResolvers.delete(msg.threadId);
      }
      break;
    }

    default:
      break;
  }
}

/**
 * 构建线程配置对象（不再创建 Worker，只构建配置）
 *
 * @param startNode - event-start 节点
 * @param nodes - 所有节点
 * @param edges - 所有边
 * @param envVars - 环境变量
 * @param executionStoreApi - 执行状态 store 实例
 * @returns 线程配置对象
 */
function buildThreadConfig(
  startNode: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  envVars: Record<string, any>,
  executionStoreApi: ExecutionStoreApi,
): any {
  const threadId = `thread-${startNode.id}`;

  // 构建线程变量池初始值
  const threadVars = buildThreadVars(startNode.data.threadVariables ?? []);

  // 构建线程输出变量池初始值
  const threadOutVars = buildThreadOutVars(startNode.data.threadOutVars ?? []);

  // 初始化线程变量和输出变量到 store
  const executionStore = executionStoreApi.getState();
  executionStore.initThreadVars(threadId, threadVars);
  executionStore.initThreadOutVars(threadId, threadOutVars);

  // 注册线程
  executionStore.addThread({
    threadId,
    startNodeId: startNode.id,
    startNodeName: startNode.data.label,
    status: 'running',
  });

  // 创建终端 Tab
  executionStore.addTerminalTab({
    threadId,
    label: startNode.data.label,
    status: 'running',
  });

  // 序列化节点和边数据（移除不可序列化的属性）
  const serializedNodes = nodes.map(n => ({
    ...n,
    // 确保只传递可序列化数据
    data: { ...n.data },
  }));
  const serializedEdges = edges.map(e => ({
    ...e,
    data: e.data ? { ...e.data } : undefined,
  }));

  return {
    threadId,
    startNodeId: startNode.id,
    startNodeName: startNode.data.label,
    nodes: serializedNodes,
    edges: serializedEdges,
    envVars,
    threadVars,
    threadOutVars,
  };
}

/**
 * 创建线程执行的 Promise（用于等待线程完成）
 */
function createThreadPromise(threadId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    threadResolvers.set(threadId, { resolve, reject });
  });
}

/**
 * 执行整个流程（全局执行按钮调用）
 *
 * 查找所有 event-start 节点，通过 Electron IPC 为每个创建独立的 worker_threads 并行执行。
 * 单个 event-start 时也通过 worker_threads 执行（行为一致）。
 *
 * @param flowStoreApi - 流程 store 实例
 * @param executionStoreApi - 执行状态 store 实例
 */
export async function executeFlow(
  flowStoreApi: FlowStoreApi,
  executionStoreApi: ExecutionStoreApi,
): Promise<void> {
  const flowStore = flowStoreApi.getState();
  const executionStore = executionStoreApi.getState();

  // 重置状态
  executionStore.resetExecution();
  flowStore.resetAllExecutionStatus();
  executionStore.startExecution();

  try {
    // 查找所有 event-start 节点
    const startNodes = flowStore.findAllEventStartNodes();
    if (startNodes.length === 0) {
      throw new Error('未找到"事件开始"节点，请添加一个事件开始节点');
    }

    // 构建环境变量
    const envVars = buildEnvVars(flowStore.environmentVariables);
    const { nodes, edges } = flowStore;

    // 为每个 event-start 构建线程配置
    const threadConfigs = startNodes.map((startNode) =>
      buildThreadConfig(startNode, nodes, edges, envVars, executionStoreApi),
    );

    // 为每个线程创建等待 Promise
    const threadPromises = threadConfigs.map((config) =>
      createThreadPromise(config.threadId),
    );

    // 注册 IPC 消息监听器
    cleanupIPCListener = window.electronAPI!.onExecutionMessage((msg: WorkerOutMessage) => {
      handleWorkerMessage(msg, flowStoreApi, executionStoreApi);
    });

    // 通过 IPC 启动执行
    const result = await window.electronAPI!.startExecution({ threads: threadConfigs });
    
    if (!result.success) {
      throw new Error('启动执行失败');
    }

    // 等待所有线程完成（使用 allSettled 确保所有线程都有结果）
    const results = await Promise.allSettled(threadPromises);

    // 清理 IPC 监听器
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }

    // 清理未完成的 resolvers
    threadResolvers.clear();

    // 检查是否有线程出错
    const errors = results
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => r.reason?.message || String(r.reason));

    if (errors.length > 0) {
      // 部分或全部线程出错
      const currentExecutionStore = executionStoreApi.getState();
      const threads = currentExecutionStore.threads;
      const errorDetails = threads
        .filter((t) => t.status === 'error')
        .map((t) => `[${t.startNodeName}] ${t.error}`)
        .join('\n');
      currentExecutionStore.setError(
        errors.length === startNodes.length
          ? `所有线程执行出错:\n${errorDetails}`
          : `部分线程执行出错:\n${errorDetails}`,
      );
    } else {
      executionStoreApi.getState().setCompleted();
    }
  } catch (error) {
    // 清理监听器和 resolvers
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }
    threadResolvers.clear();
    
    executionStoreApi.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 从指定 event-start 节点执行（单线执行按钮调用）
 *
 * @param startNodeId - 要执行的 event-start 节点 ID
 * @param flowStoreApi - 流程 store 实例
 * @param executionStoreApi - 执行状态 store 实例
 */
export async function executeFlowFromNode(
  startNodeId: string,
  flowStoreApi: FlowStoreApi,
  executionStoreApi: ExecutionStoreApi,
): Promise<void> {
  const flowStore = flowStoreApi.getState();
  const executionStore = executionStoreApi.getState();

  // 重置状态
  executionStore.resetExecution();
  flowStore.resetAllExecutionStatus();
  executionStore.startExecution();

  try {
    const startNode = flowStore.nodes.find((n) => n.id === startNodeId);
    if (!startNode || startNode.data.nodeType !== 'event-start') {
      throw new Error('指定的节点不是事件开始节点');
    }

    // 构建环境变量
    const envVars = buildEnvVars(flowStore.environmentVariables);
    const { nodes, edges } = flowStore;

    // 构建线程配置
    const threadConfig = buildThreadConfig(startNode, nodes, edges, envVars, executionStoreApi);

    // 创建等待 Promise
    const threadPromise = createThreadPromise(threadConfig.threadId);

    // 注册 IPC 消息监听器
    cleanupIPCListener = window.electronAPI!.onExecutionMessage((msg: WorkerOutMessage) => {
      handleWorkerMessage(msg, flowStoreApi, executionStoreApi);
    });

    // 通过 IPC 启动执行
    const result = await window.electronAPI!.startExecution({ threads: [threadConfig] });
    
    if (!result.success) {
      throw new Error('启动执行失败');
    }

    // 等待线程完成
    await threadPromise;

    // 清理 IPC 监听器
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }

    // 清理 resolvers
    threadResolvers.clear();

    executionStoreApi.getState().setCompleted();
  } catch (error) {
    // 清理监听器和 resolvers
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }
    threadResolvers.clear();
    
    executionStoreApi.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 停止执行（通过 IPC 停止所有活跃的 worker_threads）
 *
 * @param executionStoreApi - 执行状态 store 实例
 */
export function stopFlow(executionStoreApi: ExecutionStoreApi): void {
  // 通过 IPC 停止所有活跃的 Worker
  window.electronAPI!.stopExecution();

  // 更新所有线程状态为停止
  const executionStore = executionStoreApi.getState();
  for (const thread of executionStore.threads) {
    executionStore.updateThread(thread.threadId, {
      status: 'error',
      error: '用户停止执行',
    });
    executionStore.updateTerminalTab(thread.threadId, { status: 'error' });
  }

  // 清理监听器和 resolvers
  if (cleanupIPCListener) {
    cleanupIPCListener();
    cleanupIPCListener = null;
  }
  
  // Reject 所有待完成的线程 Promise
  for (const [_threadId, resolver] of threadResolvers.entries()) {
    resolver.reject(new Error('用户停止执行'));
  }
  threadResolvers.clear();

  executionStore.stopExecution();
}
