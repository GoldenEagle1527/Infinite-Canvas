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
import type { VariableMeta } from '../db/versionRepository';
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
          env: (v.threadVarsMeta || []).length > 0 ? '(see version detail)' : '(none)',
          threadVars: (v.threadVarsMeta || []).map((m: VariableMeta) => m.name),
        },
        outputs: {
          threadOutVars: (v.threadOutVarsMeta || []).map((m: VariableMeta) => m.name),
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

    const threadVarsMeta: VariableMeta[] = record.thread_vars_meta
      ? JSON.parse(record.thread_vars_meta)
      : [];
    const threadOutVarsMeta: VariableMeta[] = record.thread_out_vars_meta
      ? JSON.parse(record.thread_out_vars_meta)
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
          threadVars: threadVarsMeta.map((m) => ({
            name: m.name,
            type: m.type,
            defaultValue: m.defaultValue,
            description: m.description || '',
          })),
        },
        outputs: {
          threadOutVars: threadOutVarsMeta.map((m) => ({
            name: m.name,
            type: m.type,
            defaultValue: m.defaultValue,
            description: m.description || '',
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
 * 在 vm 沙箱中执行编译产物
 * 每次调用创建独立的 vm.Context，完全隔离全局状态。
 * 支持高并发：每个请求都在自己的沙箱中运行。
 */
async function runInSandbox(
  sourceCode: string,
  compiledPath: string,
  options: { env?: any; threadVars?: any; threadOutVars?: any },
  recordId?: string,
): Promise<{ threadVars: any; outVars: any }> {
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
      // CommonJS 模块系统
      module: sandboxModule,
      exports: sandboxExports,
      require: sandboxRequire,
      __filename: compiledPath,
      __dirname: path.dirname(compiledPath),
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
      // 在沙箱中执行编译产物
      const script = new vm.Script(sourceCode, {
        filename: compiledPath,
      });
      script.runInContext(sandbox);

      // 获取导出的 run 函数
      const runner = sandboxModule.exports;
      if (typeof runner.run !== 'function') {
        reject(new Error('Compiled file does not export a run() function.'));
        return;
      }

      // 执行 run 函数
      const result = runner.run(options);

      // 处理同步和异步结果
      if (result && typeof result.then === 'function') {
        result
          .then((res: any) => {
            resolve({
              threadVars: res?.threadVars || {},
              outVars: res?.outVars || {},
            });
          })
          .catch(reject);
      } else {
        resolve({
          threadVars: result?.threadVars || {},
          outVars: result?.outVars || {},
        });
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

    // 2. 获取编译产物路径
    const compiledPath = record.compiled_path;
    if (!compiledPath) {
      return {
        status: 400,
        body: { success: false, error: `Version ${versionId} has no compiled file` },
      };
    }

    // 3. 检查编译文件是否存在
    if (!fs.existsSync(compiledPath)) {
      return {
        status: 500,
        body: {
          success: false,
          error: `Compiled file not found at: ${compiledPath}. Please re-publish this version.`,
        },
      };
    }

    // 4. 读取源代码（带缓存）
    let sourceCode: string;
    try {
      sourceCode = loadSourceCode(compiledPath);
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

    // 5. 准备执行参数
    const options: any = {};
    if (body && body.env && typeof body.env === 'object') {
      options.env = body.env;
    }
    if (body && body.threadVars && typeof body.threadVars === 'object') {
      options.threadVars = body.threadVars;
    }
    if (body && body.threadOutVars && typeof body.threadOutVars === 'object') {
      options.threadOutVars = body.threadOutVars;
    }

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
