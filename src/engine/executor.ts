/**
 * 主执行器 —— Web Worker 调度器
 *
 * 负责协调整个流程的执行：
 * 1. 查找所有 event-start 节点
 * 2. 为每个 event-start 创建独立的 Web Worker 线程
 * 3. 监听 Worker 消息并更新主线程状态（节点状态、日志、输出等）
 * 4. 支持全局执行（并行所有线程）和单线执行（指定 event-start）
 */

import type { FlowNode, FlowEdge, GlobalVariable, ThreadVariable, WorkerOutMessage } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { useExecutionStore } from '@/store/useExecutionStore';
import type { NodeExecutionStatus } from '@/types';

/** 保存活跃的 Worker 引用 */
const activeWorkers = new Map<string, Worker>();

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
 * 处理 Worker 发回的消息，更新主线程 Store 状态
 */
function handleWorkerMessage(msg: WorkerOutMessage): void {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();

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

    default:
      // completed 和 error 在 Promise 回调中处理
      break;
  }
}

/**
 * 创建并运行一个 Worker 线程
 *
 * @param startNode - event-start 节点
 * @param nodes - 所有节点
 * @param edges - 所有边
 * @param envVars - 环境变量
 * @returns Promise，在 Worker 完成或出错时 resolve/reject
 */
function spawnWorkerThread(
  startNode: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  envVars: Record<string, any>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const threadId = `thread-${startNode.id}`;

    // 创建 Worker（Vite 支持的 Worker 导入方式）
    const worker = new Worker(
      new URL('./worker/executionWorker.ts', import.meta.url),
      { type: 'module' },
    );

    activeWorkers.set(threadId, worker);

    // 构建线程变量池初始值
    const threadVars = buildThreadVars(startNode.data.threadVariables ?? []);

    // 初始化线程变量到 store
    useExecutionStore.getState().initThreadVars(threadId, threadVars);

    // 注册线程
    useExecutionStore.getState().addThread({
      threadId,
      startNodeId: startNode.id,
      startNodeName: startNode.data.label,
      status: 'running',
    });

    // 创建终端 Tab
    useExecutionStore.getState().addTerminalTab({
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

    // 监听 Worker 消息
    worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      handleWorkerMessage(msg);

      if (msg.type === 'completed') {
        useExecutionStore.getState().updateThread(threadId, { status: 'completed' });
        useExecutionStore.getState().updateTerminalTab(threadId, { status: 'completed' });
        cleanup();
        resolve();
      } else if (msg.type === 'error') {
        useExecutionStore.getState().updateThread(threadId, {
          status: 'error',
          error: msg.payload.message,
        });
        useExecutionStore.getState().updateTerminalTab(threadId, { status: 'error' });
        cleanup();
        reject(new Error(msg.payload.message));
      }
    };

    worker.onerror = (error) => {
      useExecutionStore.getState().updateThread(threadId, {
        status: 'error',
        error: error.message || 'Worker 执行出错',
      });
      useExecutionStore.getState().updateTerminalTab(threadId, { status: 'error' });
      cleanup();
      reject(new Error(error.message || 'Worker 执行出错'));
    };

    function cleanup() {
      worker.terminate();
      activeWorkers.delete(threadId);
    }

    // 发送启动消息
    worker.postMessage({
      type: 'start',
      payload: {
        threadId,
        startNodeId: startNode.id,
        startNodeName: startNode.data.label,
        nodes: serializedNodes,
        edges: serializedEdges,
        envVars,
        threadVars,
      },
    });
  });
}

/**
 * 执行整个流程（全局执行按钮调用）
 *
 * 查找所有 event-start 节点，为每个创建独立的 Web Worker 并行执行。
 * 单个 event-start 时也通过 Worker 执行（行为一致）。
 */
export async function executeFlow(): Promise<void> {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();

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

    // 为每个 event-start 创建 Worker 并行执行
    const promises = startNodes.map((startNode) =>
      spawnWorkerThread(startNode, nodes, edges, envVars),
    );

    // 等待所有 Worker 完成（使用 allSettled 确保所有线程都有结果）
    const results = await Promise.allSettled(promises);

    // 检查是否有线程出错
    const errors = results
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => r.reason?.message || String(r.reason));

    if (errors.length > 0) {
      // 部分或全部线程出错
      const threads = useExecutionStore.getState().threads;
      const errorDetails = threads
        .filter((t) => t.status === 'error')
        .map((t) => `[${t.startNodeName}] ${t.error}`)
        .join('\n');
      useExecutionStore.getState().setError(
        errors.length === startNodes.length
          ? `所有线程执行出错:\n${errorDetails}`
          : `部分线程执行出错:\n${errorDetails}`,
      );
    } else {
      useExecutionStore.getState().setCompleted();
    }
  } catch (error) {
    useExecutionStore.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 从指定 event-start 节点执行（单线执行按钮调用）
 *
 * @param startNodeId - 要执行的 event-start 节点 ID
 */
export async function executeFlowFromNode(startNodeId: string): Promise<void> {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();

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

    // 创建单个 Worker 执行
    await spawnWorkerThread(startNode, nodes, edges, envVars);

    useExecutionStore.getState().setCompleted();
  } catch (error) {
    useExecutionStore.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 停止执行（停止所有活跃的 Worker 线程）
 */
export function stopFlow(): void {
  // 向所有活跃 Worker 发送停止信号并终止
  for (const [threadId, worker] of activeWorkers) {
    try {
      worker.postMessage({ type: 'stop' });
      worker.terminate();
    } catch {
      // Worker 可能已终止
    }
    // 更新线程状态
    useExecutionStore.getState().updateThread(threadId, {
      status: 'error',
      error: '用户停止执行',
    });
    useExecutionStore.getState().updateTerminalTab(threadId, { status: 'error' });
  }
  activeWorkers.clear();
  useExecutionStore.getState().stopExecution();
}
