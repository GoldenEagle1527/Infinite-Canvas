import type { ParsedNode, ParsedEdge } from './jsFileParser';
import type { IOField, VarDeclaration } from '../types';
import { parseJsFile } from './jsFileParser';
import { generateMainFunction } from './mainGenerator';
import { generateRuntimeTemplate } from './runtimeTemplate';

// ═══════════════════════════════════════════════════════════════════
// 辅助函数
// ═══════════════════════════════════════════════════════════════════

/**
 * 从 inputSchema 生成默认参数对象的 JavaScript 代码
 * 将每个字段的 defaultValue 根据 type 转换为正确的 JS 值
 */
function generateDefaultInputParams(inputSchema: IOField[]): string {
  if (inputSchema.length === 0) {
    return 'const __defaultInputParams__ = {};';
  }

  const entries: string[] = [];
  
  for (const field of inputSchema) {
    const { name, type, defaultValue } = field;
    
    if (defaultValue === undefined || defaultValue === '') {
      continue; // 跳过没有默认值的字段
    }
    
    let jsValue: string;
    
    try {
      switch (type) {
        case 'string':
          // 字符串：保持原样
          jsValue = JSON.stringify(defaultValue);
          break;
        case 'number':
          // 数字：解析为数值
          jsValue = String(parseFloat(defaultValue));
          break;
        case 'boolean':
          // 布尔：解析为布尔值
          jsValue = (String(defaultValue) === 'true') ? 'true' : 'false';
          break;
        case 'object':
        case 'array':
          // 对象/数组：尝试解析 JSON
          try {
            const parsed = JSON.parse(defaultValue);
            jsValue = JSON.stringify(parsed);
          } catch {
            // 解析失败，跳过
            console.warn(`[generateDefaultInputParams] 无法解析字段 ${name} 的 defaultValue: ${defaultValue}`);
            continue;
          }
          break;
        default:
          // 未知类型，尝试 JSON 解析
          try {
            const parsed = JSON.parse(defaultValue);
            jsValue = JSON.stringify(parsed);
          } catch {
            // 解析失败，当作字符串
            jsValue = JSON.stringify(defaultValue);
          }
      }
      
      entries.push(`  "${name}": ${jsValue}`);
    } catch (error) {
      console.warn(`[generateDefaultInputParams] 处理字段 ${name} 时出错:`, error);
    }
  }
  
  if (entries.length === 0) {
    return 'const __defaultInputParams__ = {};';
  }
  
  return `const __defaultInputParams__ = {\n${entries.join(',\n')}\n};`;
}

/**
 * 生成 Schema 注释块
 * 使用紧凑JSON格式,确保正确转义所有特殊字符
 */
function generateSchemaBlock(
  inputSchema: IOField[],
  outputSchema: IOField[],
  varDeclarations: VarDeclaration[]
): string {
  const lines = ['/**'];
  
  // @schema-input - 使用JSON.stringify确保正确转义
  lines.push(' * @schema-input');
  lines.push(` * ${JSON.stringify(inputSchema)}`);
  
  // @schema-output
  lines.push(' * @schema-output');
  lines.push(` * ${JSON.stringify(outputSchema)}`);
  
  // @var-declarations
  lines.push(' * @var-declarations');
  lines.push(` * ${JSON.stringify(varDeclarations)}`);
  
  lines.push(' */');
  
  return lines.join('\n');
}

/**
 * 生成节点函数代码（含 JSDoc）
 */
function generateNodeFunction(node: ParsedNode): string {
  const { id, label, nodeType, position, code, dynamicPorts } = node;
  const posStr = `${Math.round(position.x)} ${Math.round(position.y)}`;
  
  // 构建 JSDoc
  let jsdoc = `/**\n * @node ${label}\n * @type ${nodeType}\n * @position ${posStr}\n`;
  
  // jump 节点额外的 JSDoc 标记
  if (nodeType === 'jump' && node.jumpConfig) {
    jsdoc += ` * @jump-mode ${node.jumpConfig.mode}\n`;
    jsdoc += ` * @jump-target ${node.jumpConfig.targetNodeId || ''}\n`;
    if (node.jumpConfig.mode === 'count' && node.jumpConfig.maxCount !== undefined) {
      jsdoc += ` * @jump-count ${node.jumpConfig.maxCount}\n`;
    }
  }
  
  jsdoc += ` */\n`;
  
  if (nodeType === 'event-start') {
    return `${jsdoc}function ${id}() {}`;
  }
  
  // jump 节点（计数模式无函数体，条件模式有函数体）
  if (nodeType === 'jump') {
    if (node.jumpConfig?.mode === 'count') {
      return `${jsdoc}function ${id}() {}`;
    }
    // 条件模式：有函数体
    let functionCode = code || '  // return true 跳转到目标节点\n  // return false 继续往下走\n  return true;';
    return `${jsdoc}async function ${id}() {\n${functionCode}\n}`;
  }
  
  // execute 节点
  if (nodeType === 'execute') {
    // 生成 @execute-config JSDoc 标记
    if (node.executeConfig) {
      const configJson = JSON.stringify(node.executeConfig);
      jsdoc = `/**\n * @node ${label}\n * @type ${nodeType}\n * @position ${posStr}\n * @execute-config ${configJson}\n */\n`;
    }
    
    // 如果有完整配置，生成参数映射代码
    if (node.executeConfig?.compiledFilePath) {
      const config = node.executeConfig;
      const lines: string[] = [];
      
      // 构建子工作流入参
      lines.push('  // ── 构建子工作流入参 ──');
      lines.push('  const __subInput__ = {};');
      
      if (config.inputMapping && config.inputMapping.length > 0) {
        for (const mapping of config.inputMapping) {
          const escapedField = JSON.stringify(mapping.targetField);
          switch (mapping.sourceType) {
            case 'input':
              lines.push(`  __subInput__[${escapedField}] = input[${JSON.stringify(mapping.sourceValue)}];`);
              break;
            case 'vars':
              lines.push(`  __subInput__[${escapedField}] = vars.get(${JSON.stringify(mapping.sourceValue)});`);
              break;
            case 'literal':
              // 尝试解析为 JSON，失败则当作字符串
              try {
                JSON.parse(mapping.sourceValue);
                lines.push(`  __subInput__[${escapedField}] = ${mapping.sourceValue};`);
              } catch {
                lines.push(`  __subInput__[${escapedField}] = ${JSON.stringify(mapping.sourceValue)};`);
              }
              break;
          }
        }
      }
      
      // 调用子工作流
      lines.push('');
      lines.push('  // ── 执行子工作流 ──');
      lines.push(`  const __subOutput__ = await __executeSubflow__(${JSON.stringify(config.compiledFilePath)}, __subInput__);`);
      
      // 回写出参
      if (config.outputMapping && config.outputMapping.length > 0) {
        lines.push('');
        lines.push('  // ── 回写出参 ──');
        for (const mapping of config.outputMapping) {
          const sourceField = JSON.stringify(mapping.sourceField);
          if (mapping.targetType === 'vars') {
            lines.push(`  if (__subOutput__[${sourceField}] !== undefined) vars.set(${JSON.stringify(mapping.targetName)}, __subOutput__[${sourceField}]);`);
          } else if (mapping.targetType === 'output') {
            lines.push(`  if (__subOutput__[${sourceField}] !== undefined) output[${JSON.stringify(mapping.targetName)}] = __subOutput__[${sourceField}];`);
          }
        }
      }
      
      return `${jsdoc}async function ${id}() {\n${lines.join('\n')}\n}`;
    }
    
    // 未配置时生成占位代码
    let functionCode = code || '  // 执行画布节点 - 请在右侧面板中配置目标画布和参数映射';
    return `${jsdoc}async function ${id}() {\n${functionCode}\n}`;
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
 * 如果标记不存在, 则在 JSDoc 尾部 ( 在 * / 之前) 插入新标记
 */
export function updateJSDocTag(content: string, nodeId: string, tagName: string, newValue: string): string {
  const block = findNodeFunctionBlock(content, nodeId);
  if (!block) {
    return content;
  }
  
  const functionBlock = content.substring(block.start, block.end);
  const tagRegex = new RegExp(`(@${tagName}\\s+)([^\\n]*)`);
  
  // 转义 newValue 中的 $ 符号，避免 String.replace 将其解释为特殊替换模式
  const safeValue = newValue.replace(/\$/g, '$$$$');
  
  let updatedBlock: string;
  if (tagRegex.test(functionBlock)) {
    // 标记已存在，替换值
    updatedBlock = functionBlock.replace(tagRegex, `$1${safeValue}`);
  } else {
    // 标记不存在，在 JSDoc 的 */ 之前插入新行
    updatedBlock = functionBlock.replace(/(\n\s*)\*\//, `$1 * @${tagName} ${safeValue}$1 */`);
  }
  
  return content.substring(0, block.start) + updatedBlock + content.substring(block.end);
}

// ═══════════════════════════════════════════════════════════════════
// 主要导出函数
// ═══════════════════════════════════════════════════════════════════

/**
 * 为 execute 节点生成函数体代码（不含函数声明和大括号）
 */
export function generateExecuteNodeCode(executeConfig: {
  compiledFilePath: string;
  inputMapping?: Array<{ targetField: string; sourceType: string; sourceValue: string }>;
  outputMapping?: Array<{ sourceField: string; targetType: string; targetName: string }>;
}): string {
  if (!executeConfig.compiledFilePath) {
    return '  // 执行画布节点 - 请在右侧面板中配置目标画布和参数映射';
  }
  
  const lines: string[] = [];
  
  // 构建子工作流入参
  lines.push('  // ── 构建子工作流入参 ──');
  lines.push('  const __subInput__ = {};');
  
  if (executeConfig.inputMapping && executeConfig.inputMapping.length > 0) {
    for (const mapping of executeConfig.inputMapping) {
      const escapedField = JSON.stringify(mapping.targetField);
      switch (mapping.sourceType) {
        case 'input':
          lines.push(`  __subInput__[${escapedField}] = input[${JSON.stringify(mapping.sourceValue)}];`);
          break;
        case 'vars':
          lines.push(`  __subInput__[${escapedField}] = vars.get(${JSON.stringify(mapping.sourceValue)});`);
          break;
        case 'literal':
          try {
            JSON.parse(mapping.sourceValue);
            lines.push(`  __subInput__[${escapedField}] = ${mapping.sourceValue};`);
          } catch {
            lines.push(`  __subInput__[${escapedField}] = ${JSON.stringify(mapping.sourceValue)};`);
          }
          break;
      }
    }
  }
  
  lines.push('');
  lines.push('  // ── 执行子工作流 ──');
  lines.push(`  const __subOutput__ = await __executeSubflow__(${JSON.stringify(executeConfig.compiledFilePath)}, __subInput__);`);
  
  if (executeConfig.outputMapping && executeConfig.outputMapping.length > 0) {
    lines.push('');
    lines.push('  // ── 回写出参 ──');
    for (const mapping of executeConfig.outputMapping) {
      const sourceField = JSON.stringify(mapping.sourceField);
      if (mapping.targetType === 'vars') {
        lines.push(`  if (__subOutput__[${sourceField}] !== undefined) vars.set(${JSON.stringify(mapping.targetName)}, __subOutput__[${sourceField}]);`);
      } else if (mapping.targetType === 'output') {
        lines.push(`  if (__subOutput__[${sourceField}] !== undefined) output[${JSON.stringify(mapping.targetName)}] = __subOutput__[${sourceField}];`);
      }
    }
  }
  
  return lines.join('\n');
}

/**
 * 从画布状态生成完整的 JS 文件内容
 * 用于创建新项目或从画布状态完整重建文件
 */
export function generateFullJsFile(
  nodes: ParsedNode[],
  edges: ParsedEdge[],
  inputSchema: IOField[],
  outputSchema: IOField[],
  varDeclarations: VarDeclaration[]
): string {
  const shebang = '#!/usr/bin/env node';
  const useStrict = '"use strict";';
  
  const separator = '═'.repeat(67);
  
  // 区域1: Schema & Declarations
  const schemaSection = [
    `// ${separator}`,
    '// Schema & Declarations',
    `// ${separator}`,
    '',
    generateSchemaBlock(inputSchema, outputSchema, varDeclarations),
    ''
  ].join('\n');
  
  // 区域2: 运行时 API（包含 input/output/vars 声明）
  const defaultInputParamsCode = generateDefaultInputParams(inputSchema);
  const runtimeSection = [
    `// ${separator}`,
    '// 运行时 API',
    `// ${separator}`,
    '',
    defaultInputParamsCode,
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
  // 收集 jump 节点的配置
  const jumpConfigs = new Map<string, { mode: 'condition' | 'count'; targetNodeId: string; maxCount?: number }>();
  for (const node of nodes) {
    if (node.nodeType === 'jump' && node.jumpConfig) {
      jumpConfigs.set(node.id, node.jumpConfig);
    }
  }
  
  const mainFunction = generateMainFunction(nodes, edges, jumpConfigs.size > 0 ? jumpConfigs : undefined);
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
    'module.exports = { __main__, vars, output };',
    ''
  ].join('\n');
  
  return [
    shebang,
    useStrict,
    '',
    schemaSection,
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
    return generateFullJsFile([node], currentEdges, [], [], []);
  }
  
  // 查找 __main__ 调度函数区域标记
  const separator = '═'.repeat(67);
  const mainMarker = jsContent.indexOf(`// ${separator}\n// __main__ 调度函数`);
  
  if (mainMarker === -1) {
    // 如果找不到标记，可能是旧格式或损坏的文件，重新生成
    const parsed = parseJsFile(jsContent);
    return generateFullJsFile(
      [...parsed.nodes, node],
      currentEdges,
      parsed.inputSchema,
      parsed.outputSchema,
      parsed.varDeclarations
    );
  }
  
  // 确保新节点包含 jumpConfig（如果是 jump 类型）
  if (node.nodeType === 'jump' && node.jumpConfig) {
    // jumpConfig 已经在 node 中，无需额外处理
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
  
  // 查找函数声明的位置（跳过 JSDoc 注释部分）
  const funcDeclRegex = new RegExp(`(async\\s+)?function\\s+${nodeId}\\s*\\(`);
  const funcDeclMatch = functionBlock.match(funcDeclRegex);
  
  if (!funcDeclMatch) {
    console.warn('[updateNodeCode] 找不到函数声明');
    return jsContent;
  }
  
  // 从函数声明位置开始查找函数体的左花括号
  const funcDeclOffset = funcDeclMatch.index!;
  const bodyStart = functionBlock.indexOf('{', funcDeclOffset);
  
  // 使用花括号计数从 bodyStart 找到匹配的右花括号
  let braceCount = 0;
  let bodyEnd = -1;
  for (let i = bodyStart; i < functionBlock.length; i++) {
    if (functionBlock[i] === '{') {
      braceCount++;
    } else if (functionBlock[i] === '}') {
      braceCount--;
      if (braceCount === 0) {
        bodyEnd = i;
        break;
      }
    }
  }
  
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
 * 更新 Schema 注释块
 * 替换文件顶部的 Schema 注释块，同时更新 __defaultInputParams__
 */
export function updateSchemaBlock(
  jsContent: string,
  inputSchema: IOField[],
  outputSchema: IOField[],
  varDeclarations: VarDeclaration[]
): string {
  // 如果 JS 内容为空或无效，生成完整的文件
  if (!jsContent || jsContent.trim() === '') {
    return generateFullJsFile([], [], inputSchema, outputSchema, varDeclarations);
  }
  
  // 1. 更新 Schema 注释块
  const schemaBlockRegex = /\/\*\*[\s\S]*?@schema-input[\s\S]*?\*\//;
  const match = jsContent.match(schemaBlockRegex);
  const newSchemaBlock = generateSchemaBlock(inputSchema, outputSchema, varDeclarations);
  
  let updatedContent: string;
  
  if (match) {
    // 找到了现有的 Schema 块，替换它
    updatedContent = jsContent.replace(schemaBlockRegex, newSchemaBlock);
  } else {
    // 没有找到 Schema 块，在 "use strict"; 之后插入
    const useStrictIndex = jsContent.indexOf('"use strict";');
    
    if (useStrictIndex === -1) {
      // 没有 "use strict"，在文件开头插入（shebang 之后）
      const shebangEnd = jsContent.indexOf('\n') + 1;
      updatedContent = jsContent.substring(0, shebangEnd) + '\n' + newSchemaBlock + '\n' + jsContent.substring(shebangEnd);
    } else {
      // 在 "use strict"; 之后插入
      const insertPos = useStrictIndex + '"use strict";'.length;
      // 跳过 "use strict"; 之后的空行
      let pos = insertPos;
      while (pos < jsContent.length && (jsContent[pos] === '\n' || jsContent[pos] === '\r')) {
        pos++;
      }
      updatedContent = jsContent.substring(0, insertPos) + '\n\n' + newSchemaBlock + '\n' + jsContent.substring(pos);
    }
  }
  
  // 2. 更新 __defaultInputParams__ 常量
  const defaultInputParamsRegex = /const __defaultInputParams__ = \{[\s\S]*?\};/;
  const newDefaultInputParams = generateDefaultInputParams(inputSchema);
  
  if (defaultInputParamsRegex.test(updatedContent)) {
    // 找到了现有的 __defaultInputParams__，替换它
    updatedContent = updatedContent.replace(defaultInputParamsRegex, newDefaultInputParams);
  } else {
    // 没有找到 __defaultInputParams__，在运行时 API 区域标记后插入
    const separator = '═'.repeat(67);
    const runtimeMarker = `// ${separator}\n// 运行时 API\n// ${separator}`;
    const runtimeMarkerIndex = updatedContent.indexOf(runtimeMarker);
    
    if (runtimeMarkerIndex !== -1) {
      // 在运行时 API 区域标记后插入
      const insertPos = runtimeMarkerIndex + runtimeMarker.length;
      updatedContent = updatedContent.substring(0, insertPos) + '\n\n' + newDefaultInputParams + '\n' + updatedContent.substring(insertPos);
    }
    // 如果找不到运行时 API 区域标记，则不插入（旧格式文件）
  }
  
  return updatedContent;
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
  
  // 收集 jump 节点的配置
  const jumpConfigs = new Map<string, { mode: 'condition' | 'count'; targetNodeId: string; maxCount?: number }>();
  for (const node of nodes) {
    if (node.nodeType === 'jump' && node.jumpConfig) {
      jumpConfigs.set(node.id, node.jumpConfig);
    }
  }
  
  // 生成新的 __main__ 函数
  const newMainFunction = generateMainFunction(nodes, edges, jumpConfigs.size > 0 ? jumpConfigs : undefined);
  
  return jsContent.substring(0, mainStart) + newMainFunction + jsContent.substring(mainEnd);
}
