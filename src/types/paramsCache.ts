import type { ParameterInfo, FunctionSignature, ReturnKeyInfo } from '@/utils/functionParser';

/**
 * 单个节点的参数缓存
 */
export interface NodeParamsCache {
  nodeId: string;
  label: string;
  inputParams: ParameterInfo[];
  outputKeys: ReturnKeyInfo[];
  functionSignature: FunctionSignature;
}

/**
 * 参数缓存文件格式
 */
export interface ParamsCacheDocument {
  version: string;
  updatedAt: string;
  nodes: Record<string, NodeParamsCache>;
}
