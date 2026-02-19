/**
 * 新一代执行器 (Runner)
 *
 * 在 worker_threads 中运行，接收编译器产物（JS 代码），
 * 在共享 vm context 中执行。
 *
 * 核心变化：
 *   - 编译器产出单一的 jsCode（包含 __main__ 入口函数）
 *   - runner.ts 只需：注入运行时 API → 加载 jsCode → 调用 __main__()
 *   - 不再需要 FlowGraphJson 和递归 executeNode 逻辑
 *
 * 消息协议：
 *   - 接收: RunnerInMessage (start | stop)
 *   - 发送: RunnerOutMessage (与旧版兼容)
 *
 * 注意：此文件运行在 Node.js worker_threads 上下文中，不能使用 DOM API 或路径别名。
 */

import { parentPort } from 'worker_threads';
import * as vm from 'vm';

// ─── 类型定义 ────────────

interface RunnerStartMessage {
  type: 'start';
  jsCode: string;
  envVars: Record<string, any>;
  threadVars: Record<string, any>;
  threadOutVars: Record<string, any>;
  threadId: string;
  startNodeName: string;
}

interface RunnerStopMessage {
  type: 'stop';
}

type RunnerInMessage = RunnerStartMessage | RunnerStopMessage;

// 发送的消息类型（扁平格式，与 src/types/execution.ts 的 WorkerOutMessage 对齐）
type RunnerOutMessage =
  | {
      type: 'node-status';
      threadId: string;
      nodeId: string;
      status: string;
    }
  | {
      type: 'log';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
      level: string;
      message: string;
      startNodeName: string;
      isSystem?: boolean;
    }
  | {
      type: 'node-output';
      threadId: string;
      nodeId: string;
      output: Record<string, any>;
    }
  | {
      type: 'completed';
      threadId: string;
    }
  | {
      type: 'error';
      threadId: string;
      message: string;
      nodeId?: string;
    };

// ─── Port 枚举（与旧版相同） ────────────

const PORT_ENUM = {
  TOP_LEFT: 'top-left',
  TOP: 'top-center',
  TOP_CENTER: 'top-center',
  TOP_RIGHT: 'top-right',
  LEFT: 'middle-left',
  MIDDLE_LEFT: 'middle-left',
  RIGHT: 'middle-right',
  MIDDLE_RIGHT: 'middle-right',
  BOTTOM_LEFT: 'bottom-left',
  BOTTOM: 'bottom-center',
  BOTTOM_CENTER: 'bottom-center',
  BOTTOM_RIGHT: 'bottom-right',
} as const;

const VALID_HANDLE_IDS = new Set([
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
]);

/**
 * 标准化端口名
 */
function normalizeHandleId(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  if (VALID_HANDLE_IDS.has(normalized)) return normalized;
  const parts = normalized.split('-');
  if (parts.length === 2) {
    const swapped = `${parts[1]}-${parts[0]}`;
    if (VALID_HANDLE_IDS.has(swapped)) return swapped;
  }
  return null;
}

// ─── 全局状态 ────────────

let stopped = false;
let currentThreadId = '';
let currentStartNodeName = '';

// ─── StopSignal（用于停止执行） ────────────

class StopSignal extends Error {
  readonly isStopSignal = true;
  constructor() {
    super('Execution stopped by user');
    this.name = 'StopSignal';
  }
}

function isStopSignal(value: unknown): value is StopSignal {
  return (
    typeof value === 'object' &&
    value !== null &&
    ((value as any).isStopSignal === true ||
      (value as any).name === 'StopSignal')
  );
}

// ─── 通信函数 ────────────

function send(msg: RunnerOutMessage | Omit<RunnerOutMessage, 'threadId'>) {
  const fullMsg = 'threadId' in msg && msg.threadId
    ? msg
    : { ...msg, threadId: currentThreadId };
  parentPort?.postMessage(fullMsg);
  
  // 立即处理消息队列，确保消息及时发送
  // 这对于实时日志输出非常重要
  if (typeof setImmediate !== 'undefined') {
    setImmediate(() => {});
  }
}

function sendLog(
  nodeId: string | null,
  nodeName: string,
  level: string,
  message: string,
  isSystem: boolean = false,
) {
  send({
    type: 'log',
    nodeId,
    nodeName,
    level,
    message,
    threadId: currentThreadId,
    startNodeName: currentStartNodeName,
    isSystem,
  });
}

// ─── 创建共享 vm context ────────────

/**
 * 创建共享 vm context，注入运行时 API
 * 所有节点函数和 __main__ 都在这个共享 context 中执行
 */
function createSharedContext(
  envVars: Record<string, any>,
  threadVars: Record<string, any>,
  threadOutVars: Record<string, any>,
  threadId: string,
  _startNodeName: string,
): vm.Context {
  // sandboxConsole - 初始为全局日志（无节点上下文）
  let currentNodeId: string | null = null;
  let currentNodeName = '';

  const sandboxConsole = {
    log: (...args: any[]) =>
      sendLog(currentNodeId, currentNodeName, 'info', args.map((a) => String(a)).join(' ')),
    warn: (...args: any[]) =>
      sendLog(currentNodeId, currentNodeName, 'warn', args.map((a) => String(a)).join(' ')),
    error: (...args: any[]) =>
      sendLog(currentNodeId, currentNodeName, 'error', args.map((a) => String(a)).join(' ')),
    info: (...args: any[]) =>
      sendLog(currentNodeId, currentNodeName, 'info', args.map((a) => String(a)).join(' ')),
  };

  // ─── 运行时 API 函数（供编译后的 __main__ 调用） ────────────

  /**
   * 标记节点开始执行（发送 running 状态，无延迟）
   *
   * 注意：为了追求最大执行性能，移除了延迟。
   * 快速执行的节点可能在 UI 上看不到状态变化，但这是正常的。
   */
  const __nodeStart__ = async (nodeId: string, _label: string) => {
    send({ type: 'node-status', nodeId, status: 'running', threadId });
    // 无延迟，追求最大执行速度
  };

  /**
   * 标记节点执行完成
   */
  const __nodeComplete__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'completed', threadId });
  };

  /**
   * 标记节点执行出错
   */
  const __nodeError__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'error', threadId });
  };

  /**
   * 标记节点跳过
   */
  const __nodeSkip__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'skipped', threadId });
  };

  /**
   * 发送节点输出
   */
  const __nodeOutput__ = (nodeId: string, outputMap: Record<string, any>) => {
    send({ type: 'node-output', nodeId, output: { ...outputMap }, threadId });
  };

  /**
   * 发送日志
   */
  const __log__ = (nodeId: string | null, label: string, level: string, message: string, isSystem: boolean = false) => {
    sendLog(nodeId, label, level, message, isSystem);
  };

  /**
   * 检查是否已停止执行
   */
  const __checkStopped__ = () => {
    if (stopped) {
      throw new StopSignal();
    }
  };

  /**
   * 标准化端口名
   */
  const __normalizePort__ = (rawPort: string): string | null => {
    return normalizeHandleId(rawPort);
  };

  /**
   * 更新 console 的节点上下文
   */
  const __updateConsoleContext__ = (nodeId: string | null, nodeName: string) => {
    currentNodeId = nodeId;
    currentNodeName = nodeName;
  };

  // 创建只读代理对象
  const threadVarsProxy = new Proxy(threadVars, {
    set: () => {
      throw new Error('threadVars is read-only. Use setVar() to update.');
    },
  });

  const outVarsProxy = new Proxy(threadOutVars, {
    set: () => {
      throw new Error('outVars is read-only. Use setOutVar() to update.');
    },
  });

  // setVar / setOutVar 函数
  const setVar = (name: string, value: any) => {
    threadVars[name] = value;
  };

  const setOutVar = (name: string, value: any) => {
    threadOutVars[name] = value;
  };

  // 创建 context 对象
  const contextObj: any = {
    console: sandboxConsole,
    env: Object.freeze({ ...envVars }),
    threadVars: threadVarsProxy,
    outVars: outVarsProxy,
    setVar,
    setOutVar,
    Port: PORT_ENUM,

    // 运行时 API（供编译后的 __main__ 调用）
    __nodeStart__,
    __nodeComplete__,
    __nodeError__,
    __nodeSkip__,
    __nodeOutput__,
    __log__,
    __checkStopped__,
    __normalizePort__,
    __updateConsoleContext__,

    // Node.js 完整能力
    require: require,
    Buffer: Buffer,
    URL: URL,
    URLSearchParams: URLSearchParams,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    JSON: JSON,
    AbortController: AbortController,
    fetch: fetch,
    process: process,
    setTimeout: setTimeout,
    setInterval: setInterval,
    clearTimeout: clearTimeout,
    clearInterval: clearInterval,
    Promise: Promise,
    Error: Error,
    TypeError: TypeError,
    RangeError: RangeError,
    SyntaxError: SyntaxError,
    Math: Math,
    Date: Date,
    RegExp: RegExp,
    Array: Array,
    Object: Object,
    String: String,
    Number: Number,
    Boolean: Boolean,
    Set: Set,
    Map: Map,
    WeakSet: WeakSet,
    WeakMap: WeakMap,
    Symbol: Symbol,
  };

  return vm.createContext(contextObj);
}

// ─── 主执行流程 ────────────

async function runFlow(config: RunnerStartMessage) {
  const {
    jsCode,
    envVars,
    threadVars,
    threadOutVars,
    threadId,
    startNodeName,
  } = config;

  currentThreadId = threadId;
  currentStartNodeName = startNodeName;
  stopped = false;

  try {
    // 1. 创建共享 vm context，注入运行时 API
    const sharedContext = createSharedContext(
      envVars,
      threadVars || {},
      threadOutVars || {},
      threadId,
      startNodeName,
    );

    // 2. 加载编译后的 JS 代码到 context（包含所有节点函数和 __main__）
    const script = new vm.Script(jsCode, { filename: 'compiled-flow.js' });
    script.runInContext(sharedContext);

    // 3. 调用 __main__ 入口函数
    const mainScript = new vm.Script('__main__()', { filename: 'main-call.js' });
    await mainScript.runInContext(sharedContext, {
      breakOnSigint: true,
    });

    // 4. 发送完成消息
    send({ type: 'completed', threadId });
  } catch (error) {
    // 用户停止执行
    if (isStopSignal(error)) {
      send({
        type: 'error',
        threadId,
        message: '用户停止执行',
      });
      return;
    }

    // 其他错误 - 提供详细的错误信息和堆栈
    const errorMsg = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error && error.stack ? error.stack : '';
    
    // 发送错误消息
    send({
      type: 'error',
      threadId,
      message: errorMsg,
    });
    
    // 如果有堆栈信息，也发送日志
    if (errorStack) {
      sendLog(null, startNodeName, 'error', `执行失败: ${errorMsg}`, true);
      sendLog(null, startNodeName, 'error', `堆栈追踪:\n${errorStack}`, true);
    } else {
      sendLog(null, startNodeName, 'error', `执行失败: ${errorMsg}`, true);
    }
  }
}

// ─── Worker 入口 ────────────

if (parentPort) {
  parentPort.on('message', async (msg: RunnerInMessage) => {
    if (msg.type === 'stop') {
      stopped = true;
      return;
    }

    if (msg.type === 'start') {
      await runFlow(msg);
    }
  });
}
