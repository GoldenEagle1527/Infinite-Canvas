import type { FlowNode, FlowEdge, FlowDocument, GlobalVariable } from '@/types';

/**
 * 将当前 flow 状态序列化为 FlowDocument JSON 字符串
 */
export function serializeFlow(
  nodes: FlowNode[],
  edges: FlowEdge[],
  environmentVariables: GlobalVariable[],
  viewport: { x: number; y: number; zoom: number },
  name: string = 'Untitled Flow',
): string {
  const doc: FlowDocument = {
    version: '2.0.0',
    nodes,
    edges,
    environmentVariables,
    viewport,
    metadata: {
      name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  };
  return JSON.stringify(doc, null, 2);
}

/**
 * 将 JSON 字符串反序列化为 FlowDocument
 */
export function deserializeFlow(json: string): FlowDocument {
  const doc = JSON.parse(json) as FlowDocument;

  // 基础校验
  if (!doc.version || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) {
    throw new Error('Invalid FlowDocument format: missing required fields');
  }

  if (!doc.viewport) {
    doc.viewport = { x: 0, y: 0, zoom: 1 };
  }

  if (!doc.metadata) {
    doc.metadata = {
      name: 'Untitled Flow',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  if (!doc.environmentVariables) {
    doc.environmentVariables = [];
  }

  // 迁移：将旧的 loop 节点转换为 normal 节点（保留此迁移，因为可能有更老的文件）
  for (const node of doc.nodes) {
    if ((node.data as any).nodeType === 'loop') {
      node.data.nodeType = 'normal';
      delete (node.data as any).loopConfig;
      node.data.code = '// 此节点从循环节点迁移而来，请重新配置\n';
    }

    // 兼容性处理：为变量添加 description 和 required 字段默认值
    if (node.data.inputVars) {
      node.data.inputVars = node.data.inputVars.map((v) => ({
        ...v,
        description: v.description ?? '',
        required: v.required ?? false,
      }));
    }

    if (node.data.outputVars) {
      node.data.outputVars = node.data.outputVars.map((v) => ({
        ...v,
        description: v.description ?? '',
      }));
    }

    if (node.data.threadVariables) {
      node.data.threadVariables = node.data.threadVariables.map((v) => ({
        ...v,
        description: v.description ?? '',
      }));
    }

    if (node.data.threadOutVars) {
      node.data.threadOutVars = node.data.threadOutVars.map((v) => ({
        ...v,
        description: v.description ?? '',
      }));
    }
  }

  return doc;
}
