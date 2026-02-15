import type { FlowNode, FlowEdge, FlowDocument, GlobalVariable } from '@/types';

/**
 * 将当前 flow 状态序列化为 FlowDocument JSON 字符串
 */
export function serializeFlow(
  nodes: FlowNode[],
  edges: FlowEdge[],
  globalVariables: GlobalVariable[],
  viewport: { x: number; y: number; zoom: number },
  name: string = 'Untitled Flow',
): string {
  const doc: FlowDocument = {
    version: '1.0.0',
    nodes,
    edges,
    globalVariables,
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

  if (!doc.globalVariables) {
    doc.globalVariables = [];
  }

  return doc;
}
