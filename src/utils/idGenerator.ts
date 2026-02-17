export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export function generateNodeId(): string {
  return `node-${generateId()}`;
}

export function generateEdgeId(): string {
  return `edge-${generateId()}`;
}

export function generateVarId(): string {
  return `var-${generateId()}`;
}

export function generateVersionId(projectId: string, versionNumber: number): string {
  return `wf-${projectId}-v${versionNumber}`;
}
