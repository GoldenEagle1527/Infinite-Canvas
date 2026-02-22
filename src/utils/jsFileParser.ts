/**
 * JS 文件解析器
 * 解析包含节点函数、变量和执行流逻辑的 JS 文件
 */

import type { IOField, VarDeclaration } from '../types';

// ==================== 类型定义 ====================

/** 解析出的节点信息 */
export interface ParsedNode {
  /** 节点 ID（= 函数名） */
  id: string;
  /** 节点显示名称（@node 标记） */
  label: string;
  /** 节点类型 */
  nodeType: 'event-start' | 'normal' | 'execute' | 'jump';
  /** 画布位置 */
  position: { x: number; y: number };
  /** 函数体代码（不含函数声明和花括号） */
  code: string;
  /** 完整的函数代码（含 JSDoc + 函数声明 + 函数体） */
  fullCode: string;
  /** 动态端口列表（从函数体中的 __ports__ 解析） */
  dynamicPorts: Array<{ id: string; label?: string }>;
  /** 跳转配置（仅 jump 节点） */
  jumpConfig?: {
    mode: 'condition' | 'count';
    targetNodeId: string;
    maxCount?: number;
  };
  /** 执行配置（仅 execute 节点） */
  executeConfig?: {
    targetProjectId: string;
    targetProjectName: string;
    targetVersionId: string;
    targetVersionNumber: number;
    compiledFilePath: string;
    inputMapping?: Array<{ targetField: string; sourceType: 'input' | 'vars' | 'literal'; sourceValue: string }>;
    outputMapping?: Array<{ sourceField: string; targetType: 'vars' | 'output'; targetName: string }>;
  };
}

/** 解析出的连接关系 */
export interface ParsedEdge {
  /** 源节点 ID（函数名） */
  source: string;
  /** 目标节点 ID（函数名） */
  target: string;
  /** 源端口 ID（'default' 或分支端口名如 'fail'） */
  sourceHandle: string;
  /** 是否是跳转回边 */
  isJumpBack?: boolean;
  /** 连线颜色 */
  color?: string;
}

/** 完整解析结果 */
export interface ParseResult {
  nodes: ParsedNode[];
  edges: ParsedEdge[];
  inputSchema: IOField[];
  outputSchema: IOField[];
  varDeclarations: VarDeclaration[];
}

// ==================== 辅助函数 ====================

/**
 * 移除代码中的注释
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
 * 解析 Schema 注释块
 * 从文件顶部的 JSDoc 注释中提取 @schema-input、@schema-output、@var-declarations
 */
function parseSchemaBlock(jsContent: string): {
  inputSchema: IOField[];
  outputSchema: IOField[];
  varDeclarations: VarDeclaration[];
} {
  const result = {
    inputSchema: [] as IOField[],
    outputSchema: [] as IOField[],
    varDeclarations: [] as VarDeclaration[]
  };

  try {
    // 匹配包含 @schema-input 的 JSDoc 块
    const schemaBlockRegex = /\/\*\*[\s\S]*?@schema-input[\s\S]*?\*\//;
    const match = jsContent.match(schemaBlockRegex);
    
    if (!match) {
      return result;
    }
    
    const blockContent = match[0];
    
    // 辅助函数：提取标记后的 JSON 内容
    const extractJsonAfterTag = (tag: string): string => {
      // 修改正则：只在遇到行首的 @标签 或 */ 时停止，避免JSON内容中的@符号干扰
      const tagRegex = new RegExp(`@${tag}\\s*\\n([\\s\\S]*?)(?=\\n\\s*\\*\\s*@|\\*\\/)`);
      const tagMatch = blockContent.match(tagRegex);
      
      if (!tagMatch) {
        return '';
      }
      
      // 去除每行前面的 * 前缀和空格
      const lines = tagMatch[1].split('\n');
      const cleanedLines = lines.map(line => {
        // 移除行首的 * 和空格
        return line.replace(/^\s*\*\s?/, '');
      });
      
      return cleanedLines.join('').trim();
    };
    
    // 解析 @schema-input
    const inputJson = extractJsonAfterTag('schema-input');
    if (inputJson) {
      try {
        result.inputSchema = JSON.parse(inputJson);
      } catch (error) {
        console.error('解析 @schema-input 时出错:', error);
      }
    }
    
    // 解析 @schema-output
    const outputJson = extractJsonAfterTag('schema-output');
    if (outputJson) {
      try {
        result.outputSchema = JSON.parse(outputJson);
      } catch (error) {
        console.error('解析 @schema-output 时出错:', error);
      }
    }
    
    // 解析 @var-declarations
    const varDeclJson = extractJsonAfterTag('var-declarations');
    if (varDeclJson) {
      try {
        result.varDeclarations = JSON.parse(varDeclJson);
      } catch (error) {
        console.error('解析 @var-declarations 时出错:', error);
      }
    }
  } catch (error) {
    console.error('解析 Schema 注释块时出错:', error);
  }
  
  return result;
}

/**
 * 从函数体中解析动态端口
 * 查找 __ports__ = [...] 数组定义
 */
export function parseDynamicPorts(functionBody: string): Array<{ id: string; label?: string }> {
  const ports: Array<{ id: string; label?: string }> = [];
  
  try {
    // 移除注释，避免匹配到注释中的 __ports__
    const cleanCode = removeComments(functionBody);
    
    // 匹配 __ports__ = [...];
    const portsRegex = /__ports__\s*=\s*\[([\s\S]*?)\]\s*;/;
    const match = cleanCode.match(portsRegex);
    
    if (!match) {
      return ports;
    }
    
    const content = match[1];
    
    // 匹配对象 { id: "xxx", label: "yyy" } 或简单字符串 "xxx"
    const itemRegex = /\{[^}]+\}|["'][^"']+["']/g;
    let itemMatch;
    
    while ((itemMatch = itemRegex.exec(content)) !== null) {
      const item = itemMatch[0];
      
      if (item.startsWith('{')) {
        // 对象格式
        const idMatch = item.match(/id\s*:\s*["']([^"']+)["']/);
        const labelMatch = item.match(/label\s*:\s*["']([^"']+)["']/);
        
        if (idMatch) {
          ports.push({
            id: idMatch[1],
            label: labelMatch ? labelMatch[1] : undefined
          });
        }
      } else {
        // 字符串格式
        const id = item.slice(1, -1);
        ports.push({ id });
      }
    }
  } catch (error) {
    console.error('解析动态端口时出错:', error);
  }
  
  return ports;
}

/**
 * 解析节点函数
 * 查找所有带 JSDoc 注释的函数声明
 */
function parseNodeFunctions(jsContent: string): ParsedNode[] {
  const nodes: ParsedNode[] = [];
  
  try {
    // 匹配 JSDoc + 函数声明的模式
    // 支持 function xxx() 和 async function xxx()
    const functionRegex = /(\/\*\*[\s\S]*?\*\/)\s*(async\s+)?function\s+(\w+)\s*\([^)]*\)\s*\{/g;
    let match;
    
    while ((match = functionRegex.exec(jsContent)) !== null) {
      const jsdoc = match[1];
      // const isAsync = match[2] !== undefined; // 未使用
      const functionName = match[3];
      const functionStart = match.index;
      
      // 排除 __main__ 和以 __ 开头的运行时函数
      if (functionName === '__main__' || functionName.startsWith('__')) {
        continue;
      }
      
      // 提取 JSDoc 标记
      const nodeMatch = jsdoc.match(/@node\s+(.+)/);
      const typeMatch = jsdoc.match(/@type\s+(\S+)/);
      const positionMatch = jsdoc.match(/@position\s+(-?\d+\.?\d*)\s+(-?\d+\.?\d*)/);
      
      console.log(`[jsFileParser] 找到函数 ${functionName}:`, {
        hasNodeTag: !!nodeMatch,
        hasTypeTag: !!typeMatch,
        hasPositionTag: !!positionMatch,
        jsdoc: jsdoc.substring(0, 100)
      });
      
      if (!nodeMatch) {
        console.warn(`[jsFileParser] 跳过函数 ${functionName}：缺少 @node 标记`);
        continue; // 没有 @node 标记，跳过
      }
      
      const label = nodeMatch[1].trim();
      const nodeType = (typeMatch?.[1] as ParsedNode['nodeType']) || 'normal';
      const position = positionMatch
        ? { x: parseFloat(positionMatch[1]), y: parseFloat(positionMatch[2]) }
        : { x: 0, y: 0 };
      
      // 提取函数体
      const functionBodyStart = match.index + match[0].length;
      let braceCount = 1;
      let functionBodyEnd = functionBodyStart;
      
      for (let i = functionBodyStart; i < jsContent.length; i++) {
        if (jsContent[i] === '{') {
          braceCount++;
        } else if (jsContent[i] === '}') {
          braceCount--;
          if (braceCount === 0) {
            functionBodyEnd = i;
            break;
          }
        }
      }
      
      const functionBody = jsContent.substring(functionBodyStart, functionBodyEnd).trim();
      const fullCode = jsContent.substring(functionStart, functionBodyEnd + 1);
      
      // 解析动态端口
      const dynamicPorts = parseDynamicPorts(functionBody);
      
      // 构建基础节点对象
      const node: ParsedNode = {
        id: functionName,
        label,
        nodeType,
        position,
        code: functionBody,
        fullCode,
        dynamicPorts
      };
      
      // 如果是 jump 节点，解析跳转配置
      if (nodeType === 'jump') {
        const jumpModeMatch = jsdoc.match(/@jump-mode\s+(\S+)/);
        const jumpTargetMatch = jsdoc.match(/@jump-target\s+(\S+)/);
        const jumpCountMatch = jsdoc.match(/@jump-count\s+(\d+)/);
        
        node.jumpConfig = {
          mode: (jumpModeMatch?.[1] === 'count' ? 'count' : 'condition') as 'condition' | 'count',
          targetNodeId: jumpTargetMatch?.[1] || '',
          maxCount: jumpCountMatch ? parseInt(jumpCountMatch[1], 10) : undefined,
        };
        
        console.log(`[jsFileParser] 解析到 jump 节点 ${functionName}:`, node.jumpConfig);
      }
      
      // 如果是 execute 节点，解析执行配置
      if (nodeType === 'execute') {
        const executeConfigMatch = jsdoc.match(/@execute-config\s+(.+)/);
        if (executeConfigMatch) {
          try {
            node.executeConfig = JSON.parse(executeConfigMatch[1].trim());
          } catch (e) {
            console.error(`[jsFileParser] 解析 execute 节点 ${functionName} 的 @execute-config 失败:`, e);
          }
        }
      }
      
      nodes.push(node);
    }
  } catch (error) {
    console.error('解析节点函数时出错:', error);
  }
  
  return nodes;
}

/**
 * 从 __main__ 函数中解析连接关系
 * 新架构：从邻接表 __graph__ 中提取边信息
 */
function parseMainEdges(jsContent: string): ParsedEdge[] {
  const edges: ParsedEdge[] = [];
  
  try {
    // 提取 __main__ 函数体
    const mainRegex = /async\s+function\s+__main__\s*\([^)]*\)\s*\{/;
    const mainMatch = jsContent.match(mainRegex);
    
    if (!mainMatch) {
      return edges;
    }
    
    const mainStart = mainMatch.index! + mainMatch[0].length;
    let braceCount = 1;
    let mainEnd = mainStart;
    
    for (let i = mainStart; i < jsContent.length; i++) {
      if (jsContent[i] === '{') {
        braceCount++;
      } else if (jsContent[i] === '}') {
        braceCount--;
        if (braceCount === 0) {
          mainEnd = i;
          break;
        }
      }
    }
    
    const mainBody = jsContent.substring(mainStart, mainEnd);
    
    // 解析邻接表 __graph__
    parseGraphEdges(mainBody, edges);
  } catch (error) {
    console.error('解析 __main__ 连接关系时出错:', error);
  }
  
  return edges;
}

/**
 * 从邻接表 __graph__ 中解析边
 */
function parseGraphEdges(mainBody: string, edges: ParsedEdge[]): void {
  try {
    // 匹配 const __graph__ = { ... };
    const graphRegex = /const\s+__graph__\s*=\s*\{/;
    const graphMatch = mainBody.match(graphRegex);
    
    if (!graphMatch) {
      console.warn('[parseGraphEdges] 未找到 __graph__ 对象');
      return;
    }
    
    // 找到 __graph__ 对象的开始位置
    const graphStart = graphMatch.index! + graphMatch[0].length;
    
    // 使用花括号计数找到 __graph__ 对象的结束位置
    let braceCount = 1;
    let graphEnd = graphStart;
    
    for (let i = graphStart; i < mainBody.length; i++) {
      if (mainBody[i] === '{') {
        braceCount++;
      } else if (mainBody[i] === '}') {
        braceCount--;
        if (braceCount === 0) {
          graphEnd = i;
          break;
        }
      }
    }
    
    const graphContent = mainBody.substring(graphStart, graphEnd);
    
    // 解析每个节点条目
    // 格式: "nodeId": { fn: ..., label: "...", next: "...", routes: {...}, jump: {...} },
    parseGraphEntries(graphContent, edges);
  } catch (error) {
    console.error('[parseGraphEdges] 解析邻接表时出错:', error);
  }
}

/**
 * 解析 __graph__ 对象中的所有节点条目
 */
function parseGraphEntries(graphContent: string, edges: ParsedEdge[]): void {
  // 手动解析每个节点条目，因为条目可能包含嵌套对象
  let i = 0;
  
  while (i < graphContent.length) {
    // 跳过空白字符
    while (i < graphContent.length && /\s/.test(graphContent[i])) {
      i++;
    }
    
    if (i >= graphContent.length) break;
    
    // 查找节点 ID（支持带引号 "nodeId": 和不带引号 nodeId: 两种格式）
    let nodeId = '';
    
    if (graphContent[i] === '"') {
      // 带引号的格式: "nodeId":
      const nodeIdStart = i + 1;
      const nodeIdEnd = graphContent.indexOf('"', nodeIdStart);
      
      if (nodeIdEnd === -1) break;
      
      nodeId = graphContent.substring(nodeIdStart, nodeIdEnd);
      i = nodeIdEnd + 1;
    } else {
      // 不带引号的格式: nodeId:
      const match = graphContent.substring(i).match(/^(\w+)\s*:/);
      if (!match) {
        i++;
        continue;
      }
      nodeId = match[1];
      i += match[0].length;
    }
    
    // 查找冒号后的左花括号
    while (i < graphContent.length && graphContent[i] !== '{') {
      i++;
    }
    
    if (i >= graphContent.length) break;
    
    const entryStart = i + 1; // 移到花括号后
    
    // 使用花括号计数找到条目结束
    let braceCount = 1;
    let entryEnd = entryStart;
    
    for (let j = entryStart; j < graphContent.length; j++) {
      if (graphContent[j] === '{') {
        braceCount++;
      } else if (graphContent[j] === '}') {
        braceCount--;
        if (braceCount === 0) {
          entryEnd = j;
          break;
        }
      }
    }
    
    const entryContent = graphContent.substring(entryStart, entryEnd);
    
    // 解析该条目的边
    parseNodeEntry(nodeId, entryContent, edges);
    
    // 移动到下一个条目
    i = entryEnd + 1;
  }
}

/**
 * 解析单个节点条目中的边信息
 */
function parseNodeEntry(nodeId: string, entryContent: string, edges: ParsedEdge[]): void {
  // 1. 解析 next 字段 (支持带引号和不带引号两种格式)
  const nextMatch = entryContent.match(/next:\s*"?(\w+)"?/);
  if (nextMatch && nextMatch[1] && nextMatch[1] !== 'null') {
    edges.push({
      source: nodeId,
      target: nextMatch[1],
      sourceHandle: 'default'
    });
  }
  
  // 2. 解析 routes 字段 (支持带引号和不带引号两种格式)
  const routesMatch = entryContent.match(/routes:\s*\{([^}]+)\}/);
  if (routesMatch) {
    const routesContent = routesMatch[1];
    // 匹配 "portId": "targetId" 或 portId: targetId
    const routeRegex = /"?(\w+)"?\s*:\s*"?(\w+)"?/g;
    let routeMatch;
    
    while ((routeMatch = routeRegex.exec(routesContent)) !== null) {
      const port = routeMatch[1];
      const target = routeMatch[2];
      
      // 跳过 fn, label 等非路由字段
      if (port === 'fn' || port === 'label' || port === 'next' || port === 'jump' || port === 'mode' || port === 'maxCount') {
        continue;
      }
      
      edges.push({
        source: nodeId,
        target: target,
        sourceHandle: port
      });
    }
  }
  
  // 3. 解析 jump 字段（jumpBack 边）(支持带引号和不带引号两种格式)
  const jumpMatch = entryContent.match(/jump:\s*\{\s*target:\s*"?(\w*)"?/);
  if (jumpMatch) {
    const target = jumpMatch[1];
    // 只有 target 不为空时才创建边
    if (target) {
      edges.push({
        source: nodeId,
        target: target,
        sourceHandle: 'jumpBack',
        isJumpBack: true,
        color: '#f59e0b'  // 跳转回边的默认颜色
      });
    }
  }
}


// ==================== 主函数 ====================

/**
 * 解析 JS 文件
 * @param jsContent JS 文件内容
 * @returns 解析结果
 */
export function parseJsFile(jsContent: string): ParseResult {
  try {
    const { inputSchema, outputSchema, varDeclarations } = parseSchemaBlock(jsContent);
    const nodes = parseNodeFunctions(jsContent);
    const edges = parseMainEdges(jsContent);
    
    return {
      nodes,
      edges,
      inputSchema,
      outputSchema,
      varDeclarations
    };
  } catch (error) {
    console.error('解析 JS 文件时出错:', error);
    
    // 返回空结果而非崩溃
    return {
      nodes: [],
      edges: [],
      inputSchema: [],
      outputSchema: [],
      varDeclarations: []
    };
  }
}
