import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { serializeFlow, deserializeFlow } from '@/utils/serialization';

/**
 * 文件操作 Hook
 * - saveFlow: 序列化当前状态 -> 调用 electronAPI.saveFlow
 * - loadFlow: 调用 electronAPI.loadFlow -> 反序列化 -> 设置 store
 * - newFlow: 清空当前状态
 */
export function useFileOps() {
  const saveFlow = useCallback(async (): Promise<boolean> => {
    const { nodes, edges, environmentVariables } = useFlowStore.getState();
    // 使用默认 viewport，实际使用时可从 ReactFlow 实例获取
    const viewport = { x: 0, y: 0, zoom: 1 };
    const json = serializeFlow(nodes, edges, environmentVariables, viewport);

    if (window.electronAPI?.saveFlow) {
      const result = await window.electronAPI.saveFlow(json);
      return result !== null;
    }

    // 非 Electron 环境：下载为文件
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flow.json';
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }, []);

  const loadFlow = useCallback(async (): Promise<boolean> => {
    let json: string | null = null;

    if (window.electronAPI?.loadFlow) {
      json = await window.electronAPI.loadFlow();
    } else {
      // 非 Electron 环境：通过 file input 读取
      json = await new Promise<string | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => resolve(null);
          reader.readAsText(file);
        };
        input.click();
      });
    }

    if (!json) return false;

    try {
      const doc = deserializeFlow(json);
      // 清空历史
      useHistoryStore.getState().clearHistory();
      // 设置 flow
      useFlowStore.getState().setFlow(doc.nodes, doc.edges, doc.environmentVariables);
      return true;
    } catch {
      console.error('Failed to load flow document');
      return false;
    }
  }, []);

  const newFlow = useCallback(() => {
    useHistoryStore.getState().clearHistory();
    useFlowStore.getState().setFlow([], []);
  }, []);

  return { saveFlow, loadFlow, newFlow };
}
