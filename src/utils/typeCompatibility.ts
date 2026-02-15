import type { VariableType } from '@/types';

export type CompatibilityLevel = 'full' | 'partial' | 'incompatible';

/**
 * 检查类型兼容性
 * @param targetType - 目标类型(输入变量要求的类型)
 * @param sourceType - 源类型(上游节点或全局变量的类型)
 * @returns 兼容性级别
 */
export function checkTypeCompatibility(
  targetType: VariableType,
  sourceType: VariableType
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
  
  // array 和 set 之间的部分兼容
  if (
    (targetType === 'array' && sourceType === 'set') ||
    (targetType === 'set' && sourceType === 'array')
  ) {
    return 'partial';
  }
  
  // object 和 map 之间的部分兼容
  if (
    (targetType === 'object' && sourceType === 'map') ||
    (targetType === 'map' && sourceType === 'object')
  ) {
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
