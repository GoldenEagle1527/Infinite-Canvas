/**
 * 主执行器 —— Electron IPC 调度器
 *
 * 负责协调整个流程的执行：
 * 1. 查找唯一的 event-start 节点
 * 2. 通过 Electron IPC 在主进程中创建 worker_threads
 * 3. 监听 IPC 消息并更新主线程状态（节点状态、日志、输出等）
 */

import type { GlobalVariable, WorkerOutMessage } from '@/types';
import type { FlowStoreApi } from '@/store/createFlowStore';
import type { ExecutionStoreApi } from '@/store/createExecutionStore';
import type { NodeExecutionStatus } from '@/types';
import { useProjectStore } from '@/store/useProjectStore';

/** 用于清理 IPC 监听器的函数 */
let cleanupIPCListener: (() => void) | null = null;

/** 用于等待执行完成的 Promise resolver */
let executionResolver: { resolve: () => void; reject: (error: Error) => void } | null = null;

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
 * 构建线程变量（从 event-start 节点的 threadVariables 解析为 Record<string, any>）
 */
function buildThreadVars(startNode: any): Record<string, any> {
  const threadVars: Record<string, any> = {};
  const variables = startNode.data.threadVariables || [];
  for (const tv of variables) {
    try {
      threadVars[tv.name] = JSON.parse(tv.defaultValue);
    } catch {
      threadVars[tv.name] = tv.defaultValue;
    }
  }
  return threadVars;
}

/**
 * 构建线程输出变量（从 event-start 节点的 threadOutVars 解析为 Record<string, any>）
 */
function buildThreadOutVars(startNode: any): Record<string, any> {
  const threadOutVars: Record<string, any> = {};
  const variables = startNode.data.threadOutVars || [];
  for (const tv of variables) {
    try {
      threadOutVars[tv.name] = JSON.parse(tv.defaultValue);
    } catch {
      threadOutVars[tv.name] = tv.defaultValue;
    }
  }
  return threadOutVars;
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
        msg.nodeId,
        msg.status as NodeExecutionStatus,
      );
      break;

    case 'log':
      executionStore.addLog({
        timestamp: Date.now(),
        nodeId: msg.nodeId || '',
        nodeName: msg.nodeName,
        level: msg.level as 'info' | 'warn' | 'error',
        message: msg.message,
        threadId: msg.threadId,
        startNodeName: msg.startNodeName,
        isSystem: msg.isSystem,
      });
      break;

    case 'node-output':
      executionStore.setNodeOutput(msg.nodeId, msg.output);
      // 同步输出变量到节点数据（即使为空也要同步，以清空之前的输出变量）
      const outputKeys = Object.keys(msg.output);
      flowStore.syncOutputVariablesWithResult(msg.nodeId, outputKeys);
      break;

    case 'completed': {
      if (executionResolver) {
        executionResolver.resolve();
        executionResolver = null;
      }
      break;
    }

    case 'error': {
      if (executionResolver) {
        executionResolver.reject(new Error(msg.message));
        executionResolver = null;
      }
      break;
    }

    case 'compile-error': {
      executionStore.setCompileError(msg.errors);
      if (executionResolver) {
        const errorSummary = msg.errors
          .map((e) => `[${e.nodeName}] ${e.message}`)
          .join('\n');
        executionResolver.reject(new Error(`编译失败:\n${errorSummary}`));
        executionResolver = null;
      }
      break;
    }

    default:
      break;
  }
}

/**
 * 执行整个流程（全局执行按钮调用）
 *
 * 查找唯一的 event-start 节点，通过 Electron IPC 创建 worker_threads 执行。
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
    // 查找唯一的 event-start 节点
    const startNode = flowStore.findEventStartNode();
    if (!startNode) {
      throw new Error('未找到"事件开始"节点');
    }

    // 构建环境变量和线程变量
    const envVars = buildEnvVars(flowStore.environmentVariables);
    const threadVars = buildThreadVars(startNode);
    const threadOutVars = buildThreadOutVars(startNode);
    const { nodes, edges } = flowStore;

    // 获取当前项目信息（用于保存编译产物）
    const currentProject = useProjectStore.getState().currentProject;
    const projectId = currentProject?.id;
    const projectPath = currentProject?.path;

    const threadId = `thread-${startNode.id}`;

    // 构建线程配置
    const threadConfig = {
      threadId,
      startNodeId: startNode.id,
      startNodeName: startNode.data.label,
      nodes: nodes.map(n => ({
        ...n,
        data: { ...n.data },
      })),
      edges: edges.map(e => ({
        ...e,
        data: e.data ? { ...e.data } : undefined,
      })),
      envVars,
      threadVars,
      threadOutVars,
    };

    // 添加项目信息到 payload
    const payload = {
      threads: [threadConfig],
      projectId,
      projectPath,
    };

    // 创建等待 Promise
    const executionPromise = new Promise<void>((resolve, reject) => {
      executionResolver = { resolve, reject };
    });

    // 注册 IPC 消息监听器
    cleanupIPCListener = window.electronAPI!.onExecutionMessage((msg: WorkerOutMessage) => {
      handleWorkerMessage(msg, flowStoreApi, executionStoreApi);
    });

    // 通过 IPC 编译并启动执行
    const result = await window.electronAPI!.compileAndRun(payload);
    
    if (!result.success) {
      throw new Error('编译或启动执行失败');
    }

    // 等待执行完成
    await executionPromise;

    // 清理 IPC 监听器
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }

    executionStoreApi.getState().setCompleted();
  } catch (error) {
    // 清理监听器和 resolver
    if (cleanupIPCListener) {
      cleanupIPCListener();
      cleanupIPCListener = null;
    }
    executionResolver = null;
    
    executionStoreApi.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 停止执行（通过 IPC 停止活跃的 worker_threads）
 *
 * @param executionStoreApi - 执行状态 store 实例
 */
export function stopFlow(executionStoreApi: ExecutionStoreApi): void {
  // 通过 IPC 停止所有活跃的 Worker
  window.electronAPI!.stopExecution();

  // 清理监听器和 resolver
  if (cleanupIPCListener) {
    cleanupIPCListener();
    cleanupIPCListener = null;
  }
  
  // Reject 待完成的 Promise
  if (executionResolver) {
    executionResolver.reject(new Error('用户停止执行'));
    executionResolver = null;
  }

  executionStoreApi.getState().stopExecution();
}
