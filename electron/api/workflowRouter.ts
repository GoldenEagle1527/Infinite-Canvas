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
): Promise<{ threadVars: any; outVars: any }> {
  return new Promise((resolve, reject) => {
    // 创建独立的 console（不污染主进程 console）
    const sandboxConsole = {
      log: (..._args: any[]) => {},      // 静默（或可改为收集日志）
      warn: (..._args: any[]) => {},
      error: (..._args: any[]) => {},
      info: (..._args: any[]) => {},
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

    // 6. 在沙箱中执行工作流
    const result = await runInSandbox(sourceCode, compiledPath, options);

    const executionTime = Date.now() - startTime;

    return {
      status: 200,
      body: {
        success: true,
        result,
        executionTime,
      },
    };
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
 * 路由请求到对应的处理器
 */
export async function routeRequest(
  method: string,
  pathname: string,
  body: any,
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
    return handleRunWorkflow(versionId, body);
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
      ],
    },
  };
}
