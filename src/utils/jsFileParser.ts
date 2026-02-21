/**
 * JS 文件解析器
 * 解析包含节点函数、变量和执行流逻辑的 JS 文件
 */

// ==================== 类型定义 ====================

/** 解析出的节点信息 */
export interface ParsedNode {
  /** 节点 ID（= 函数名） */
  id: string;
  /** 节点显示名称（@node 标记） */
  label: string;
  /** 节点类型 */
  nodeType: 'event-start' | 'normal' | 'execute';
  /** 画布位置 */
  position: { x: number; y: number };
  /** 函数体代码（不含函数声明和花括号） */
  code: string;
  /** 完整的函数代码（含 JSDoc + 函数声明 + 函数体） */
  fullCode: string;
  /** 动态端口列表（从函数体中的 __ports__ 解析） */
  dynamicPorts: Array<{ id: string; label?: string }>;
}

/** 解析出的连接关系 */
export interface ParsedEdge {
  /** 源节点 ID（函数名） */
  source: string;
  /** 目标节点 ID（函数名） */
  target: string;
  /** 源端口 ID（'default' 或分支端口名如 'fail'） */
  sourceHandle: string;
  /** 是否是循环回边 */
  isLoop?: boolean;
}

/** 解析出的变量 */
export interface ParsedVar {
  key: string;
  value: any;
}

/** 完整解析结果 */
export interface ParseResult {
  nodes: ParsedNode[];
  edges: ParsedEdge[];
  vars: ParsedVar[];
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
 * 解析 vars Map 声明
 * 匹配: const vars = new Map([["key", value], ...]);
 */
function parseVarsMap(jsContent: string): ParsedVar[] {
  const vars: ParsedVar[] = [];
  
  try {
    // 匹配 const vars = new Map([...]);
    const varsRegex = /const\s+vars\s*=\s*new\s+Map\s*\(\s*\[([\s\S]*?)\]\s*\)\s*;/;
    const match = jsContent.match(varsRegex);
    
    if (!match) {
      return vars;
    }
    
    const content = match[1];
    
    // 解析键值对数组 [["key", value], ...]
    // 使用正则匹配每个键值对
    const pairRegex = /\[\s*["']([^"']+)["']\s*,\s*(.+?)\s*\]/g;
    let pairMatch;
    
    while ((pairMatch = pairRegex.exec(content)) !== null) {
      const key = pairMatch[1];
      const valueStr = pairMatch[2].trim();
      
      // 解析值
      let value: any;
      try {
        // 尝试使用 JSON.parse (适用于数字、字符串、布尔、null、数组、对象)
        value = JSON.parse(valueStr);
      } catch {
        // 如果 JSON.parse 失败，尝试其他解析方式
        if (valueStr === 'undefined') {
          value = undefined;
        } else if (valueStr.startsWith('"') || valueStr.startsWith("'")) {
          // 字符串
          value = valueStr.slice(1, -1);
        } else if (valueStr === 'true') {
          value = true;
        } else if (valueStr === 'false') {
          value = false;
        } else if (valueStr === 'null') {
          value = null;
        } else if (!isNaN(Number(valueStr))) {
          value = Number(valueStr);
        } else {
          // 保留原始字符串
          value = valueStr;
        }
      }
      
      vars.push({ key, value });
    }
  } catch (error) {
    console.error('解析 vars Map 时出错:', error);
  }
  
  return vars;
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
      
      nodes.push({
        id: functionName,
        label,
        nodeType,
        position,
        code: functionBody,
        fullCode,
        dynamicPorts
      });
    }
  } catch (error) {
    console.error('解析节点函数时出错:', error);
  }
  
  return nodes;
}

/**
 * 从 __main__ 函数中解析连接关系
 */
function parseMainEdges(jsContent: string): ParsedEdge[] {
  const edges: ParsedEdge[] = [];
  
  try {
    // 提取 __main__ 函数体
    const mainRegex = /function\s+__main__\s*\([^)]*\)\s*\{/;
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
    
    // 解析函数调用和控制流
    parseMainBodyEdges(mainBody, edges);
  } catch (error) {
    console.error('解析 __main__ 连接关系时出错:', error);
  }
  
  return edges;
}

/**
 * 解析 __main__ 函数体中的边
 * 递归处理嵌套结构（if/while 块）
 */
function parseMainBodyEdges(
  body: string,
  edges: ParsedEdge[],
  context: { prevNode?: string; inLoop?: boolean; loopSource?: string } = {}
): void {
  // 查找所有节点函数调用
  // 匹配: await functionName() 或 const __r_xxx__ = await functionName()
  const callRegex = /(?:const\s+(__r_\w+)\s*=\s*)?await\s+(\w+)\s*\(\s*\)/g;
  
  // 匹配 __nodeStart__ 调用来识别 event-start 节点
  // 匹配: await __nodeStart__("nodeId", "label")
  const nodeStartRegex = /await\s+__nodeStart__\s*\(\s*["'](\w+)["']/g;
  
  // 查找所有 if (__port__ === "xxx") 块
  const portCheckRegex = /if\s*\(\s*__port__\s*===\s*["'](\w+)["']\s*\)/g;
  
  // 查找 while (true) 循环
  const whileRegex = /while\s*\(\s*true\s*\)\s*\{/g;
  
  // 收集所有关键位置
  interface Position {
    type: 'call' | 'portCheck' | 'while' | 'continue' | 'break';
    index: number;
    data?: any;
  }
  
  const positions: Position[] = [];
  
  // 收集通过 __nodeStart__ 调用识别的节点（用于 event-start 等不直接调用函数的节点）
  // 这些节点在 __main__ 中以 __nodeStart__("nodeId", "label") 的形式出现
  let nodeStartMatch;
  while ((nodeStartMatch = nodeStartRegex.exec(body)) !== null) {
    const nodeId = nodeStartMatch[1];
    
    // 检查这个 nodeId 对应的节点是否有直接的函数调用
    // 如果有 await nodeId() 调用，则跳过（后面会被 callRegex 捕获）
    const directCallPattern = new RegExp(`await\\s+${nodeId}\\s*\\(`);
    if (directCallPattern.test(body)) {
      continue;
    }
    
    positions.push({
      type: 'call',
      index: nodeStartMatch.index,
      data: { varName: undefined, functionName: nodeId, match: nodeStartMatch[0] }
    });
  }
  
  // 收集函数调用
  let callMatch;
  while ((callMatch = callRegex.exec(body)) !== null) {
    const varName = callMatch[1];
    const functionName = callMatch[2];
    
    // 排除运行时函数
    if (functionName.startsWith('__')) {
      continue;
    }
    
    positions.push({
      type: 'call',
      index: callMatch.index,
      data: { varName, functionName, match: callMatch[0] }
    });
  }
  
  // 收集端口检查
  let portMatch;
  while ((portMatch = portCheckRegex.exec(body)) !== null) {
    positions.push({
      type: 'portCheck',
      index: portMatch.index,
      data: { port: portMatch[1] }
    });
  }
  
  // 收集循环
  let whileMatch;
  while ((whileMatch = whileRegex.exec(body)) !== null) {
    positions.push({
      type: 'while',
      index: whileMatch.index,
      data: {}
    });
  }
  
  // 收集 continue 和 break
  const continueRegex = /\bcontinue\s*;/g;
  const breakRegex = /\bbreak\s*;/g;
  
  let continueMatch;
  while ((continueMatch = continueRegex.exec(body)) !== null) {
    positions.push({
      type: 'continue',
      index: continueMatch.index,
      data: {}
    });
  }
  
  let breakMatch;
  while ((breakMatch = breakRegex.exec(body)) !== null) {
    positions.push({
      type: 'break',
      index: breakMatch.index,
      data: {}
    });
  }
  
  // 按位置排序
  positions.sort((a, b) => a.index - b.index);
  
  // 处理简单的顺序执行
  const calls = positions.filter(p => p.type === 'call');
  
  if (calls.length > 0 && positions.every(p => p.type === 'call')) {
    // 纯顺序执行，没有分支和循环
    for (let i = 0; i < calls.length - 1; i++) {
      const source = calls[i].data.functionName;
      const target = calls[i + 1].data.functionName;
      
      edges.push({
        source,
        target,
        sourceHandle: 'default'
      });
    }
    return;
  }
  
  // 处理复杂的控制流
  let prevCall: string | undefined = context.prevNode;
  
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    
    if (pos.type === 'call') {
      const functionName = pos.data.functionName;
      const varName = pos.data.varName;
      
      // 检查是否是带返回值的调用（可能有分支）
      if (varName) {
        // 先创建从前一个节点到当前节点的边
        if (prevCall) {
          edges.push({
            source: prevCall,
            target: functionName,
            sourceHandle: 'default'
          });
        }
        
        // 查找后续的 if (__port__ === "xxx") 块
        const portChecks: Array<{ port: string; block: string }> = [];
        let defaultBlock = '';
        
        // 简单解析：查找紧跟的 if (__r_xxx__ !== undefined && __r_xxx__ !== "default") 块
        const afterCall = body.substring(pos.index + pos.data.match.length);
        const branchCheckRegex = new RegExp(`if\\s*\\(\\s*${varName}\\s*!==\\s*undefined\\s*&&\\s*${varName}\\s*!==\\s*["']default["']\\s*\\)\\s*\\{`);
        const branchMatch = afterCall.match(branchCheckRegex);
        
        if (branchMatch) {
          // 提取分支块
          const branchStart = branchMatch.index! + branchMatch[0].length;
          const branchBlock = extractBlock(afterCall, branchStart);
          
          // 从分支块中提取各个端口的处理
          const portIfRegex = /if\s*\(\s*__port__\s*===\s*["'](\w+)["']\s*\)\s*\{/g;
          let portIfMatch;
          
          while ((portIfMatch = portIfRegex.exec(branchBlock)) !== null) {
            const port = portIfMatch[1];
            const portBlockStart = portIfMatch.index + portIfMatch[0].length;
            const portBlock = extractBlock(branchBlock, portBlockStart);
            portChecks.push({ port, block: portBlock });
          }
          
          // 提取 else 块（default 路径）
          const elseMatch = afterCall.match(/\}\s*else\s*\{/);
          if (elseMatch) {
            const elseStart = elseMatch.index! + elseMatch[0].length;
            defaultBlock = extractBlock(afterCall, elseStart);
          }
        }
        
        // 为每个端口创建边
        for (const { port, block } of portChecks) {
          const targetCalls = extractFunctionCalls(block);
          
          for (const target of targetCalls) {
            edges.push({
              source: functionName,
              target,
              sourceHandle: port,
              isLoop: context.inLoop && port === 'loop'
            });
          }
        }
        
        // 处理 default 路径
        if (defaultBlock) {
          const targetCalls = extractFunctionCalls(defaultBlock);
          
          for (const target of targetCalls) {
            edges.push({
              source: functionName,
              target,
              sourceHandle: 'default'
            });
          }
        } else if (!branchMatch) {
          // 如果没有分支检查块，查找下一个函数调用并创建 default 边
          const remainingBody = body.substring(pos.index + pos.data.match.length);
          const nextCallMatch = remainingBody.match(/await\s+(\w+)\s*\(\s*\)/);
          
          if (nextCallMatch) {
            const nextFunctionName = nextCallMatch[1];
            if (!nextFunctionName.startsWith('__')) {
              edges.push({
                source: functionName,
                target: nextFunctionName,
                sourceHandle: 'default'
              });
            }
          }
        }
        
        prevCall = functionName;
      } else {
        // 无返回值的简单调用
        if (prevCall) {
          edges.push({
            source: prevCall,
            target: functionName,
            sourceHandle: 'default'
          });
        }
        
        prevCall = functionName;
      }
    } else if (pos.type === 'while') {
      // 处理循环
      const whileStart = pos.index + body.substring(pos.index).indexOf('{') + 1;
      const whileBlock = extractBlock(body, whileStart);
      const whileEnd = whileStart + whileBlock.length;  // 绝对位置
      
      // 查找循环块中的第一个节点函数调用（循环节点本身）
      const firstCall = extractFunctionCalls(whileBlock)[0];
      
      if (firstCall && prevCall) {
        edges.push({
          source: prevCall,
          target: firstCall,
          sourceHandle: 'default'
        });
      }
      
      // 解析while循环体中的端口路由
      // 查找 if (__port__ === "xxx") 块
      const portCheckRegex = /if\s*\(\s*__port__\s*===\s*["'](\w+)["']\s*\)\s*\{/g;
      let portMatch;
      
      while ((portMatch = portCheckRegex.exec(whileBlock)) !== null) {
        const port = portMatch[1];
        const portBlockStart = portMatch.index + portMatch[0].length;
        const portBlock = extractBlock(whileBlock, portBlockStart);
        
        // 提取该端口块中的目标节点
        const targetCalls = extractFunctionCalls(portBlock);
        
        for (const targetCall of targetCalls) {
          if (firstCall) {
            edges.push({
              source: firstCall,
              target: targetCall,
              sourceHandle: port,
              isLoop: port === 'loop' // 标记loop端口
            });
          }
        }
      }
      
      // 查找循环后的第一个调用（退出循环后的节点）
      const afterWhileStart = pos.index + whileBlock.length + 100;
      const afterWhile = body.substring(afterWhileStart);
      const afterCalls = extractFunctionCalls(afterWhile);
      
      if (afterCalls.length > 0 && firstCall) {
        // 从循环节点到循环后的调用（exit 边）
        edges.push({
          source: firstCall,
          target: afterCalls[0],
          sourceHandle: 'exit'
        });
      }
      
      // 跳过while块内的所有positions，避免重复处理
      // whileEnd 是while块结束的绝对位置
      while (i + 1 < positions.length && positions[i + 1].index < whileEnd) {
        i++;
      }
      
      prevCall = firstCall;
    }
  }
}

/**
 * 提取代码块（匹配花括号）
 */
function extractBlock(text: string, startIndex: number): string {
  let braceCount = 1;
  let endIndex = startIndex;
  
  for (let i = startIndex; i < text.length; i++) {
    if (text[i] === '{') {
      braceCount++;
    } else if (text[i] === '}') {
      braceCount--;
      if (braceCount === 0) {
        endIndex = i;
        break;
      }
    }
  }
  
  return text.substring(startIndex, endIndex);
}

/**
 * 从代码块中提取所有节点函数调用
 */
function extractFunctionCalls(block: string): string[] {
  const calls: string[] = [];
  const callRegex = /await\s+(\w+)\s*\(\s*\)/g;
  let match;
  
  while ((match = callRegex.exec(block)) !== null) {
    const functionName = match[1];
    
    // 排除运行时函数
    if (!functionName.startsWith('__')) {
      calls.push(functionName);
    }
  }
  
  return calls;
}

// ==================== 主函数 ====================

/**
 * 解析 JS 文件
 * @param jsContent JS 文件内容
 * @returns 解析结果
 */
export function parseJsFile(jsContent: string): ParseResult {
  try {
    const vars = parseVarsMap(jsContent);
    const nodes = parseNodeFunctions(jsContent);
    const edges = parseMainEdges(jsContent);
    
    return {
      nodes,
      edges,
      vars
    };
  } catch (error) {
    console.error('解析 JS 文件时出错:', error);
    
    // 返回空结果而非崩溃
    return {
      nodes: [],
      edges: [],
      vars: []
    };
  }
}
