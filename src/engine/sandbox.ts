/**
 * @deprecated 此文件已废弃。沙箱执行已迁移到 Electron 主进程的 vm 模块。
 * 请参考 electron/worker/nodeWorker.ts
 * 保留此文件仅作为参考。
 *
 * JS 代码沙箱执行器
 *
 * 使用 `new Function` 构造器在受限环境中执行用户编写的 JS 代码。
 * 提供 env(只读环境变量) / vars+setVar(线程变量) / console 等 API 供用户代码调用。
 * 用户代码必须定义 main 函数，执行时调用 main 函数并从返回值提取输出变量。
 */

import { PORT_ENUM } from '@/utils/nodeUtils';

export interface SandboxResult {
  /** 从 main 函数返回值中提取的输出变量 */
  outputs: Record<string, any>;
  /** 沙箱内 console.log / warn / error 产生的日志 */
  logs: string[];
  /** 用户通过 setVar(name, value) 更新的线程变量 */
  varUpdates: Record<string, any>;
}

/**
 * 在沙箱中执行 JS 代码
 *
 * @param code - 用户编写的 JS 代码（必须包含 main 函数定义）
 * @param inputVars - 输入变量（已解析的值），key 为变量名
 * @param envVars - 环境变量快照（只读）
 * @param threadVars - 线程变量快照（可通过 setVar 修改）
 * @param onLog - 可选的实时日志回调函数
 * @param extraSandboxVars - 可选的额外沙箱变量
 * @returns 执行结果，包含 outputs / logs / varUpdates
 * @throws 当用户代码执行出错或未定义 main 函数时抛出异常
 */
export async function executeInSandbox(
  code: string,
  inputVars: Record<string, any>,
  envVars: Record<string, any>,
  threadVars: Record<string, any>,
  onLog?: (message: string) => void,
  extraSandboxVars?: Record<string, any>,
): Promise<SandboxResult> {
  const logs: string[] = [];
  let outputs: Record<string, any> = {};
  const varUpdates: Record<string, any> = {};

  // 受限的 console 对象
  const sandboxConsole = {
    log: (...args: any[]) => {
      const message = args.map(String).join(' ');
      logs.push(message);
      onLog?.(message);
    },
    warn: (...args: any[]) => {
      const message = '[WARN] ' + args.map(String).join(' ');
      logs.push(message);
      onLog?.(message);
    },
    error: (...args: any[]) => {
      const message = '[ERROR] ' + args.map(String).join(' ');
      logs.push(message);
      onLog?.(message);
    },
    info: (...args: any[]) => {
      const message = '[INFO] ' + args.map(String).join(' ');
      logs.push(message);
      onLog?.(message);
    },
  };

  // env —— 只读环境变量（冻结对象）
  const envProxy = Object.freeze({ ...envVars });

  // threadVars —— 线程变量的可读代理（浅拷贝）
  const threadVarsSnapshot = { ...threadVars };
  const threadVarsProxy = new Proxy(threadVarsSnapshot, {
    get(target, prop) {
      if (prop === 'setVar') {
        throw new Error(
          '❌ 使用错误: threadVars.setVar 不存在\n' +
          '✅ 正确用法: setVar("变量名", 值)\n' +
          '   例如: setVar("counter", threadVars.counter + 1)\n' +
          '   说明: threadVars 对象用于读取线程变量；setVar 是独立函数，用于更新线程变量'
        );
      }
      return target[prop as keyof typeof target];
    },
    set(_target, prop, _value) {
      throw new Error(
        `❌ 不能直接赋值 threadVars.${String(prop)}\n` +
        `✅ 正确用法: setVar("${String(prop)}", 值)`
      );
    },
  });

  // setVar —— 用户在代码中更新线程变量
  const setVar = (name: string, value: any) => {
    threadVarsSnapshot[name] = value;  // 更新本地快照（同一次执行内后续读取能看到新值）
    varUpdates[name] = value;
  };

  try {
    // 构建包装函数
    const extraVarNames = Object.keys(extraSandboxVars || {});
    const extraVarValues = Object.values(extraSandboxVars || {});
    
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const wrapperFn = new Function(
      'console',
      'env',
      'threadVars',
      'setVar',
      'Port',
      ...extraVarNames,
      `
      ${code}
      
      if (typeof main !== 'function') {
        throw new Error('代码中必须定义 main 函数');
      }
      
      return main;
      `,
    );

    // 获取 main 函数引用
    const mainFn = wrapperFn(sandboxConsole, envProxy, threadVarsProxy, setVar, PORT_ENUM, ...extraVarValues);

    // 调用 main 函数，按顺序传入输入变量值
    const paramValues = Object.values(inputVars);
    const result = await mainFn(...paramValues);

    // 从返回值提取输出变量
    if (result !== undefined && result !== null && typeof result === 'object') {
      outputs = { ...result };
    } else if (result !== undefined && result !== null) {
      outputs = { result: result };
    } else {
      outputs = {};
    }
  } catch (error) {
    throw error;
  }

  return { outputs, logs, varUpdates };
}
