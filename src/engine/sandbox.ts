/**
 * JS 代码沙箱执行器
 *
 * 使用 `new Function` 构造器在受限环境中执行用户编写的 JS 代码。
 * 提供 setGlobal / console 等 API 供用户代码调用。
 * 用户代码必须定义 main 函数，执行时调用 main 函数并从返回值提取输出变量。
 */

import { PORT_ENUM } from '@/utils/nodeUtils';

export interface SandboxResult {
  /** 从 main 函数返回值中提取的输出变量 */
  outputs: Record<string, any>;
  /** 沙箱内 console.log / warn / error 产生的日志 */
  logs: string[];
  /** 用户通过 setGlobal(name, value) 更新的全局变量 */
  globalUpdates: Record<string, any>;
}

/**
 * 在沙箱中执行 JS 代码
 *
 * @param code - 用户编写的 JS 代码（必须包含 main 函数定义）
 * @param inputVars - 输入变量（已解析的值），key 为变量名
 * @param globalVars - 当前全局变量快照
 * @param onLog - 可选的实时日志回调函数
 * @param extraSandboxVars - 可选的额外沙箱变量（保留以供扩展，现已内置 Port 枚举）
 * @returns 执行结果，包含 outputs / logs / globalUpdates
 * @throws 当用户代码执行出错或未定义 main 函数时抛出异常
 */
export async function executeInSandbox(
  code: string,
  inputVars: Record<string, any>,
  globalVars: Record<string, any>,
  onLog?: (message: string) => void,
  extraSandboxVars?: Record<string, any>,
): Promise<SandboxResult> {
  const logs: string[] = [];
  let outputs: Record<string, any> = {};
  const globalUpdates: Record<string, any> = {};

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

  // setGlobal —— 用户在代码中更新全局变量
  const setGlobal = (name: string, value: any) => {
    globalUpdates[name] = value;
  };

  // 只读的 globals 代理（浅拷贝，防止用户直接修改原对象）
  // 添加友好的错误提示，捕获常见的误用模式
  const globalsProxy = new Proxy({ ...globalVars }, {
    get(target, prop) {
      if (prop === 'setGlobal') {
        throw new Error(
          '❌ 使用错误: globals.setGlobal 不存在\n' +
          '✅ 正确用法: setGlobal("变量名", 值)\n' +
          '   例如: setGlobal("i", globals.i + 1)\n' +
          '   说明: globals 对象是只读的，用于访问全局变量；setGlobal 是独立函数，用于更新全局变量'
        );
      }
      return target[prop as keyof typeof target];
    }
  });

  try {
    // 构建包装函数 —— 执行用户代码并返回 main 函数引用
    // Port 枚举始终注入，额外的沙箱变量可选
    const extraVarNames = Object.keys(extraSandboxVars || {});
    const extraVarValues = Object.values(extraSandboxVars || {});
    
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const wrapperFn = new Function(
      'console',
      'setGlobal',
      'globals',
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

    // 获取 main 函数引用 - Port 枚举始终传入
    const mainFn = wrapperFn(sandboxConsole, setGlobal, globalsProxy, PORT_ENUM, ...extraVarValues);

    // 调用 main 函数，按顺序传入输入变量值
    const paramValues = Object.values(inputVars);
    const result = await mainFn(...paramValues);

    // 从返回值提取输出变量
    if (result !== undefined && result !== null && typeof result === 'object') {
      // 返回对象作为输出
      outputs = { ...result };
    } else if (result !== undefined && result !== null) {
      // 非对象返回值，包装为 { result: value }
      outputs = { result: result };
    } else {
      // 无返回值
      outputs = {};
    }
  } catch (error) {
    // 重新抛出异常，保持原始错误信息
    throw error;
  }

  return { outputs, logs, globalUpdates };
}
