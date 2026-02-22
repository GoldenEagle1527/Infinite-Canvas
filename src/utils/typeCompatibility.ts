/**
 * typeCompatibility.ts - 类型兼容性检查工具
 *
 * 注意：此文件在新的 IO/Vars 架构中已废弃。
 * 新架构不再使用旧的 VariableType 系统。
 * IOField 类型为: 'string' | 'number' | 'boolean' | 'object' | 'array'
 *
 * 保留此文件以避免破坏可能的引用，但功能已简化。
 */

export type CompatibilityLevel = 'full' | 'partial' | 'incompatible';

/**
 * 检查类型兼容性（简化版，支持 IOField 类型）
 * @param targetType - 目标类型
 * @param sourceType - 源类型
 * @returns 兼容性级别
 */
export function checkTypeCompatibility(
  targetType: 'string' | 'number' | 'boolean' | 'object' | 'array',
  sourceType: 'string' | 'number' | 'boolean' | 'object' | 'array'
): CompatibilityLevel {
  // 相同类型完全兼容
  if (targetType === sourceType) {
    return 'full';
  }
  
  // string 目标可以接受任何类型 (可以通过 toString 转换)
  if (targetType === 'string') {
    return 'full';
  }
  
  // number 目标类型的特殊规则
  if (targetType === 'number') {
    if (sourceType === 'boolean') {
      // boolean -> number: true=1, false=0
      return 'full';
    }
    if (sourceType === 'string') {
      // string -> number: 可能转换失败
      return 'partial';
    }
  }
  
  // boolean 目标可以接受任何类型 (truthy/falsy 转换)
  if (targetType === 'boolean') {
    return 'partial';
  }
  
  // 其他情况不兼容
  return 'incompatible';
}

/**
 * 获取兼容性图标
 * @param level - 兼容性级别
 * @returns 对应的图标字符
 */
export function getCompatibilityIcon(level: CompatibilityLevel): string {
  switch (level) {
    case 'full':
      return '✓';
    case 'partial':
      return '⚠';
    case 'incompatible':
      return '✗';
  }
}
