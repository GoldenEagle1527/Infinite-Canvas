/**
 * Vars 解析工具
 *
 * 从节点代码中自动扫描 vars.set / vars.get 调用
 * 以及 execute 节点的 inputMapping / outputMapping
 * 提取变量名和首次设置的默认值
 */

import type { FlowNode, VarDeclaration } from '@/types';

/**
 * 根据默认值表达式推断变量类型
 */
function inferTypeFromValue(valueExpr: string): VarDeclaration['type'] {
  if (!valueExpr) return 'unknown';
  
  const trimmed = valueExpr.trim();
  
  // 字符串类型：带引号的字符串
  if (/^["'`].*["'`]$/.test(trimmed)) {
    return 'string';
  }
  
  // 布尔类型
  if (trimmed === 'true' || trimmed === 'false') {
    return 'boolean';
  }
  
  // 数字类型：整数或小数
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return 'number';
  }
  
  // 数组类型
  if (trimmed.startsWith('[')) {
    return 'array';
  }
  
  // 对象类型
  if (trimmed.startsWith('{')) {
    return 'object';
  }
  
  // 其他表达式（如函数调用、变量引用等）
  return 'unknown';
}

/**
 * 移除代码中的注释
 * 复用自 jsFileParser.ts 的逻辑
 */
function removeComments(code: string): string {
  let result = '';
  let i = 0;
  let inString = false;
  let stringChar = '';

  while (i < code.length) {
    const char = code[i];

    if (inString) {
      result += char;
      if (char === '\\') {
        i++;
        if (i < code.length) result += code[i];
      } else if (char === stringChar) {
        inString = false;
      }
      i++;
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      inString = true;
      stringChar = char;
      result += char;
      i++;
      continue;
    }

    // 块注释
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

    // 行注释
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
 * 从节点代码中提取 vars.set 调用
 * 返回 Map<变量名, 默认值表达式>
 */
function extractVarsSet(code: string): Map<string, string> {
  const varsMap = new Map<string, string>();
  
  // 移除注释避免误匹配
  const cleanCode = removeComments(code);
  
  // 匹配 vars.set("key", value) 或 vars.set('key', value)
  // 支持多行，使用 [\s\S] 匹配包括换行符的任意字符
  const setRegex = /vars\.set\s*\(\s*(?:"|')([^"']+)(?:"|')\s*,\s*([\s\S]+?)\s*\)/g;
  
  let match;
  while ((match = setRegex.exec(cleanCode)) !== null) {
    const varName = match[1];
    const valueExpr = match[2].trim();
    
    // 只保留第一次 set 的值作为默认值
    if (!varsMap.has(varName)) {
      // 处理多行值：移除多余的换行和缩进
      const cleanValue = valueExpr.replace(/\s+/g, ' ').trim();
      varsMap.set(varName, cleanValue);
    }
  }
  
  return varsMap;
}

/**
 * 从节点代码中提取 vars.get 调用
 * 返回 Set<变量名>
 */
function extractVarsGet(code: string): Set<string> {
  const varsSet = new Set<string>();
  
  // 移除注释避免误匹配
  const cleanCode = removeComments(code);
  
  // 匹配 vars.get("key") 或 vars.get('key')
  const getRegex = /vars\.get\s*\(\s*(?:"|')([^"']+)(?:"|')\s*\)/g;
  
  let match;
  while ((match = getRegex.exec(cleanCode)) !== null) {
    const varName = match[1];
    varsSet.add(varName);
  }
  
  return varsSet;
}

/**
 * 从 execute 节点的 inputMapping 中提取 vars 引用
 * 返回 Set<变量名>
 */
function extractVarsFromInputMapping(node: FlowNode): Set<string> {
  const varsSet = new Set<string>();
  
  if (node.data.nodeType !== 'execute' || !node.data.executeConfig?.inputMapping) {
    return varsSet;
  }
  
  for (const mapping of node.data.executeConfig.inputMapping) {
    if (mapping.sourceType === 'vars' && mapping.sourceValue) {
      varsSet.add(mapping.sourceValue);
    }
  }
  
  return varsSet;
}

/**
 * 从 execute 节点的 outputMapping 中提取 vars 写入
 * 返回 Set<变量名>
 */
function extractVarsFromOutputMapping(node: FlowNode): Set<string> {
  const varsSet = new Set<string>();
  
  if (node.data.nodeType !== 'execute' || !node.data.executeConfig?.outputMapping) {
    return varsSet;
  }
  
  for (const mapping of node.data.executeConfig.outputMapping) {
    if (mapping.targetType === 'vars' && mapping.targetName) {
      varsSet.add(mapping.targetName);
    }
  }
  
  return varsSet;
}

/**
 * 从所有节点中扫描 vars 使用情况
 * 解析 vars.set / vars.get 调用和 execute 节点的映射
 * 返回去重合并后的 VarDeclaration 数组
 * 
 * @param nodes - 所有节点
 * @returns 解析出的变量声明数组
 */
export function scanVarsFromNodes(nodes: FlowNode[]): VarDeclaration[] {
  const allVarsWithDefault = new Map<string, string>(); // 变量名 -> 默认值
  const allVarsWithoutDefault = new Set<string>(); // 只有 get 或来自 mapping 的变量
  
  // 遍历所有节点
  for (const node of nodes) {
    // 1. 从普通节点代码中提取 vars.set
    if (node.data.code) {
      const varsSetMap = extractVarsSet(node.data.code);
      for (const [varName, defaultValue] of varsSetMap) {
        // 只保留第一次出现的 set 值
        if (!allVarsWithDefault.has(varName)) {
          allVarsWithDefault.set(varName, defaultValue);
        }
      }
      
      // 2. 从普通节点代码中提取 vars.get
      const varsGetSet = extractVarsGet(node.data.code);
      for (const varName of varsGetSet) {
        // 如果还没有 set 过，记录为无默认值的变量
        if (!allVarsWithDefault.has(varName)) {
          allVarsWithoutDefault.add(varName);
        }
      }
    }
    
    // 3. 从 execute 节点的 inputMapping 中提取 vars 读取
    const inputVars = extractVarsFromInputMapping(node);
    for (const varName of inputVars) {
      if (!allVarsWithDefault.has(varName)) {
        allVarsWithoutDefault.add(varName);
      }
    }
    
    // 4. 从 execute 节点的 outputMapping 中提取 vars 写入
    const outputVars = extractVarsFromOutputMapping(node);
    for (const varName of outputVars) {
      if (!allVarsWithDefault.has(varName)) {
        allVarsWithoutDefault.add(varName);
      }
    }
  }
  
  // 合并：有默认值的优先，无默认值的填充
  const result: VarDeclaration[] = [];
  
  // 先添加有默认值的变量
  for (const [varName, defaultValue] of allVarsWithDefault) {
    result.push({
      name: varName,
      defaultValue,
      type: inferTypeFromValue(defaultValue),
    });
  }
  
  // 再添加只有 get 或来自 mapping 的变量（无默认值）
  for (const varName of allVarsWithoutDefault) {
    if (!allVarsWithDefault.has(varName)) {
      result.push({
        name: varName,
        type: 'unknown',
      });
    }
  }
  
  // 按变量名排序
  result.sort((a, b) => a.name.localeCompare(b.name));
  
  return result;
}
