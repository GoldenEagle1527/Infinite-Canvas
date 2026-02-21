import type { VariableType, GlobalVariable } from '@/types';

/**
 * 参数信息
 */
export interface ParameterInfo {
  name: string;           // 参数名
  type: VariableType;     // 推断的类型
  defaultValue?: string;  // 默认值字符串
  hasDefault: boolean;    // 是否有默认值
}

/**
 * 函数签名信息
 */
export interface FunctionSignature {
  parameters: ParameterInfo[];  // 参数信息列表
  isValid: boolean;             // 是否有效的main函数
  error?: string;               // 解析错误信息
}

/**
 * 移除代码中的注释
 */
function removeComments(code: string): string {
  // 逐字符扫描，正确处理字符串内的 // 和 /*
  let result = '';
  let i = 0;
  let inString = false;
  let stringChar = '';

  while (i < code.length) {
    const char = code[i];

    if (inString) {
      result += char;
      if (char === '\\') {
        // 转义字符，跳过下一个字符
        i++;
        if (i < code.length) result += code[i];
      } else if (char === stringChar) {
        inString = false;
      }
      i++;
      continue;
    }

    // 检测字符串开始
    if (char === '"' || char === "'" || char === '`') {
      inString = true;
      stringChar = char;
      result += char;
      i++;
      continue;
    }

    // 检测多行注释 /*
    if (char === '/' && i + 1 < code.length && code[i + 1] === '*') {
      i += 2;
      while (i < code.length) {
        if (code[i] === '*' && i + 1 < code.length && code[i + 1] === '/') {
          i += 2;
          break;
        }
        i++;
      }
      continue;
    }

    // 检测单行注释 //
    if (char === '/' && i + 1 < code.length && code[i + 1] === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') {
        i++;
      }
      continue;
    }

    result += char;
    i++;
  }

  return result;
}

/**
 * 根据默认值推断变量类型
 * @param defaultValue - 默认值字符串
 * @returns 推断的变量类型
 */
export function inferTypeFromDefault(defaultValue: string): VariableType {
  const trimmed = defaultValue.trim();
  
  // 布尔字面量
  if (trimmed === 'true' || trimmed === 'false') {
    return 'boolean';
  }
  
  // 数字字面量 (包括整数、浮点数、科学计数法、负数)
  if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(trimmed)) {
    return 'number';
  }
  
  // 字符串字面量 (单引号、双引号、模板字符串)
  if (/^["'`].*["'`]$/.test(trimmed)) {
    return 'string';
  }
  
  // 数组字面量
  if (/^\[.*\]$/.test(trimmed)) {
    return 'array';
  }
  
  // 对象字面量
  if (/^\{.*\}$/.test(trimmed)) {
    return 'object';
  }
  
  // 默认为 string 类型
  return 'string';
}

/**
 * 解析main函数签名
 * @param code - JavaScript代码字符串
 * @returns 函数签名信息
 */
export function parseMainFunction(code: string): FunctionSignature {
  try {
    // 移除注释
    const cleanCode = removeComments(code);
    
    // 匹配多种main函数声明方式
    const patterns = [
      // function main(a, b = 1) { ... }
      /function\s+main\s*\(([^)]*)\)/,
      // const main = function(a, b = 1) { ... }
      /const\s+main\s*=\s*function\s*\(([^)]*)\)/,
      // const main = (a, b = 1) => { ... }
      /const\s+main\s*=\s*\(([^)]*)\)\s*=>/,
      // const main = a => { ... } (单参数箭头函数)
      /const\s+main\s*=\s*(\w+)\s*=>/,
    ];
    
    let match: RegExpMatchArray | null = null;
    let paramString = '';
    
    for (const pattern of patterns) {
      match = cleanCode.match(pattern);
      if (match) {
        paramString = match[1];
        break;
      }
    }
    
    if (!match) {
      return {
        parameters: [],
        isValid: false,
        error: '未找到有效的main函数声明',
      };
    }
    
    // 解析参数列表
    const parameters: ParameterInfo[] = [];
    
    if (paramString.trim()) {
      // 分割参数 (处理默认值中可能包含逗号的情况)
      const params = splitParameters(paramString);
      
      for (const param of params) {
        const trimmedParam = param.trim();
        if (!trimmedParam) continue;
        
        // 检查是否有默认值
        const equalIndex = trimmedParam.indexOf('=');
        
        if (equalIndex > 0) {
          // 有默认值
          const name = trimmedParam.substring(0, equalIndex).trim();
          const defaultValue = trimmedParam.substring(equalIndex + 1).trim();
          const type = inferTypeFromDefault(defaultValue);
          
          parameters.push({
            name,
            type,
            defaultValue,
            hasDefault: true,
          });
        } else {
          // 无默认值，默认为 string 类型
          parameters.push({
            name: trimmedParam,
            type: 'string',
            hasDefault: false,
          });
        }
      }
    }
    
    return {
      parameters,
      isValid: true,
    };
  } catch (error) {
    return {
      parameters: [],
      isValid: false,
      error: error instanceof Error ? error.message : '解析错误',
    };
  }
}

/**
 * 智能分割参数字符串 (处理默认值中的逗号)
 */
function splitParameters(paramString: string): string[] {
  const params: string[] = [];
  let currentParam = '';
  let depth = 0; // 跟踪括号、方括号、花括号的嵌套深度
  let inString = false;
  let stringChar = '';
  
  for (let i = 0; i < paramString.length; i++) {
    const char = paramString[i];
    
    // 处理字符串
    // 处理字符串，增加对转义引号的处理
    if ((char === '"' || char === "'" || char === '`')) {
      if (!inString) {
        inString = true;
        stringChar = char;
      } else if (char === stringChar) {
        // 只有当引号未被转义时才关闭字符串
        let backslashCount = 0;
        for (let j = i - 1; j >= 0 && paramString[j] === '\\'; j--) {
          backslashCount++;
        }
        if (backslashCount % 2 === 0) {
          inString = false;
        }
      }
    }
    
    // 在字符串内部，直接添加字符
    if (inString) {
      currentParam += char;
      continue;
    }
    
    // 跟踪嵌套深度
    if (char === '(' || char === '[' || char === '{') {
      depth++;
    } else if (char === ')' || char === ']' || char === '}') {
      depth--;
    }
    
    // 只在顶层且不在字符串中时，逗号才是参数分隔符
    if (char === ',' && depth === 0) {
      params.push(currentParam);
      currentParam = '';
    } else {
      currentParam += char;
    }
  }
  
  // 添加最后一个参数
  if (currentParam.trim()) {
    params.push(currentParam);
  }
  
  return params;
}

/**
 * 返回值键的类型信息
 */
export interface ReturnKeyInfo {
  name: string;           // 键名
  type: VariableType;     // 推断的类型
}

/**
 * 从值表达式推断类型，支持 env.xxx、vars.xxx 引用和函数参数引用
 * @param valueExpr - 值表达式字符串
 * @param environmentVariables - 环境变量列表，用于从 env.xxx 推断类型
 * @param parameters - 函数参数列表，用于从参数引用推断类型
 */
function inferTypeFromValueExpr(
  valueExpr: string,
  environmentVariables: GlobalVariable[],
  parameters?: ParameterInfo[],
): VariableType {
  const trimmed = valueExpr.trim();

  // env.xxx 引用 → 查找环境变量的类型
  const envMatch = trimmed.match(/^env\.([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
  if (envMatch) {
    const gv = environmentVariables.find((v) => v.name === envMatch[1]);
    if (gv) return gv.type;
  }

  // threadVars.xxx 引用 → 线程变量（类型无法静态推断，默认 string）
  const varsMatch = trimmed.match(/^threadVars\.([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
  if (varsMatch) {
    return 'string';
  }

  // 函数参数引用 → 查找参数的类型
  if (parameters && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(trimmed)) {
    const param = parameters.find((p) => p.name === trimmed);
    if (param) return param.type;
  }

  // 复用已有的字面量推断
  return inferTypeFromDefault(trimmed);
}

/**
 * 从代码中解析main函数return语句的对象键（带类型推断）
 * @param code - JavaScript代码
 * @param environmentVariables - 可选，环境变量列表，用于推断 env.xxx 引用的类型
 * @param parameters - 可选，函数参数列表，用于推断参数变量引用的类型
 * @returns 返回对象的键名和推断类型列表
 */
export function parseReturnKeys(code: string, environmentVariables?: GlobalVariable[], parameters?: ParameterInfo[]): ReturnKeyInfo[] {
  // 移除注释
  const cleanCode = removeComments(code);
  
  // 匹配return { ... } 语句中的键
  // 策略: 找到main函数体内的return语句,提取对象的键
  // 简单策略: 匹配 return { key1: ..., key2: ... } 中的键名
  
  const returnMatch = cleanCode.match(/return\s*\{([^}]*)\}/);
  if (!returnMatch) return [];
  
  const body = returnMatch[1];
  const results: ReturnKeyInfo[] = [];
  const gvList = environmentVariables ?? [];
  
  // 匹配 key: value 或简写 key 的模式
  // 支持: { key1: value1, key2: value2 }
  // 也支持简写: { key1, key2 }
  const kvPattern = /(?:^|,)\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?::([^,}]+))?/g;
  let match;
  while ((match = kvPattern.exec(body)) !== null) {
    const keyName = match[1];
    const valueExpr = match[2]?.trim();

    let type: VariableType = 'string';
    if (valueExpr) {
      // 有显式值表达式，推断类型（同时考虑全局变量和函数参数）
      type = inferTypeFromValueExpr(valueExpr, gvList, parameters);
    } else {
      // 简写形式 { key }，尝试从函数参数推断类型
      if (parameters) {
        const param = parameters.find((p) => p.name === keyName);
        if (param) type = param.type;
      }
    }

    results.push({ name: keyName, type });
  }
  
  return results;
}

/**
 * 生成默认的main函数模板代码
 */
export function generateMainFunctionTemplate(): string {
  return `async function main(input1 = "", input2 = 0) {
  // 在这里编写您的代码
  
  // 访问环境变量(只读): env.variableName
  // 访问线程变量: threadVars.variableName
  // 更新线程变量: setVar('name', value)
  // 输出日志: console.log('message')
  
  // 支持异步操作，例如:
  // await new Promise(resolve => setTimeout(resolve, 1000));
  
  // 动态端口路由：
  // 1. 在 __ports__ 中声明可用的动态端口（可选，主出口 'default' 始终存在）
  // 2. 通过 __port__ 字段指定输出端口
  // 示例：
  // return {
  //   output1: 'result',
  //   __port__: 'success',  // 路由到 success 端口
  //   __ports__: [
  //     { id: 'success', label: '成功' },
  //     { id: 'fail', label: '失败' }
  //   ]
  // };
  
  return {
    output1: 'result',
    output2: 42
  };
}`;
}

/**
 * 生成端口路由模板代码（用于条件分支路由）
 */
export function generatePortRoutingTemplate(): string {
  return `async function main(condition = true) {
  // 动态端口条件路由示例
  // 1. 声明动态端口（可选，主出口 'default' 始终存在）
  // 2. 根据条件返回不同的 __port__ 值

  if (condition) {
    return {
      __port__: 'success',
      result: true,
      message: '条件为真',
      __ports__: [
        { id: 'success', label: '成功路径' },
        { id: 'fail', label: '失败路径' }
      ]
    };
  } else {
    return {
      __port__: 'fail',
      result: false,
      message: '条件为假',
      __ports__: [
        { id: 'success', label: '成功路径' },
        { id: 'fail', label: '失败路径' }
      ]
    };
  }
}`;
}

/**
 * 生成睡眠模板代码（用于延迟执行）
 */
export function generateSleepTemplate(): string {
  return `async function main(duration = 3000) {
  // 睡眠指定的毫秒数
  // duration: 睡眠时长，单位是毫秒，默认3000ms（3秒）
  
  console.log(\`开始睡眠 \${duration}ms...\`);
  
  await new Promise(resolve => setTimeout(resolve, duration));
  
  console.log(\`睡眠结束，已等待 \${duration}ms\`);
  
  return {
    duration: duration,
    message: \`已睡眠 \${duration}ms\`
  };
}`;
}

/**
 * 生成计数循环模板代码（For Loop）
 * 包含 loop（循环体）和 done（结束循环）两个输出端口
 */
export function generateForLoopTemplate(): string {
  return `async function main(start = 0, end = 10, step = 1) {
  // 计数循环：通过 threadVars 追踪当前迭代位置
  // start: 起始值, end: 结束值, step: 步长
  
  const current = threadVars.loopIndex ?? start;
  
  if (current < end) {
    // 更新循环计数器
    setVar('loopIndex', current + step);
    
    return {
      index: current,
      __port__: 'loop',
      __ports__: [
        { id: 'loop', label: '循环体' },
        { id: 'done', label: '结束循环' }
      ]
    };
  } else {
    // 循环结束，重置计数器
    setVar('loopIndex', start);
    
    return {
      totalIterations: Math.ceil((end - start) / step),
      __port__: 'done',
      __ports__: [
        { id: 'loop', label: '循环体' },
        { id: 'done', label: '结束循环' }
      ]
    };
  }
}`;
}

/**
 * 生成条件循环模板代码（While Loop）
 * 包含 loop（循环体）和 done（结束循环）两个输出端口
 */
export function generateWhileLoopTemplate(): string {
  return `async function main(maxIterations = 100) {
  // 条件循环：通过 threadVars 追踪循环状态
  // maxIterations: 最大迭代次数，防止无限循环
  
  const iteration = threadVars.whileIteration ?? 0;
  const shouldContinue = true; // 修改此条件来控制循环
  
  if (shouldContinue && iteration < maxIterations) {
    // 更新迭代计数器
    setVar('whileIteration', iteration + 1);
    
    return {
      iteration: iteration,
      __port__: 'loop',
      __ports__: [
        { id: 'loop', label: '循环体' },
        { id: 'done', label: '结束循环' }
      ]
    };
  } else {
    // 循环结束，重置计数器
    setVar('whileIteration', 0);
    
    return {
      totalIterations: iteration,
      reason: iteration >= maxIterations ? '达到最大迭代次数' : '条件不满足',
      __port__: 'done',
      __ports__: [
        { id: 'loop', label: '循环体' },
        { id: 'done', label: '结束循环' }
      ]
    };
  }
}`;
}

/**
 * 从代码中解析动态端口声明
 *
 * 解析 return 语句中的 __ports__ 字段，格式如：
 * return {
 *   output1: 'value',
 *   __ports__: [
 *     { id: 'success', label: '成功' },
 *     { id: 'fail', label: '失败' }
 *   ]
 * };
 *
 * @param code - JavaScript 代码
 * @returns 动态端口数组
 */
export function parseDynamicPorts(code: string): Array<{ id: string; label?: string }> {
  if (!code || !code.trim()) {
    return [];
  }

  try {
    // 移除注释
    const cleanCode = removeComments(code);
    
    // 提取所有完整的 return 语句（使用括号匹配处理嵌套）
    const returnStatements = extractReturnStatements(cleanCode);
    const allPorts = new Map<string, { id: string; label?: string }>();
    
    // 遍历每个 return 语句，提取 __ports__ 定义
    for (const stmt of returnStatements) {
      // 匹配 __ports__: [...] 字段
      const portsMatch = stmt.match(/__ports__\s*:\s*\[([^\]]*(?:\[[^\]]*\][^\]]*)*)\]/s);
      if (!portsMatch) {
        continue;
      }
      
      const portsArrayContent = portsMatch[1];
      
      // 解析端口对象数组
      // 简单策略：匹配 { id: 'xxx', label: 'yyy' } 格式
      const portObjectRegex = /\{([^}]*)\}/g;
      let match;
      
      while ((match = portObjectRegex.exec(portsArrayContent)) !== null) {
        const objContent = match[1];
        
        // 提取 id 字段
        const idMatch = objContent.match(/id\s*:\s*['"]([^'"]+)['"]/);
        if (!idMatch) continue;
        
        const id = idMatch[1];
        
        // 提取 label 字段（可选）
        const labelMatch = objContent.match(/label\s*:\s*['"]([^'"]+)['"]/);
        const label = labelMatch ? labelMatch[1] : undefined;
        
        // 使用 Map 去重，同一个 id 只保留第一次出现的定义
        if (!allPorts.has(id)) {
          allPorts.set(id, { id, label });
        }
      }
    }
    
    return Array.from(allPorts.values());
  } catch (error) {
    console.error('解析动态端口失败:', error);
    return [];
  }
}

/**
 * 从代码中提取所有完整的 return 语句
 * 使用括号匹配来处理嵌套的对象和数组
 */
function extractReturnStatements(code: string): string[] {
  const results: string[] = [];
  let i = 0;
  
  while (i < code.length) {
    // 查找 "return "
    const returnIdx = code.indexOf('return', i);
    if (returnIdx === -1) break;
    
    // 确保 return 是一个完整的关键字（前后是空白或特殊字符）
    const beforeChar = returnIdx > 0 ? code[returnIdx - 1] : ' ';
    const afterIdx = returnIdx + 6; // "return".length
    const afterChar = afterIdx < code.length ? code[afterIdx] : ' ';
    
    if (!/[\s;{}()]/.test(beforeChar) || !/[\s;{}()]/.test(afterChar)) {
      i = returnIdx + 6;
      continue;
    }
    
    // 找到 return 后面的 {
    let braceIdx = afterIdx;
    while (braceIdx < code.length && /\s/.test(code[braceIdx])) {
      braceIdx++;
    }
    
    if (braceIdx >= code.length || code[braceIdx] !== '{') {
      i = returnIdx + 6;
      continue;
    }
    
    // 使用括号计数器找到匹配的 }
    let depth = 1;
    let j = braceIdx + 1;
    let inString = false;
    let stringChar = '';
    
    while (j < code.length && depth > 0) {
      const char = code[j];
      
      if (inString) {
        if (char === '\\') {
          j += 2; // 跳过转义字符
          continue;
        }
        if (char === stringChar) {
          inString = false;
        }
      } else {
        if (char === '"' || char === "'" || char === '`') {
          inString = true;
          stringChar = char;
        } else if (char === '{') {
          depth++;
        } else if (char === '}') {
          depth--;
        }
      }
      j++;
    }
    
    if (depth === 0) {
      // 提取完整的 return 语句
      const returnStatement = code.substring(returnIdx, j);
      results.push(returnStatement);
    }
    
    i = j;
  }
  
  return results;
}
