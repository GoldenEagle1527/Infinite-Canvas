import type { InlineInputVariable, CompileError } from "./types";

/**
 * 将节点 ID 转换为合法的 JS 标识符
 * 替换 `-`、`.`、空格等特殊字符为 `_`
 */
export function sanitizeNodeId(nodeId: string): string {
  // 替换所有非字母数字下划线字符为 _
  return nodeId.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * 从用户代码中提取 main 函数体（花括号内的内容）
 *
 * 支持以下格式：
 * - `function main(...) { ... }`
 * - `async function main(...) { ... }`
 *
 * @param code - 用户编写的完整代码
 * @returns 函数体内容字符串（不含外层花括号），若提取失败则返回 null
 */
export function extractMainFunctionBody(code: string): string | null {
  if (!code || !code.trim()) {
    return null;
  }

  // 匹配 (async) function main(...) { 的开始位置
  const pattern = /(?:async\s+)?function\s+main\s*\([^)]*\)\s*\{/;
  const match = code.match(pattern);
  if (!match || match.index === undefined) {
    return null;
  }

  // 找到函数体开始的花括号位置
  const openBraceIndex = match.index + match[0].length - 1;

  // 向后扫描，找到匹配的关闭花括号
  let depth = 0;
  let i = openBraceIndex;
  for (; i < code.length; i++) {
    if (code[i] === "{") {
      depth++;
    } else if (code[i] === "}") {
      depth--;
      if (depth === 0) {
        break;
      }
    }
  }

  if (depth !== 0) {
    // 花括号不匹配
    return null;
  }

  // 提取花括号内的内容（不含头尾花括号）
  const body = code.slice(openBraceIndex + 1, i);
  return body;
}

/**
 * 根据输入变量配置生成赋值语句列表
 *
 * 生成规则：
 * - upstream  → `const xxx = node_{上游nodeId}_map["变量名"];`
 * - env       → `const xxx = env["变量名"];`
 * - threadVar → `const xxx = threadVars["变量名"];`
 * - manual    → `const xxx = JSON.parse('值');` 或字面量赋值
 *
 * @param inputVars - 输入变量配置数组
 * @param _nodeId   - 当前节点 ID（保留参数，供未来扩展使用）
 * @returns 赋值语句字符串数组
 */
export function generateInputVarStatements(
  inputVars: InlineInputVariable[],
  _nodeId: string,
): string[] {
  const statements: string[] = [];

  for (const iv of inputVars) {
    const varName = iv.name;
    const source = iv.source;

    switch (source.type) {
      case "upstream": {
        const sanitizedUpstreamId = sanitizeNodeId(source.nodeId);
        const escapedVarName = source.variableName
          .replace(/\\/g, "\\\\")
          .replace(/"/g, '\\"');
        statements.push(
          `const ${varName} = node_${sanitizedUpstreamId}_map["${escapedVarName}"];`,
        );
        break;
      }

      case "env": {
        const escapedEnvName = source.variableName
          .replace(/\\/g, "\\\\")
          .replace(/"/g, '\\"');
        statements.push(`const ${varName} = env["${escapedEnvName}"];`);
        break;
      }

      case "manual": {
        const rawValue = source.value;
        // 尝试判断是否为合法 JSON
        let parsedOk = false;
        try {
          JSON.parse(rawValue);
          parsedOk = true;
        } catch {
          parsedOk = false;
        }

        if (parsedOk) {
          // 合法 JSON，使用 JSON.parse 解析（保留原始语义）
          const escapedValue = rawValue
            .replace(/\\/g, "\\\\")
            .replace(/'/g, "\\'");
          statements.push(`const ${varName} = JSON.parse('${escapedValue}');`);
        } else {
          // 非 JSON，作为字符串字面量处理
          const escapedValue = rawValue
            .replace(/\\/g, "\\\\")
            .replace(/`/g, "\\`")
            .replace(/\$\{/g, "\\${");
          statements.push(`const ${varName} = \`${escapedValue}\`;`);
        }
        break;
      }
    }
  }

  return statements;
}

/**
 * 完整的节点代码转换
 *
 * 步骤：
 * 1. 提取 main 函数体
 * 2. 生成输入变量赋值语句
 * 3. 在函数体顶部插入赋值语句
 * 4. 包装为 `async function node_{nodeId}() { ... }`
 *
 * @param nodeId    - 节点 ID
 * @param code      - 用户编写的代码（包含 main 函数）
 * @param inputVars - 节点输入变量配置
 * @returns 转换后的代码字符串和可能的编译错误
 */
export function transformNodeCode(
  nodeId: string,
  nodeName: string,
  code: string,
  inputVars: InlineInputVariable[],
): { transformedCode: string; errors: CompileError[] } {
  const errors: CompileError[] = [];
  const sanitizedId = sanitizeNodeId(nodeId);
  const funcName = `node_${sanitizedId}`;

  // event-start 节点：没有用户代码，生成空函数
  if (!code || !code.trim()) {
    const transformedCode = `async function ${funcName}() {\n  // event-start 节点，无用户代码\n}`;
    return { transformedCode, errors };
  }

  // 提取 main 函数体
  const body = extractMainFunctionBody(code);
  if (body === null) {
    errors.push({
      nodeId,
      nodeName,
      message: `无法从节点代码中提取 main 函数体，请确保代码包含 "function main(...) { ... }" 或 "async function main(...) { ... }" 格式`,
    });
    // 降级处理：生成空函数体
    const transformedCode = `async function ${funcName}() {\n  // 代码提取失败，请检查 main 函数格式\n}`;
    return { transformedCode, errors };
  }

  // 生成输入变量赋值语句
  const inputStatements = generateInputVarStatements(inputVars, nodeId);

  // 构建最终函数代码
  // 格式：
  //   async function node_xxx() {
  //     // --- 输入变量绑定 ---
  //     const varA = node_upstream_map["varA"];
  //     const varB = env["varB"];
  //     // --- 用户代码 ---
  //     <原始函数体>
  //     // --- 存储输出 ---
  //     // (输出存储由运行时负责，此处仅保留 return 语义)
  //   }
  const inputSection =
    inputStatements.length > 0
      ? `  // --- 输入变量绑定 ---\n  ${inputStatements.join("\n  ")}\n\n`
      : "";

  const transformedCode = [
    `async function ${funcName}() {`,
    inputSection,
    `  // --- 用户代码 ---`,
    // 将函数体按行分割，添加两个空格缩进
    body
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n"),
    `}`,
  ].join("\n");

  return { transformedCode, errors };
}
