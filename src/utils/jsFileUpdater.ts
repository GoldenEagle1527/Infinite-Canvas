import type { ParsedNode, ParsedEdge, ParsedVar } from './jsFileParser';
import { parseJsFile } from './jsFileParser';
import { generateMainFunction } from './mainGenerator';
import { generateRuntimeTemplate } from './runtimeTemplate';

// ═══════════════════════════════════════════════════════════════════
// 辅助函数
// ═══════════════════════════════════════════════════════════════════

/**
 * 生成 vars Map 声明代码
 */
function generateVarsDeclaration(vars: ParsedVar[]): string {
  if (vars.length === 0) {
    return 'const vars = new Map([]);';
  }

  const entries = vars.map(v => {
    const value = JSON.stringify(v.value);
    return `  ["${v.key}", ${value}]`;
  }).join(',\n');

  return `const vars = new Map([\n${entries}\n]);`;
}

/**
 * 生成节点函数代码（含 JSDoc）
 */
function generateNodeFunction(node: ParsedNode): string {
  const { id, label, nodeType, position, code, dynamicPorts } = node;
  const posStr = `${Math.round(position.x)} ${Math.round(position.y)}`;
  
  let jsdoc = `/**\n * @node ${label}\n * @type ${nodeType}\n * @position ${posStr}\n */\n`;
  
  if (nodeType === 'event-start') {
    return `${jsdoc}function ${id}() {}`;
  }
  
  // normal 或其他类型节点
  let functionCode = code || `  // 在这里编写代码\n  // 读取变量: vars.get("key")\n  // 写入变量: vars.set("key", value)`;
  
  // 检查代码中是否已经包含 __ports__ 定义
  const hasPortsDefinition = /__ports__\s*=/.test(functionCode);
  
  // 如果代码中没有 __ports__ 定义，但节点有 dynamicPorts，则自动添加
  if (!hasPortsDefinition && dynamicPorts && dynamicPorts.length > 0) {
    const portsArray = dynamicPorts.map(port => {
      if (port.label) {
        return `{ id: "${port.id}", label: "${port.label}" }`;
      }
      return `"${port.id}"`;
    }).join(', ');
    
    const portsDefinition = `  const __ports__ = [${portsArray}];\n`;
    
    // 在函数体开头添加 __ports__ 定义
    functionCode = portsDefinition + '\n' + functionCode;
  }
  
  return `${jsdoc}async function ${id}() {\n${functionCode}\n}`;
}

/**
 * 查找函数的结束位置（通过花括号匹配）
 */
function findFunctionEnd(content: string, startPos: number): number {
  let depth = 0;
  let inString = false;
  let stringChar = '';
  let inComment = false;
  let inLineComment = false;
  
  for (let i = startPos; i < content.length; i++) {
    const char = content[i];
    const nextChar = content[i + 1];
    
    // 处理行注释
    if (!inString && !inComment && char === '/' && nextChar === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    
    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
      }
      continue;
    }
    
    // 处理块注释
    if (!inString && !inLineComment && char === '/' && nextChar === '*') {
      inComment = true;
      i++;
      continue;
    }
    
    if (inComment) {
      if (char === '*' && nextChar === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    
    // 处理字符串
    if (!inComment && !inLineComment) {
      if ((char === '"' || char === "'" || char === '`') && content[i - 1] !== '\\') {
        if (!inString) {
          inString = true;
          stringChar = char;
        } else if (char === stringChar) {
          inString = false;
          stringChar = '';
        }
      }
    }
    
    // 处理花括号
    if (!inString && !inComment && !inLineComment) {
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0) {
          return i + 1;
        }
      }
    }
  }
  
  return -1;
}

/**
 * 查找指定节点函数的完整代码块（含 JSDoc）
 */
function findNodeFunctionBlock(content: string, nodeId: string): { start: number; end: number } | null {
  // 查找函数声明
  const functionRegex = new RegExp(`(async\\s+)?function\\s+${nodeId}\\s*\\(`, 'g');
  const match = functionRegex.exec(content);
  
  if (!match) {
    return null;
  }
  
  const functionStart = match.index;
  
  // 向前查找 JSDoc 注释（仅匹配紧挨着函数声明前的单个 JSDoc 块）
  let jsdocStart = functionStart;
  const beforeFunction = content.substring(0, functionStart);
  const jsdocMatch = beforeFunction.match(/\/\*\*(?:[^*]|\*(?!\/))*\*\/\s*$/);
  
  if (jsdocMatch) {
    jsdocStart = functionStart - jsdocMatch[0].length;
  }
  
  // 查找函数体开始的花括号
  const bodyStart = content.indexOf('{', functionStart);
  if (bodyStart === -1) {
    return null;
  }
  
  // 查找函数结束位置
  const functionEnd = findFunctionEnd(content, bodyStart);
  if (functionEnd === -1) {
    return null;
  }
  
  return { start: jsdocStart, end: functionEnd };
}

/**
 * 更新节点 JSDoc 中的某个标记
 */
function updateJSDocTag(content: string, nodeId: string, tagName: string, newValue: string): string {
  const block = findNodeFunctionBlock(content, nodeId);
  if (!block) {
    return content;
  }
  
  const functionBlock = content.substring(block.start, block.end);
  const tagRegex = new RegExp(`(@${tagName}\\s+)([^\\n]*)`);
  const updatedBlock = functionBlock.replace(tagRegex, `$1${newValue}`);
  
  return content.substring(0, block.start) + updatedBlock + content.substring(block.end);
}

// ═══════════════════════════════════════════════════════════════════
// 主要导出函数
// ═══════════════════════════════════════════════════════════════════

/**
 * 从画布状态生成完整的 JS 文件内容
 * 用于创建新项目或从画布状态完整重建文件
 */
export function generateFullJsFile(
  nodes: ParsedNode[],
  edges: ParsedEdge[],
  vars: ParsedVar[]
): string {
  const shebang = '#!/usr/bin/env node';
  const useStrict = '"use strict";';
  
  const separator = '═'.repeat(67);
  
  // 区域1: 变量池
  const varsSection = [
    `// ${separator}`,
    '// 变量池',
    `// ${separator}`,
    '',
    generateVarsDeclaration(vars),
    ''
  ].join('\n');
  
  // 区域2: 运行时 API
  const runtimeSection = [
    `// ${separator}`,
    '// 运行时 API',
    `// ${separator}`,
    '',
    generateRuntimeTemplate(),
    ''
  ].join('\n');
  
  // 区域3: 节点函数定义
  const nodeFunctions = nodes.map(node => generateNodeFunction(node)).join('\n\n');
  const nodesSection = [
    `// ${separator}`,
    '// 节点函数定义',
    `// ${separator}`,
    '',
    nodeFunctions,
    ''
  ].join('\n');
  
  // 区域4: __main__ 调度函数
  const mainFunction = generateMainFunction(nodes, edges);
  const mainSection = [
    `// ${separator}`,
    '// __main__ 调度函数',
    `// ${separator}`,
    '',
    mainFunction,
    ''
  ].join('\n');
  
  // 区域5: 自动执行 & 模块导出
  const footerSection = [
    `// ${separator}`,
    '// 自动执行 & 模块导出',
    `// ${separator}`,
    '',
    'if (require.main === module) {',
    '  __main__().then(() => {',
    '    console.log("✅ 流程执行完成");',
    '  }).catch((err) => {',
    '    console.error("❌ 流程执行失败:", err.message);',
    '    process.exit(1);',
    '  });',
    '}',
    '',
    'module.exports = { __main__, vars };',
    ''
  ].join('\n');
  
  return [
    shebang,
    useStrict,
    '',
    varsSection,
    runtimeSection,
    nodesSection,
    mainSection,
    footerSection
  ].join('\n');
}

/**
 * 在 JS 文件中添加一个新的节点函数
 * 在区域3的末尾（__main__ 之前）插入新函数
 * 然后重新生成 __main__
 */
export function addNodeFunction(
  jsContent: string,
  node: ParsedNode,
  currentEdges: ParsedEdge[]
): string {
  // 如果 JS 内容为空或无效，生成完整的文件
  if (!jsContent || jsContent.trim() === '') {
    return generateFullJsFile([node], currentEdges, []);
  }
  
  // 查找 __main__ 调度函数区域标记
  const separator = '═'.repeat(67);
  const mainMarker = jsContent.indexOf(`// ${separator}\n// __main__ 调度函数`);
  
  if (mainMarker === -1) {
    // 如果找不到标记，可能是旧格式或损坏的文件，重新生成
    const parsed = parseJsFile(jsContent);
    return generateFullJsFile([...parsed.nodes, node], currentEdges, parsed.vars);
  }
  
  // 在 __main__ 标记之前插入新函数
  const newFunction = generateNodeFunction(node);
  const insertion = `${newFunction}\n\n`;
  
  console.log('[addNodeFunction] 生成的新函数:', newFunction.substring(0, 100));
  
  const beforeMain = jsContent.substring(0, mainMarker);
  const fromMain = jsContent.substring(mainMarker);
  
  // 先插入新节点函数
  const updatedContent = beforeMain + insertion + fromMain;
  
  console.log('[addNodeFunction] 插入后的内容长度:', updatedContent.length);
  console.log('[addNodeFunction] 插入位置前50字符:', beforeMain.substring(beforeMain.length - 50));
  console.log('[addNodeFunction] 插入的内容:', insertion.substring(0, 200));
  
  // 重新解析更新后的内容，获取完整的节点列表（包括新节点）
  const parsed = parseJsFile(updatedContent);
  
  console.log('[addNodeFunction] 解析出的节点:', parsed.nodes.map(n => n.id));
  
  // 重新生成 __main__
  const result = regenerateMain(updatedContent, parsed.nodes, currentEdges);
  
  console.log('[addNodeFunction] regenerateMain 后的内容长度:', result.length);
  
  return result;
}

/**
 * 从 JS 文件中删除指定节点的函数（含 JSDoc 注释）
 * 同时清除指向/来自该节点的 edges
 * 然后重新生成 __main__
 */
export function removeNodeFunction(
  jsContent: string,
  nodeId: string,
  currentNodes: ParsedNode[],
  currentEdges: ParsedEdge[]
): string {
  const block = findNodeFunctionBlock(jsContent, nodeId);
  
  if (!block) {
    return jsContent;
  }
  
  // 删除函数块（包括后面的空行）
  let endPos = block.end;
  while (endPos < jsContent.length && /[\s\n]/.test(jsContent[endPos])) {
    endPos++;
    // 最多删除两个连续换行
    if (jsContent[endPos - 2] === '\n' && jsContent[endPos - 1] === '\n') {
      break;
    }
  }
  
  const updatedContent = jsContent.substring(0, block.start) + jsContent.substring(endPos);
  
  // 过滤掉与该节点相关的边
  const filteredEdges = currentEdges.filter(
    edge => edge.source !== nodeId && edge.target !== nodeId
  );
  
  // 过滤掉该节点
  const filteredNodes = currentNodes.filter(n => n.id !== nodeId);
  
  // 重新生成 __main__
  return regenerateMain(updatedContent, filteredNodes, filteredEdges);
}

/**
 * 更新节点的 @position 标记
 * 仅修改 JSDoc 中的 @position 行，不影响其他内容
 * 不需要重新生成 __main__
 */
export function updateNodePosition(
  jsContent: string,
  nodeId: string,
  newPosition: { x: number; y: number }
): string {
  const posStr = `${Math.round(newPosition.x)} ${Math.round(newPosition.y)}`;
  return updateJSDocTag(jsContent, nodeId, 'position', posStr);
}

/**
 * 更新节点的 @node 标记（显示名称）
 * 同时更新 __main__ 中对应的 label 参数
 */
export function updateNodeLabel(
  jsContent: string,
  nodeId: string,
  newLabel: string,
  currentNodes: ParsedNode[],
  currentEdges: ParsedEdge[]
): string {
  // 更新 JSDoc 中的 @node 标记
  const updatedContent = updateJSDocTag(jsContent, nodeId, 'node', newLabel);
  
  // 更新节点列表中的 label
  const updatedNodes = currentNodes.map(node => 
    node.id === nodeId ? { ...node, label: newLabel } : node
  );
  
  // 重新生成 __main__（因为 label 会显示在 __main__ 的注释中）
  return regenerateMain(updatedContent, updatedNodes, currentEdges);
}

/**
 * 更新节点函数的函数体内容
 * 替换函数体（花括号内的内容），保留 JSDoc 和函数声明
 * 不重新生成 __main__（代码变化不影响执行流）
 */
export function updateNodeCode(
  jsContent: string,
  nodeId: string,
  newCode: string
): string {
  console.log('[updateNodeCode] 更新节点:', nodeId, '新代码:', newCode.substring(0, 50));
  
  const block = findNodeFunctionBlock(jsContent, nodeId);
  
  if (!block) {
    console.warn('[updateNodeCode] 找不到节点函数:', nodeId);
    return jsContent;
  }
  
  console.log('[updateNodeCode] 找到函数块:', block);
  
  const functionBlock = jsContent.substring(block.start, block.end);
  console.log('[updateNodeCode] 函数块内容:', functionBlock.substring(0, 100));
  
  // 查找函数体的花括号位置
  const bodyStart = functionBlock.indexOf('{');
  const bodyEnd = functionBlock.lastIndexOf('}');
  
  if (bodyStart === -1 || bodyEnd === -1) {
    console.warn('[updateNodeCode] 找不到函数体花括号');
    return jsContent;
  }
  
  // 构建新的函数块
  const beforeBody = functionBlock.substring(0, bodyStart + 1);
  const afterBody = functionBlock.substring(bodyEnd);
  const newFunctionBlock = `${beforeBody}\n${newCode}\n${afterBody}`;
  
  console.log('[updateNodeCode] 新函数块:', newFunctionBlock.substring(0, 150));
  
  return jsContent.substring(0, block.start) + newFunctionBlock + jsContent.substring(block.end);
}

/**
 * 更新 vars Map 声明
 * 替换区域1的 vars 声明
 */
export function updateVarsMap(
  jsContent: string,
  vars: ParsedVar[]
): string {
  // 如果 JS 内容为空或无效，生成完整的文件
  if (!jsContent || jsContent.trim() === '') {
    return generateFullJsFile([], [], vars);
  }
  
  // 查找 vars 声明的开始和结束
  const varsStart = jsContent.indexOf('const vars = new Map(');
  
  if (varsStart === -1) {
    // 如果找不到 vars 声明，可能是旧格式或损坏的文件，重新生成
    const parsed = parseJsFile(jsContent);
    return generateFullJsFile(parsed.nodes, parsed.edges, vars);
  }
  
  // 查找对应的结束位置（]);）
  const searchFrom = varsStart + 'const vars = new Map('.length;
  let depth = 1;
  let i = searchFrom;
  let inString = false;
  let stringChar = '';
  
  // 更安全地查找匹配的方括号，考虑字符串内的情况
  while (i < jsContent.length && depth > 0) {
    const char = jsContent[i];
    
    // 处理字符串
    if ((char === '"' || char === "'" || char === '`') && jsContent[i - 1] !== '\\') {
      if (!inString) {
        inString = true;
        stringChar = char;
      } else if (char === stringChar) {
        inString = false;
        stringChar = '';
      }
    }
    
    // 只在字符串外计算括号深度
    if (!inString) {
      if (char === '[') depth++;
      if (char === ']') depth--;
    }
    
    i++;
  }
  
  // 现在 i 应该在 ] 之后，查找紧跟的 );
  // 跳过可能的空白字符
  while (i < jsContent.length && /\s/.test(jsContent[i])) {
    i++;
  }
  
  // 应该是 )
  if (i < jsContent.length && jsContent[i] === ')') {
    i++;
  }
  
  // 跳过可能的空白字符
  while (i < jsContent.length && /\s/.test(jsContent[i])) {
    i++;
  }
  
  // 应该是 ;
  if (i < jsContent.length && jsContent[i] === ';') {
    i++;
  }
  
  const varsEnd = i;
  
  // 生成新的 vars 声明
  const newVarsDeclaration = generateVarsDeclaration(vars);
  
  console.log('[updateVarsMap] varsStart:', varsStart, 'varsEnd:', varsEnd);
  console.log('[updateVarsMap] 原始 vars 内容:', jsContent.substring(varsStart, varsEnd));
  console.log('[updateVarsMap] 新 vars 内容:', newVarsDeclaration);
  console.log('[updateVarsMap] varsEnd 之后的内容预览:', jsContent.substring(varsEnd, varsEnd + 100));
  
  return jsContent.substring(0, varsStart) + newVarsDeclaration + jsContent.substring(varsEnd);
}

/**
 * 仅重新生成 __main__ 区域
 * 先解析当前文件获取 nodes，然后用新的 edges 生成 __main__
 */
export function regenerateMain(
  jsContent: string,
  nodes: ParsedNode[],
  edges: ParsedEdge[]
): string {
  // 查找 __main__ 函数的位置
  const mainRegex = /async\s+function\s+__main__\s*\(/;
  const match = mainRegex.exec(jsContent);
  
  if (!match) {
    throw new Error('无法找到 __main__ 函数');
  }
  
  const mainStart = match.index;
  
  // 查找函数体开始的花括号
  const bodyStart = jsContent.indexOf('{', mainStart);
  if (bodyStart === -1) {
    throw new Error('__main__ 函数格式错误');
  }
  
  // 查找函数结束位置
  const mainEnd = findFunctionEnd(jsContent, bodyStart);
  if (mainEnd === -1) {
    throw new Error('无法找到 __main__ 函数的结束位置');
  }
  
  // 生成新的 __main__ 函数
  const newMainFunction = generateMainFunction(nodes, edges);
  
  return jsContent.substring(0, mainStart) + newMainFunction + jsContent.substring(mainEnd);
}
