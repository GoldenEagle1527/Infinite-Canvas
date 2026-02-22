/**
 * 工作流 API 路由处理器
 *
 * 处理外部 HTTP 请求，执行已发布的工作流版本。
 * 使用 Node.js vm 模块在沙箱中执行编译产物，每个请求完全隔离。
 *
 * API 端点：
 * - GET  /api/health                        - 健康检查
 * - GET  /api/workflows                     - 列出所有可用工作流版本
 * - GET  /api/workflows/:versionId          - 获取特定版本详情
 * - POST /api/workflows/:versionId/run      - 执行指定版本的工作流
 */

import { listAllProjectsWithVersions, getVersion } from '../db/versionRepository';
import type { IOFieldMeta } from '../db/versionRepository';
import { getProjectsDirectory } from '../db/database';
import {
  createRecord,
  appendLog,
  completeRecord,
  failRecord,
  cancelRecord,
  getRunningRecords,
  getRunningRecord,
  readLogTail,
  readFullLog,
} from './executionRecordStore';
import {
  listRecords as listExecutionRecords,
  getRecord as getExecutionRecord,
} from '../db/executionRepository';
import path from 'path';
import fs from 'fs';
import vm from 'vm';
import Module from 'module';

/**
 * 解析请求路径中的版本 ID
 * 路径格式: /api/workflows/:versionId 或 /api/workflows/:versionId/run
 */
function parseVersionId(pathname: string): string | null {
  const match = pathname.match(/^\/api\/workflows\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * 健康检查
 */
async function handleHealth(): Promise<{ status: number; body: any }> {
  return {
    status: 200,
    body: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
    },
  };
}

/**
 * 列出所有可用的工作流版本
 */
async function handleListWorkflows(): Promise<{ status: number; body: any }> {
  try {
    const projectsWithVersions = listAllProjectsWithVersions();
    
    const workflows = projectsWithVersions.flatMap(({ project, versions }) =>
      versions.map((v) => ({
        versionId: v.id,
        projectId: project.id,
        projectName: project.name,
        versionNumber: v.versionNumber,
        description: v.description,
        publishedAt: v.publishedAt,
        hasCompiledFile: !!v.compiledPath,
        inputs: {
          schema: (v.inputSchemaMeta || []).map((m: IOFieldMeta) => ({
            name: m.name,
            type: m.type,
            description: m.description || '',
            required: m.required || false,
          })),
        },
        outputs: {
          schema: (v.outputSchemaMeta || []).map((m: IOFieldMeta) => ({
            name: m.name,
            type: m.type,
            description: m.description || '',
          })),
        },
      }))
    );

    return {
      status: 200,
      body: { workflows },
    };
  } catch (error) {
    console.error('[API] Failed to list workflows:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to list workflows' },
    };
  }
}

/**
 * 获取特定版本的详细信息
 */
async function handleGetWorkflow(versionId: string): Promise<{ status: number; body: any }> {
  try {
    const record = getVersion(versionId);
    if (!record) {
      return {
        status: 404,
        body: { success: false, error: `Version not found: ${versionId}` },
      };
    }

    const inputSchemaMeta: IOFieldMeta[] = record.input_schema_meta
      ? JSON.parse(record.input_schema_meta)
      : [];
    const outputSchemaMeta: IOFieldMeta[] = record.output_schema_meta
      ? JSON.parse(record.output_schema_meta)
      : [];

    return {
      status: 200,
      body: {
        versionId: record.id,
        projectId: record.project_id,
        projectName: record.project_name,
        versionNumber: record.version_number,
        description: record.description,
        publishedAt: record.published_at,
        hasCompiledFile: !!record.compiled_path,
        inputs: {
          schema: inputSchemaMeta.map((m) => ({
            name: m.name,
            type: m.type,
            description: m.description || '',
            defaultValue: m.defaultValue || '',
            required: m.required || false,
          })),
        },
        outputs: {
          schema: outputSchemaMeta.map((m) => ({
            name: m.name,
            type: m.type,
            description: m.description || '',
            defaultValue: m.defaultValue || '',
          })),
        },
      },
    };
  } catch (error) {
    console.error('[API] Failed to get workflow:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to get workflow details' },
    };
  }
}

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

function longTimeoutFetch(input: any, init?: any): Promise<Response> {
  const options: any = { ...(init || {}), dispatcher: longTimeoutAgent };
  return fetch(input, options);
}

/** 编译产物源代码缓存（避免重复读磁盘） */
const sourceCodeCache = new Map<string, string>();

/**
 * 读取编译产物源代码（带缓存）
 */
function loadSourceCode(filePath: string): string {
  const resolved = path.resolve(filePath);
  
  // 检查缓存
  const cached = sourceCodeCache.get(resolved);
  if (cached) return cached;
  
  // 从磁盘读取
  const code = fs.readFileSync(resolved, 'utf-8');
  sourceCodeCache.set(resolved, code);
  return code;
}

/**
 * 清除指定文件路径的源代码缓存
 * 在版本被删除时调用，防止已删除版本仍可通过 API 执行
 *
 * @param filePath - 编译产物文件路径（可选，为空则清除全部缓存）
 */
export function invalidateSourceCodeCache(filePath?: string): void {
  if (filePath) {
    const resolved = path.resolve(filePath);
    sourceCodeCache.delete(resolved);
  } else {
    sourceCodeCache.clear();
  }
}

/** 最大子工作流嵌套深度 */
const MAX_SUBFLOW_DEPTH = 5;

/**
 * 在 API 沙箱中执行子工作流
 * 与 runner.ts 的 executeSubflowInSandbox 功能类似，但用于 API 层
 */
async function executeSubflowForApi(
  compiledFilePath: string,
  subInputParams: Record<string, any>,
  recordId: string | undefined,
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

  // 解析子工作流文件路径
  const projectsDir = getProjectsDirectory();
  const resolvedPath = path.resolve(projectsDir, compiledFilePath);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`子工作流文件不存在: ${resolvedPath}`);
  }

  // 读取子工作流 JS 代码
  const subJsCode = loadSourceCode(resolvedPath);

  // 更新调用栈
  const newCallStack = new Set(callStack);
  newCallStack.add(compiledFilePath);

  if (recordId) {
    appendLog(recordId, `[SUBFLOW] 开始执行子工作流: ${compiledFilePath}\n`);
  }

  // 格式化参数为字符串
  const formatArgs = (args: any[]): string =>
    args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');

  // 子工作流的 console
  const subConsole = {
    log: (...args: any[]) => {
      if (recordId) appendLog(recordId, `[SUBFLOW][LOG] ${formatArgs(args)}\n`);
    },
    warn: (...args: any[]) => {
      if (recordId) appendLog(recordId, `[SUBFLOW][WARN] ${formatArgs(args)}\n`);
    },
    error: (...args: any[]) => {
      if (recordId) appendLog(recordId, `[SUBFLOW][ERROR] ${formatArgs(args)}\n`);
    },
    info: (...args: any[]) => {
      if (recordId) appendLog(recordId, `[SUBFLOW][INFO] ${formatArgs(args)}\n`);
    },
  };

  // 创建子工作流沙箱
  const subModule = { exports: {} as any };
  const subRequire = (id: string) => {
    if (Module.builtinModules.includes(id) || id.startsWith('node:')) {
      return require(id);
    }
    const dir = path.dirname(resolvedPath);
    const resolved = require.resolve(id, { paths: [dir] });
    return require(resolved);
  };
  subRequire.main = undefined;
  subRequire.resolve = require.resolve;
  subRequire.cache = {};

  const subProcess = {
    argv: ['node', resolvedPath],
    env: { ...process.env },
    exit: (_code?: number) => {},
    on: (_event: string, _handler: any) => subProcess,
    once: (_event: string, _handler: any) => subProcess,
    cwd: process.cwd,
    platform: process.platform,
    version: process.version,
    versions: process.versions,
    stdout: process.stdout,
    stderr: process.stderr,
  };

  // 子工作流也支持嵌套调用
  const subOnExecuteSubflow = async (innerPath: string, innerInput: Record<string, any>) => {
    return executeSubflowForApi(innerPath, innerInput, recordId, newCallStack);
  };

  const subSandbox = vm.createContext({
    console: subConsole,
    process: subProcess,
    Buffer, setTimeout, setInterval, clearTimeout, clearInterval, setImmediate, clearImmediate,
    Promise, URL, URLSearchParams, TextEncoder, TextDecoder,
    fetch: longTimeoutFetch, AbortController,
    module: subModule,
    exports: subModule.exports,
    require: subRequire,
    __filename: resolvedPath,
    __dirname: path.dirname(resolvedPath),
    __inputParams__: subInputParams,
    // 子工作流的 __onExecuteSubflow__ hook
    __onExecuteSubflow__: subOnExecuteSubflow,
    // Error types
    Error, TypeError, RangeError, SyntaxError, ReferenceError,
    // Other globals
    JSON, Math, Date, RegExp, Array, Object, String, Number, Boolean,
    Map, Set, WeakMap, WeakSet, Symbol, Proxy, Reflect,
    parseInt, parseFloat, isNaN, isFinite,
    encodeURIComponent, decodeURIComponent, encodeURI, decodeURI,
  });

  // 执行子工作流 JS 代码
  const subScript = new vm.Script(subJsCode, { filename: resolvedPath });
  subScript.runInContext(subSandbox);

  // 调用子工作流的 __main__
  const subRunner = subModule.exports;
  if (typeof subRunner.__main__ !== 'function') {
    throw new Error(`子工作流未导出 __main__ 函数: ${compiledFilePath}`);
  }

  await subRunner.__main__();

  const subOutput = subRunner.output || subSandbox.output || {};

  if (recordId) {
    appendLog(recordId, `[SUBFLOW] 子工作流执行完成: ${compiledFilePath}\n`);
  }

  return subOutput;
}

/**
 * 在 vm 沙箱中执行 JS 文件（新架构：调用 __main__ 函数）
 * 每次调用创建独立的 vm.Context，完全隔离全局状态。
 * 支持高并发：每个请求都在自己的沙箱中运行。
 */
async function runInSandbox(
  sourceCode: string,
  compiledPath: string,
  options: { input?: any },
  recordId?: string,
): Promise<{ output: any }> {
  return new Promise((resolve, reject) => {
    // 格式化参数为字符串
    const formatArgs = (args: any[]): string =>
      args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');

    // 创建独立的 console（拦截输出写入日志）
    const sandboxConsole = {
      log: (...args: any[]) => {
        if (recordId) appendLog(recordId, `[LOG] ${formatArgs(args)}\n`);
      },
      warn: (...args: any[]) => {
        if (recordId) appendLog(recordId, `[WARN] ${formatArgs(args)}\n`);
      },
      error: (...args: any[]) => {
        if (recordId) appendLog(recordId, `[ERROR] ${formatArgs(args)}\n`);
      },
      info: (...args: any[]) => {
        if (recordId) appendLog(recordId, `[INFO] ${formatArgs(args)}\n`);
      },
    };

    // 创建沙箱内的 module/exports 对象
    const sandboxModule = { exports: {} as any };
    const sandboxExports = sandboxModule.exports;

    // 创建沙箱内的 require 函数（允许加载内置模块）
    const sandboxRequire = (id: string) => {
      // 允许加载 Node.js 内置模块
      if (Module.builtinModules.includes(id) || id.startsWith('node:')) {
        return require(id);
      }
      // 允许加载相对路径模块（相对于编译产物目录）
      const dir = path.dirname(compiledPath);
      const resolved = require.resolve(id, { paths: [dir] });
      return require(resolved);
    };
    sandboxRequire.main = undefined;
    sandboxRequire.resolve = require.resolve;
    sandboxRequire.cache = {};

    // 创建独立的 process 代理（隔离 SIGINT 等事件注册）
    const sandboxProcess = {
      argv: ['node', compiledPath],
      env: { ...process.env },
      exit: (_code?: number) => {},  // 阻止退出主进程
      on: (_event: string, _handler: any) => sandboxProcess,  // 吞掉事件注册
      once: (_event: string, _handler: any) => sandboxProcess,
      cwd: process.cwd,
      platform: process.platform,
      version: process.version,
      versions: process.versions,
      stdout: process.stdout,
      stderr: process.stderr,
    };

    // 创建 vm 上下文
    const sandbox = vm.createContext({
      // 全局对象
      console: sandboxConsole,
      process: sandboxProcess,
      Buffer,
      setTimeout,
      setInterval,
      clearTimeout,
      clearInterval,
      setImmediate,
      clearImmediate,
      Promise,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      // 现代 Node.js API
      fetch: longTimeoutFetch,
      AbortController,
      // CommonJS 模块系统
      module: sandboxModule,
      exports: sandboxExports,
      require: sandboxRequire,
      __filename: compiledPath,
      __dirname: path.dirname(compiledPath),
      // 注入 input 参数（JS 文件中的运行时 API 会读取这个变量）
      __inputParams__: options.input || {},
      // 子工作流执行 hook（支持 execute 节点调用其他画布）
      __onExecuteSubflow__: async (compiledFilePath: string, subInput: Record<string, any>) => {
        return executeSubflowForApi(compiledFilePath, subInput, recordId, new Set<string>());
      },
      // Error 类型
      Error,
      TypeError,
      RangeError,
      SyntaxError,
      ReferenceError,
      // 其他全局
      JSON,
      Math,
      Date,
      RegExp,
      Array,
      Object,
      String,
      Number,
      Boolean,
      Map,
      Set,
      WeakMap,
      WeakSet,
      Symbol,
      Proxy,
      Reflect,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
      encodeURIComponent,
      decodeURIComponent,
      encodeURI,
      decodeURI,
    });

    try {
      // 在沙箱中执行 JS 文件
      const script = new vm.Script(sourceCode, {
        filename: compiledPath,
      });
      script.runInContext(sandbox);

      // 获取导出的 __main__ 函数（新架构）
      const runner = sandboxModule.exports;
      if (typeof runner.__main__ !== 'function') {
        reject(new Error('JS file does not export a __main__() function.'));
        return;
      }

      // 执行 __main__ 函数
      const result = runner.__main__();

      // 处理同步和异步结果
      if (result && typeof result.then === 'function') {
        result
          .then(() => {
            // 执行完毕后收集 output 对象（从 module.exports 中获取，因为 output 是脚本内部变量并通过 exports 导出）
            const outputObj = sandboxModule.exports.output || sandbox.output || {};
            resolve({ output: outputObj });
          })
          .catch(reject);
      } else {
        // 执行完毕后收集 output 对象（从 module.exports 中获取，因为 output 是脚本内部变量并通过 exports 导出）
        const outputObj = sandboxModule.exports.output || sandbox.output || {};
        resolve({ output: outputObj });
      }
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * 执行指定版本的工作流
 */
async function handleRunWorkflow(
  versionId: string,
  body: any,
  callerIp: string,
): Promise<{ status: number; body: any }> {
  const startTime = Date.now();

  try {
    // 1. 查询版本记录
    const record = getVersion(versionId);
    if (!record) {
      return {
        status: 404,
        body: { success: false, error: `Version not found: ${versionId}` },
      };
    }

    // 2. 获取编译产物路径（相对路径）
    const compiledPath = record.compiled_path;
    if (!compiledPath) {
      return {
        status: 400,
        body: { success: false, error: `Version ${versionId} has no compiled file` },
      };
    }

    // 3. 将相对路径转换为绝对路径
    const projectsDir = getProjectsDirectory();
    const compiledAbsolutePath = path.join(projectsDir, compiledPath);

    // 4. 检查编译文件是否存在
    if (!fs.existsSync(compiledAbsolutePath)) {
      return {
        status: 500,
        body: {
          success: false,
          error: `Compiled file not found at: ${compiledAbsolutePath}. Please re-publish this version.`,
        },
      };
    }

    // 5. 读取源代码（带缓存）
    let sourceCode: string;
    try {
      sourceCode = loadSourceCode(compiledAbsolutePath);
    } catch (loadError) {
      console.error('[API] Failed to load compiled file:', loadError);
      return {
        status: 500,
        body: {
          success: false,
          error: `Failed to load compiled file: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
        },
      };
    }

    // 5. 准备执行参数（body 直接作为 input）
    const options = { input: body || {} };

    // 6. 创建执行记录
    const recordId = createRecord({
      versionId,
      projectId: record.project_id,
      projectName: record.project_name,
      versionNumber: record.version_number,
      inputParams: body,
      callerIp,
    });

    // 7. 在沙箱中执行工作流（传入 recordId 用于日志收集）
    try {
      const result = await runInSandbox(sourceCode, compiledPath, options, recordId);
      const executionTime = Date.now() - startTime;

      // 记录完成
      completeRecord(recordId, result);

      return {
        status: 200,
        body: {
          success: true,
          executionId: recordId,
          result,
          executionTime,
        },
      };
    } catch (error) {
      const executionTime = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      // 记录失败
      failRecord(recordId, errorMsg);

      return {
        status: 500,
        body: {
          success: false,
          executionId: recordId,
          error: errorMsg,
          executionTime,
        },
      };
    }
  } catch (error) {
    const executionTime = Date.now() - startTime;
    console.error('[API] Workflow execution error:', error);

    return {
      status: 500,
      body: {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        executionTime,
      },
    };
  }
}

/**
 * 列出执行记录（分页）
 * GET /api/executions?versionId=xxx&status=xxx&limit=50&offset=0
 */
async function handleListExecutions(
  searchParams: URLSearchParams,
): Promise<{ status: number; body: any }> {
  try {
    const versionId = searchParams.get('versionId') || undefined;
    const projectId = searchParams.get('projectId') || undefined;
    const status = searchParams.get('status') || undefined;
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const offset = parseInt(searchParams.get('offset') || '0', 10);

    // 查询数据库中的历史记录
    const dbResult = listExecutionRecords({ versionId, projectId, status, limit, offset });

    // 获取运行中的记录
    const running = getRunningRecords();

    // 合并：运行中的记录在前
    // 注意：如果有 versionId/status 筛选，需要对运行中记录也做过滤
    let filteredRunning = running;
    if (versionId) {
      filteredRunning = filteredRunning.filter(r => r.versionId === versionId);
    }
    if (projectId) {
      filteredRunning = filteredRunning.filter(r => r.projectId === projectId);
    }
    if (status && status !== 'running') {
      filteredRunning = [];
    }

    return {
      status: 200,
      body: {
        executions: [...filteredRunning, ...dbResult.records],
        running: filteredRunning.length,
        total: dbResult.total + filteredRunning.length,
        limit,
        offset,
      },
    };
  } catch (error) {
    console.error('[API] Failed to list executions:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to list executions' },
    };
  }
}

/**
 * 获取单条执行记录
 * GET /api/executions/:id
 */
async function handleGetExecution(
  executionId: string,
): Promise<{ status: number; body: any }> {
  try {
    // 先检查运行中的记录
    const running = getRunningRecord(executionId);
    if (running) {
      return { status: 200, body: { execution: running } };
    }

    // 查询数据库
    const record = getExecutionRecord(executionId);
    if (!record) {
      return {
        status: 404,
        body: { success: false, error: `Execution not found: ${executionId}` },
      };
    }

    return { status: 200, body: { execution: record } };
  } catch (error) {
    console.error('[API] Failed to get execution:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to get execution details' },
    };
  }
}

/**
 * 终止执行
 * POST /api/executions/:id/cancel
 */
async function handleCancelExecution(
  executionId: string,
): Promise<{ status: number; body: any }> {
  try {
    const success = cancelRecord(executionId);
    if (!success) {
      return {
        status: 404,
        body: { success: false, error: `Running execution not found: ${executionId}` },
      };
    }

    return {
      status: 200,
      body: { success: true, message: 'Execution cancelled' },
    };
  } catch (error) {
    console.error('[API] Failed to cancel execution:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to cancel execution' },
    };
  }
}

/**
 * 获取执行日志
 * GET /api/executions/:id/log?tail=4096
 */
async function handleGetExecutionLog(
  executionId: string,
  searchParams: URLSearchParams,
): Promise<{ status: number; body: any }> {
  try {
    // 先检查运行中的记录
    const running = getRunningRecord(executionId);
    if (running) {
      return {
        status: 200,
        body: { log: running.logTail, isRunning: true },
      };
    }

    // 查询数据库获取日志文件路径
    const record = getExecutionRecord(executionId);
    if (!record || !record.log_file_path) {
      return {
        status: 404,
        body: { success: false, error: `Execution log not found: ${executionId}` },
      };
    }

    const tailBytes = parseInt(searchParams.get('tail') || '0', 10);
    let log: string;
    if (tailBytes > 0) {
      log = await readLogTail(record.log_file_path, tailBytes);
    } else {
      log = await readFullLog(record.log_file_path);
    }

    return {
      status: 200,
      body: { log, isRunning: false },
    };
  } catch (error) {
    console.error('[API] Failed to get execution log:', error);
    return {
      status: 500,
      body: { success: false, error: 'Failed to get execution log' },
    };
  }
}

/**
 * 路由请求到对应的处理器
 */
export async function routeRequest(
  method: string,
  pathname: string,
  body: any,
  callerIp: string = 'unknown',
  searchParams: URLSearchParams = new URLSearchParams(),
): Promise<{ status: number; body: any }> {
  // GET /api/health
  if (method === 'GET' && pathname === '/api/health') {
    return handleHealth();
  }

  // GET /api/workflows
  if (method === 'GET' && pathname === '/api/workflows') {
    return handleListWorkflows();
  }

  // GET /api/workflows/:versionId
  if (method === 'GET' && pathname.match(/^\/api\/workflows\/[^/]+$/)) {
    const versionId = parseVersionId(pathname)!;
    return handleGetWorkflow(versionId);
  }

  // POST /api/workflows/:versionId/run
  if (method === 'POST' && pathname.match(/^\/api\/workflows\/[^/]+\/run$/)) {
    const versionId = parseVersionId(pathname)!;
    return handleRunWorkflow(versionId, body, callerIp);
  }

  // GET /api/executions
  if (method === 'GET' && pathname === '/api/executions') {
    return handleListExecutions(searchParams);
  }

  // GET /api/executions/:id
  if (method === 'GET' && pathname.match(/^\/api\/executions\/[^/]+$/)) {
    const execId = pathname.match(/^\/api\/executions\/([^/]+)$/)![1];
    return handleGetExecution(decodeURIComponent(execId));
  }

  // POST /api/executions/:id/cancel
  if (method === 'POST' && pathname.match(/^\/api\/executions\/[^/]+\/cancel$/)) {
    const execId = pathname.match(/^\/api\/executions\/([^/]+)\/cancel$/)![1];
    return handleCancelExecution(decodeURIComponent(execId));
  }

  // GET /api/executions/:id/log
  if (method === 'GET' && pathname.match(/^\/api\/executions\/[^/]+\/log$/)) {
    const execId = pathname.match(/^\/api\/executions\/([^/]+)\/log$/)![1];
    return handleGetExecutionLog(decodeURIComponent(execId), searchParams);
  }

  // 404 Not Found
  return {
    status: 404,
    body: {
      success: false,
      error: `Not found: ${method} ${pathname}`,
      availableEndpoints: [
        'GET  /api/health',
        'GET  /api/workflows',
        'GET  /api/workflows/:versionId',
        'POST /api/workflows/:versionId/run',
        'GET  /api/executions',
        'GET  /api/executions/:id',
        'POST /api/executions/:id/cancel',
        'GET  /api/executions/:id/log',
      ],
    },
  };
}
