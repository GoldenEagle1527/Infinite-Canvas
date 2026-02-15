/**
 * JS 代码沙箱执行器
 *
 * 使用 `new Function` 构造器在受限环境中执行用户编写的 JS 代码。
 * 提供 setOutput / setGlobal / console 等 API 供用户代码调用。
 */

export interface SandboxResult {
  /** 用户通过 setOutput(name, value) 设置的输出变量 */
  outputs: Record<string, any>;
  /** 沙箱内 console.log / warn / error 产生的日志 */
  logs: string[];
  /** 用户通过 setGlobal(name, value) 更新的全局变量 */
  globalUpdates: Record<string, any>;
}

/**
 * 在沙箱中执行 JS 代码
 *
 * @param code - 用户编写的 JS 代码
 * @param inputVars - 输入变量（已解析的值），key 为变量名
 * @param globalVars - 当前全局变量快照
 * @returns 执行结果，包含 outputs / logs / globalUpdates
 * @throws 当用户代码执行出错时抛出原始异常
 */
export function executeInSandbox(
  code: string,
  inputVars: Record<string, any>,
  globalVars: Record<string, any>,
): SandboxResult {
  const logs: string[] = [];
  const outputs: Record<string, any> = {};
  const globalUpdates: Record<string, any> = {};

  // 提取输入变量的 key / value 数组，保持顺序一致
  const paramNames = Object.keys(inputVars);
  const paramValues = Object.values(inputVars);

  // 构建沙箱函数 —— 通过参数注入所有 API
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fn = new Function(
    ...paramNames,
    'console',
    'setOutput',
    'setGlobal',
    'globals',
    code,
  );

  // 受限的 console 对象
  const sandboxConsole = {
    log: (...args: any[]) => logs.push(args.map(String).join(' ')),
    warn: (...args: any[]) => logs.push('[WARN] ' + args.map(String).join(' ')),
    error: (...args: any[]) => logs.push('[ERROR] ' + args.map(String).join(' ')),
    info: (...args: any[]) => logs.push('[INFO] ' + args.map(String).join(' ')),
  };

  // setOutput —— 用户在代码中设置输出变量
  const setOutput = (name: string, value: any) => {
    outputs[name] = value;
  };

  // setGlobal —— 用户在代码中更新全局变量
  const setGlobal = (name: string, value: any) => {
    globalUpdates[name] = value;
  };

  // 只读的 globals 代理（浅拷贝，防止用户直接修改原对象）
  const globalsProxy = { ...globalVars };

  // 执行用户代码
  fn(
    ...paramValues,
    sandboxConsole,
    setOutput,
    setGlobal,
    globalsProxy,
  );

  return { outputs, logs, globalUpdates };
}
