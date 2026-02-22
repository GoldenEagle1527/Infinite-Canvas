/**
 * JS 文件校验器
 * 校验拖入的 .js 文件是否符合 flow.js 节点规范
 *
 * 安全策略：
 * - 仅信任外部文件的节点函数、连线关系(__graph__)、全局变量
 * - 固定模板（运行时 API、__main__、footer）全部用内置模板重新生成
 * - 不信任外部来源的任何模板代码
 */

import { parseJsFile } from './jsFileParser';
import { generateFullJsFile } from './jsFileUpdater';

/**
 * 校验结果
 */
export interface ValidationResult {
  /** 是否通过校验 */
  valid: boolean;
  /** 硬性错误（不可修复，直接拒绝） */
  errors: string[];
  /** 提示信息 */
  info: string[];
  /** 重建后的 JS 内容（总是重新生成，确保模板安全） */
  rebuiltContent?: string;
}

/**
 * 检查函数名是否合法（有效的 JavaScript 标识符）
 */
function isValidFunctionName(name: string): boolean {
  // JavaScript 标识符规则：以字母、下划线或 $ 开头，后续可跟字母、数字、下划线或 $
  const identifierRegex = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
  return identifierRegex.test(name);
}

/**
 * 校验并重建 JS 文件
 *
 * 安全策略：
 * 1. 仅提取外部文件的：节点函数（代码）、连线关系(__graph__)、全局变量
 * 2. 使用内置模板重新生成：运行时 API、__main__ 调度函数、footer
 * 3. 不信任外部来源的任何模板代码
 *
 * @param content JS 文件内容
 * @param fileName 文件名（用于错误提示）
 * @returns 校验结果
 */
export function validateJsFile(content: string, fileName: string): ValidationResult {
  const result: ValidationResult = {
    valid: false,
    errors: [],
    info: [],
  };

  // 1. 检查文件扩展名
  if (!fileName.toLowerCase().endsWith('.js')) {
    result.errors.push('仅支持 .js 文件格式');
    return result;
  }

  // 2. 尝试解析文件（提取节点、连线、变量）
  let parseResult;
  try {
    parseResult = parseJsFile(content);
  } catch (error) {
    result.errors.push(`文件解析失败: ${error instanceof Error ? error.message : String(error)}`);
    return result;
  }

  const { nodes, edges, inputSchema, outputSchema, varDeclarations } = parseResult;

  // 3. 检查是否有节点
  if (nodes.length === 0) {
    result.errors.push('文件中未找到有效的节点函数（需要带 @node JSDoc 标记的函数声明）');
    return result;
  }

  // 4. 检查是否有 event-start 节点
  const hasEventStart = nodes.some((node) => node.nodeType === 'event-start');
  if (!hasEventStart) {
    result.errors.push('缺少 event-start 类型的起始节点');
    return result;
  }

  // 5. 检查所有节点的函数名是否合法
  const invalidNodeNames: string[] = [];
  for (const node of nodes) {
    if (!isValidFunctionName(node.id)) {
      invalidNodeNames.push(node.id);
    }
  }
  if (invalidNodeNames.length > 0) {
    result.errors.push(
      `以下节点的函数名不是合法的 JavaScript 标识符: ${invalidNodeNames.join(', ')}`
    );
    return result;
  }

  // 6. 检查节点是否有重复的 ID
  const nodeIds = nodes.map((n) => n.id);
  const duplicateIds = nodeIds.filter((id, index) => nodeIds.indexOf(id) !== index);
  if (duplicateIds.length > 0) {
    result.errors.push(`存在重复的节点 ID: ${[...new Set(duplicateIds)].join(', ')}`);
    return result;
  }

  // 7. 检查节点位置是否合法
  for (const node of nodes) {
    if (
      typeof node.position.x !== 'number' ||
      typeof node.position.y !== 'number' ||
      isNaN(node.position.x) ||
      isNaN(node.position.y)
    ) {
      result.errors.push(`节点 ${node.id} 的位置坐标无效`);
      return result;
    }
  }

  // ===== 硬性校验通过，使用内置模板重建文件 =====

  // 8. 使用提取的节点、连线、变量 + 内置模板重新生成完整文件
  // 这样确保所有固定模板（运行时 API、__main__、footer）都是安全的
  try {
    result.rebuiltContent = generateFullJsFile(nodes, edges, inputSchema, outputSchema, varDeclarations);
    result.info.push(`已提取 ${nodes.length} 个节点、${edges.length} 条连线、${varDeclarations.length} 个变量`);
    result.info.push('已使用内置模板重新生成文件（运行时 API、__main__、footer）');
  } catch (error) {
    result.errors.push(
      `文件重建失败: ${error instanceof Error ? error.message : String(error)}`
    );
    return result;
  }

  // 9. 所有校验通过
  result.valid = true;
  return result;
}

/**
 * 便捷函数：获取人类可读的校验结果摘要
 */
export function getValidationSummary(result: ValidationResult): string {
  if (result.valid) {
    return `✓ 文件校验通过，已提取节点并重建`;
  }

  if (result.errors.length > 0) {
    return `✗ 校验失败: ${result.errors[0]}`;
  }

  return '✗ 校验失败: 未知错误';
}
