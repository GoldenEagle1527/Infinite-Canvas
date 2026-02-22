/**
 * 主执行器 —— Electron IPC 调度器
 *
 * 负责协调整个流程的执行：
 * 1. 获取 JS 文件内容（从 flowStore.jsFileContent）
 * 2. 通过 Electron IPC 在主进程中创建 worker_threads
 * 3. 监听 IPC 消息并更新主线程状态（节点状态、日志、输出等）
 *
 * 新架构变化：
 * - 不再需要编译步骤（JS 文件即最终产物）
 * - 不再需要构建 envVars/threadVars/threadOutVars（运行时 API 内嵌在 JS 文件中）
 * - 只需获取 jsFileContent 并通过 IPC 发送给 worker
 */

import type { WorkerOutMessage } from '@/types';
import type { FlowStoreApi } from '@/store/createFlowStore';
import type { ExecutionStoreApi } from '@/store/createExecutionStore';
import type { NodeExecutionStatus } from '@/types';

/** 用于清理 IPC 监听器的函数 */
let cleanupIPCListener: (() => void) | null = null;

/** 用于等待执行完成的 Promise resolver */
let executionResolver: { resolve: () => void; reject: (error: Error) => void } | null = null;

/**
 * 处理 Worker 发回的消息，更新主线程 Store 状态
 */
function handleWorkerMessage(
  msg: WorkerOutMessage,
  flowStoreApi: FlowStoreApi,
  executionStoreApi: ExecutionStoreApi,
): void {
  switch (msg.type) {
    case 'node-status':
      flowStoreApi.getState().setNodeExecutionStatus(
        msg.nodeId,
        msg.status as NodeExecutionStatus,
      );
      break;

    case 'log':
      executionStoreApi.getState().addLog({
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
      executionStoreApi.getState().setNodeOutput(msg.nodeId, msg.output);
      // 新架构：不再需要同步输出变量（已移除 inputVars/outputVars）
      break;

    case 'stream-write':
      executionStoreApi.getState().appendStreamText(msg.nodeId, msg.nodeName, msg.text, msg.threadId);
      break;

    case 'stream-end':
      executionStoreApi.getState().endStream(msg.nodeId, msg.nodeName, msg.threadId);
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

    default:
      break;
  }
}

/**
 * 执行整个流程（全局执行按钮调用）
 *
 * 获取 JS 文件内容，通过 Electron IPC 创建 worker_threads 执行。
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
    // 查找唯一的 event-start 节点（用于生成 threadId）
    const startNode = flowStore.findEventStartNode();
    if (!startNode) {
      throw new Error('未找到"事件开始"节点');
    }

    // 获取 JS 文件内容
    const jsCode = flowStore.jsFileContent;
    if (!jsCode || jsCode.trim() === '') {
      throw new Error('JS 文件内容为空，请先保存项目');
    }

    // 构建输入参数对象（从 inputSchema 的默认值）
    const inputParams: Record<string, any> = {};
    const inputSchema = flowStore.inputSchema;
    for (const field of inputSchema) {
      if (field.defaultValue !== undefined && field.defaultValue !== '') {
        try {
          // 尝试解析 JSON 格式的默认值
          inputParams[field.name] = JSON.parse(field.defaultValue);
        } catch (e) {
          // 如果解析失败，使用字符串值
          inputParams[field.name] = field.defaultValue;
        }
      }
    }

    const threadId = `thread-${startNode.id}`;

    // 创建等待 Promise
    const executionPromise = new Promise<void>((resolve, reject) => {
      executionResolver = { resolve, reject };
    });

    // 注册 IPC 消息监听器
    cleanupIPCListener = window.electronAPI!.onExecutionMessage((msg: WorkerOutMessage) => {
      handleWorkerMessage(msg, flowStoreApi, executionStoreApi);
    });

    // 通过 IPC 启动执行
    const result = await window.electronAPI!.startExecution({
      jsCode,
      threadId,
      inputParams,
    });
    
    if (!result.success) {
      throw new Error(result.error || '启动执行失败');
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
    
    const errorMessage = error instanceof Error ? error.message : String(error);
    
    // 添加错误日志到终端输出
    executionStoreApi.getState().addLog({
      timestamp: Date.now(),
      nodeId: '',
      nodeName: 'System',
      level: 'error',
      message: `执行失败: ${errorMessage}`,
      threadId: '',
      startNodeName: 'Flow',
      isSystem: true,
    });
    
    // 如果是 Error 对象且有堆栈信息，也输出堆栈
    if (error instanceof Error && error.stack) {
      executionStoreApi.getState().addLog({
        timestamp: Date.now(),
        nodeId: '',
        nodeName: 'System',
        level: 'error',
        message: `堆栈追踪:\n${error.stack}`,
        threadId: '',
        startNodeName: 'Flow',
        isSystem: true,
      });
    }
    
    executionStoreApi.getState().setError(errorMessage);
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
