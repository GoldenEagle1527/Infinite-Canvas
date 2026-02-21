/**
 * 新一代执行器 (Runner)
 *
 * 在 worker_threads 中运行，直接执行 JS 文件内容（无编译步骤）。
 * JS 文件包含完整的运行时 API 和 __main__ 函数。
 *
 * 核心职责：
 *   - 创建 vm.Context 沙箱环境
 *   - 注入 hook 函数（__onNodeStart__ 等）
 *   - 执行 JS 代码
 *   - 转发执行状态和日志消息
 *
 * 消息协议：
 *   - 接收: RunnerStartMessage (start | stop)
 *   - 发送: RunnerOutMessage (node-status | log | completed | error)
 *
 * 注意：此文件运行在 Node.js worker_threads 上下文中，不能使用 DOM API 或路径别名。
 */

import { parentPort } from 'worker_threads';
import * as vm from 'vm';

// ─── 类型定义 ────────────

interface RunnerStartMessage {
  type: 'start';
  jsCode: string;
  threadId: string;
}

interface RunnerStopMessage {
  type: 'stop';
}

type RunnerInMessage = RunnerStartMessage | RunnerStopMessage;

// 发送的消息类型（与 src/types/execution.ts 的 WorkerOutMessage 对齐）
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
 * 创建共享 vm context，注入 hook 函数
 * 所有节点函数和 __main__ 都在这个共享 context 中执行
 */
function createSharedContext(
  threadId: string,
): vm.Context {
  // ─── 节点上下文追踪（用于 console 代理） ────────────
  let sandboxCurrentNodeId: string | null = null;
  let sandboxCurrentNodeName = '';

  // ─── Hook 函数（由 runner 注入，供 JS 文件中的运行时 API 调用） ────────────

  /**
   * 节点开始执行 hook
   * JS 文件中的 __nodeStart__ 会检查并调用此函数
   */
  const __onNodeStart__ = async (nodeId: string, label: string) => {
    // 同步 runner 端的节点上下文（用于 console 代理追踪日志来源）
    sandboxCurrentNodeId = nodeId;
    sandboxCurrentNodeName = label || '';
    send({ type: 'node-status', nodeId, status: 'running', threadId });
  };

  /**
   * 节点执行完成 hook
   */
  const __onNodeComplete__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'completed', threadId });
  };

  /**
   * 节点执行出错 hook
   */
  const __onNodeError__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'error', threadId });
  };

  /**
   * 节点跳过 hook
   */
  const __onNodeSkip__ = (nodeId: string) => {
    send({ type: 'node-status', nodeId, status: 'skipped', threadId });
  };

  /**
   * 日志 hook
   * JS 文件中的 __log__ 会检查并调用此函数
   */
  const __onLog__ = (nodeId: string | null, label: string, level: string, message: string, isSystem: boolean = false) => {
    sendLog(nodeId, label, level, message, isSystem);
  };

  /**
   * 节点输出 hook
   * JS 文件中的 __nodeOutput__ 会检查并调用此函数
   */
  const __onNodeOutput__ = (nodeId: string, output: Record<string, any>) => {
    send({ type: 'node-output', nodeId, output: { ...output }, threadId });
  };

  /**
   * 停止信号检查（由 JS 文件中的运行时 API 调用）
   */
  const __checkStoppedFromRunner__ = () => {
    if (stopped) {
      throw new StopSignal();
    }
  };

  // 创建 module 和 exports 对象（模拟 CommonJS 环境）
  const moduleObj = {
    exports: {},
    id: 'flow-execution',
    filename: 'flow.js',
    loaded: false,
    parent: null,
    children: [],
    paths: [],
  };

  // 创建 require 对象（让 require.main === module 判断可以工作）
  const requireFunc = require;
  
  // 模拟 require.main 为 null，这样 JS 文件中的 if (require.main === module) 不会自动执行
  // 我们将在 runInContext 后手动调用 __main__
  Object.defineProperty(requireFunc, 'main', {
    value: null,
    writable: false,
    configurable: true,
  });

  // 创建代理 console 对象，将用户的 console.log/warn/error/info 转发到执行日志 UI
  const sandboxConsole = {
    log: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(sandboxCurrentNodeId, sandboxCurrentNodeName, 'log', msg);
    },
    warn: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(sandboxCurrentNodeId, sandboxCurrentNodeName, 'warn', msg);
    },
    error: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(sandboxCurrentNodeId, sandboxCurrentNodeName, 'error', msg);
    },
    info: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(sandboxCurrentNodeId, sandboxCurrentNodeName, 'info', msg);
    },
  };

  // 创建 context 对象
  const contextObj: any = {
    // Node.js 基础能力
    require: requireFunc,
    module: moduleObj,
    exports: moduleObj.exports,
    __filename: 'flow.js',
    __dirname: process.cwd(),
    Buffer: Buffer,
    URL: URL,
    URLSearchParams: URLSearchParams,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    console: sandboxConsole,
    process: process,
    setTimeout: setTimeout,
    setInterval: setInterval,
    clearTimeout: clearTimeout,
    clearInterval: clearInterval,
    setImmediate: setImmediate,
    clearImmediate: clearImmediate,

    // 全局对象
    Promise: Promise,
    Error: Error,
    TypeError: TypeError,
    RangeError: RangeError,
    SyntaxError: SyntaxError,
    ReferenceError: ReferenceError,
    EvalError: EvalError,
    URIError: URIError,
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
    JSON: JSON,
    parseInt: parseInt,
    parseFloat: parseFloat,
    isNaN: isNaN,
    isFinite: isFinite,
    decodeURI: decodeURI,
    decodeURIComponent: decodeURIComponent,
    encodeURI: encodeURI,
    encodeURIComponent: encodeURIComponent,
    escape: escape,
    unescape: unescape,

    // 现代 Node.js API
    AbortController: AbortController,
    fetch: fetch,
    global: undefined, // 避免访问真实 global

    // Hook 函数（供 JS 文件中的运行时 API 调用）
    __onNodeStart__,
    __onNodeComplete__,
    __onNodeError__,
    __onNodeSkip__,
    __onLog__,
    __onNodeOutput__,
    __checkStoppedFromRunner__,
  };

  return vm.createContext(contextObj);
}

// ─── 主执行流程 ────────────

async function runFlow(config: RunnerStartMessage) {
  const { jsCode, threadId } = config;

  currentThreadId = threadId;
  // 从 JS 代码中解析 startNodeName（如果需要的话，或者从消息中传递）
  currentStartNodeName = 'Flow';
  stopped = false;

  try {
    // 1. 创建共享 vm context，注入 hook 函数
    const sharedContext = createSharedContext(threadId);

    // 2. 执行 JS 代码（加载所有函数定义和运行时 API）
    const script = new vm.Script(jsCode, { filename: 'flow.js' });
    script.runInContext(sharedContext);

    // 3. 手动调用 __main__ 函数
    // 注意：JS 文件末尾的 if (require.main === module) 块不会执行，因为我们设置了 require.main = null
    const mainScript = new vm.Script('(async () => { await __main__(); })()', { 
      filename: 'main-call.js' 
    });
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
      sendLog(null, currentStartNodeName, 'error', `执行失败: ${errorMsg}`, true);
      sendLog(null, currentStartNodeName, 'error', `堆栈追踪:\n${errorStack}`, true);
    } else {
      sendLog(null, currentStartNodeName, 'error', `执行失败: ${errorMsg}`, true);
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
