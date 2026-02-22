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

// ─── 自定义 fetch（解决 undici 默认 5 分钟超时问题） ────────────
// Node.js 内置 fetch 基于 undici，其默认 bodyTimeout 和 headersTimeout 为 300_000ms（5分钟）。
// 对于长时间运行的 LLM 请求等场景，需要将超时大幅延长。
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Agent: UndiciAgent } = require('undici');
const longTimeoutAgent = new UndiciAgent({
  bodyTimeout: 72 * 60 * 60 * 1000,    // 72 小时
  headersTimeout: 72 * 60 * 60 * 1000, // 72 小时
  connect: { timeout: 60 * 1000 },      // 连接超时 60 秒
});

/**
 * 自定义 fetch，使用长超时的 undici Agent 作为 dispatcher。
 * 用户代码中的 signal（AbortController）仍然有效。
 */
function longTimeoutFetch(input: any, init?: any): Promise<Response> {
  const options: any = { ...(init || {}), dispatcher: longTimeoutAgent };
  return fetch(input, options);
}

// ─── 类型定义 ────────────

interface RunnerStartMessage {
  type: 'start';
  jsCode: string;
  threadId: string;
  inputParams?: Record<string, any>;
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
      type: 'stream-write';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
      text: string;
    }
  | {
      type: 'stream-end';
      threadId: string;
      nodeId: string | null;
      nodeName: string;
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
  inputParams: Record<string, any> = {},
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
   * 流式写入 hook
   * JS 文件中的 __streamWrite__ 会检查并调用此函数
   */
  const __onStreamWrite__ = (nodeId: string | null, nodeName: string, text: string) => {
    send({ type: 'stream-write', nodeId, nodeName, text, threadId });
  };

  /**
   * 流式写入结束 hook
   * JS 文件中的 __streamEnd__ 会检查并调用此函数
   */
  const __onStreamEnd__ = (nodeId: string | null, nodeName: string) => {
    send({ type: 'stream-end', nodeId, nodeName, threadId });
  };

  /**
   * 停止信号检查（由 JS 文件中的运行时 API 调用）
   */
  const __checkStoppedFromRunner__ = () => {
    if (stopped) {
      throw new StopSignal();
    }
  };

  /**
   * 执行子工作流 hook
   * JS 文件中的 __executeSubflow__ 会检查并调用此函数
   */
  const __onExecuteSubflow__ = async (compiledFilePath: string, subInput: Record<string, any>) => {
    // 初始调用栈为空
    return executeSubflowInSandbox(compiledFilePath, subInput, threadId, '主流程', new Set<string>());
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
    fetch: longTimeoutFetch,
    global: undefined, // 避免访问真实 global

    // 输入参数（供 JS 文件中的 input 变量使用）
    __inputParams__: inputParams,

    // Hook 函数（供 JS 文件中的运行时 API 调用）
    __onNodeStart__,
    __onNodeComplete__,
    __onNodeError__,
    __onNodeSkip__,
    __onLog__,
    __onNodeOutput__,
    __onStreamWrite__,
    __onStreamEnd__,
    __checkStoppedFromRunner__,
    __onExecuteSubflow__,
  };

  return vm.createContext(contextObj);
}

// ─── 子工作流执行 ────────────

/**
 * 为子工作流创建独立的 vm.Context
 * 子工作流在隔离的沙箱中执行，日志带前缀转发到父工作流
 */
function createSubflowContext(
  threadId: string,
  subInputParams: Record<string, any>,
  parentLabel: string,
  callStack: Set<string>,
): vm.Context {
  // 子工作流日志前缀
  const logPrefix = `[子流程:${parentLabel}]`;
  
  // 子工作流的 console 代理
  const subConsole = {
    log: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(null, logPrefix, 'log', msg);
    },
    warn: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(null, logPrefix, 'warn', msg);
    },
    error: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(null, logPrefix, 'error', msg);
    },
    info: (...args: any[]) => {
      const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
      sendLog(null, logPrefix, 'info', msg);
    },
  };
  
  // 子工作流的 hook 函数（简化版，只转发日志）
  const __onNodeStart__ = async (_nodeId: string, label: string) => {
    sendLog(null, logPrefix, 'info', `节点开始: ${label}`, true);
  };
  const __onNodeComplete__ = (_nodeId: string) => {};
  const __onNodeError__ = (_nodeId: string) => {};
  const __onNodeSkip__ = (_nodeId: string) => {};
  const __onLog__ = (nodeId: string | null, label: string, level: string, message: string, isSystem: boolean = false) => {
    sendLog(nodeId, `${logPrefix} ${label}`, level, message, isSystem);
  };
  const __onNodeOutput__ = (_nodeId: string, _output: Record<string, any>) => {};
  const __onStreamWrite__ = (nodeId: string | null, nodeName: string, text: string) => {
    send({ type: 'stream-write', nodeId, nodeName: `${logPrefix} ${nodeName}`, text, threadId });
  };
  const __onStreamEnd__ = (nodeId: string | null, nodeName: string) => {
    send({ type: 'stream-end', nodeId, nodeName: `${logPrefix} ${nodeName}`, threadId });
  };
  const __checkStoppedFromRunner__ = () => {
    if (stopped) {
      throw new StopSignal();
    }
  };
  
  // 子工作流也支持嵌套调用子工作流（带循环检测）
  const __onExecuteSubflow__ = async (compiledFilePath: string, subInput: Record<string, any>) => {
    return executeSubflowInSandbox(compiledFilePath, subInput, threadId, parentLabel, callStack);
  };

  const subModule = { exports: {} as any };
  const subRequire = require;

  const contextObj: any = {
    require: subRequire,
    module: subModule,
    exports: subModule.exports,
    __filename: 'subflow.js',
    __dirname: process.cwd(),
    Buffer, URL, URLSearchParams, TextEncoder, TextDecoder,
    console: subConsole,
    process,
    setTimeout, setInterval, clearTimeout, clearInterval, setImmediate, clearImmediate,
    Promise, Error, TypeError, RangeError, SyntaxError, ReferenceError,
    Math, Date, RegExp, Array, Object, String, Number, Boolean,
    Set, Map, WeakSet, WeakMap, Symbol, JSON,
    parseInt, parseFloat, isNaN, isFinite,
    decodeURI, decodeURIComponent, encodeURI, encodeURIComponent,
    AbortController, fetch: longTimeoutFetch,
    global: undefined,
    __inputParams__: subInputParams,
    __onNodeStart__,
    __onNodeComplete__,
    __onNodeError__,
    __onNodeSkip__,
    __onLog__,
    __onNodeOutput__,
    __onStreamWrite__,
    __onStreamEnd__,
    __checkStoppedFromRunner__,
    __onExecuteSubflow__,
  };

  return vm.createContext(contextObj);
}

/** 最大嵌套深度 */
const MAX_SUBFLOW_DEPTH = 5;

/**
 * 在独立沙箱中执行子工作流
 */
async function executeSubflowInSandbox(
  compiledFilePath: string,
  subInputParams: Record<string, any>,
  threadId: string,
  parentLabel: string,
  callStack: Set<string>,
): Promise<Record<string, any>> {
  // 循环调用检测
  if (callStack.has(compiledFilePath)) {
    throw new Error(`检测到循环调用: ${Array.from(callStack).join(' → ')} → ${compiledFilePath}`);
  }
  
  // 嵌套深度检测
  if (callStack.size >= MAX_SUBFLOW_DEPTH) {
    throw new Error(`子工作流嵌套深度超过限制(${MAX_SUBFLOW_DEPTH}): ${Array.from(callStack).join(' → ')}`);
  }

  // 读取子工作流 JS 文件
  const fs = require('fs');
  const pathModule = require('path');
  const projectsDir = process.env.PROJECTS_DIR || process.cwd();
  const resolvedPath = pathModule.resolve(projectsDir, compiledFilePath);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`子工作流文件不存在: ${resolvedPath}`);
  }

  const subJsCode = fs.readFileSync(resolvedPath, 'utf-8');

  // 更新调用栈
  const newCallStack = new Set(callStack);
  newCallStack.add(compiledFilePath);

  // 通知开始执行子工作流
  sendLog(null, `[子流程:${parentLabel}]`, 'info', `开始执行子工作流: ${compiledFilePath}`, true);

  // 创建子工作流沙箱
  const subContext = createSubflowContext(threadId, subInputParams, parentLabel, newCallStack);

  // 执行子工作流 JS 代码
  const subScript = new vm.Script(subJsCode, { filename: resolvedPath });
  subScript.runInContext(subContext);

  // 调用子工作流的 __main__ 函数
  const mainCallScript = new vm.Script(
    '(async () => { await __main__(); return { output: (typeof output !== "undefined" ? output : {}), vars: (typeof vars !== "undefined" ? vars : new Map()) }; })()',
    { filename: 'sub-main-call.js' }
  );
  const result = await mainCallScript.runInContext(subContext);

  sendLog(null, `[子流程:${parentLabel}]`, 'info', `子工作流执行完成`, true);

  return result.output || {};
}

// ─── 主执行流程 ────────────

async function runFlow(config: RunnerStartMessage) {
  const { jsCode, threadId, inputParams } = config;

  currentThreadId = threadId;
  // 从 JS 代码中解析 startNodeName（如果需要的话，或者从消息中传递）
  currentStartNodeName = 'Flow';
  stopped = false;

  try {
    // 1. 创建共享 vm context，注入 hook 函数和输入参数
    const sharedContext = createSharedContext(threadId, inputParams || {});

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
