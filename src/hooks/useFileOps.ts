import { useCallback } from 'react';
import { useProjectStores } from '@/store/ProjectStoreContext';
import { generateFullJsFile } from '@/utils/jsFileUpdater';
import type { ParsedNode } from '@/utils/jsFileParser';

/**
 * 文件操作 Hook
 * - saveFlow: 获取 jsFileContent 并保存为 JS 文件
 * - loadFlow: 加载 JS 文件并调用 flowStore.loadFromJsFile()
 * - newFlow: 生成新的空 JS 文件
 */
export function useFileOps() {
  const { flowStore, historyStore } = useProjectStores();
  
  const saveFlow = useCallback(async (): Promise<boolean> => {
    const { jsFileContent } = flowStore.getState();

    if (window.electronAPI?.saveFlow) {
      const result = await window.electronAPI.saveFlow(jsFileContent);
      return result !== null;
    }

    // 非 Electron 环境：下载为文件
    const blob = new Blob([jsFileContent], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flow.js';
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }, [flowStore]);

  const loadFlow = useCallback(async (): Promise<boolean> => {
    let jsContent: string | null = null;

    if (window.electronAPI?.loadFlow) {
      jsContent = await window.electronAPI.loadFlow();
    } else {
      // 非 Electron 环境：通过 file input 读取
      jsContent = await new Promise<string | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.js';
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

    if (!jsContent) return false;

    try {
      // 清空历史
      historyStore.getState().clearHistory();
      // 加载 JS 文件内容
      flowStore.getState().loadFromJsFile(jsContent);
      return true;
    } catch (error) {
      console.error('Failed to load JS file:', error);
      return false;
    }
  }, [flowStore, historyStore]);

  const newFlow = useCallback(() => {
    historyStore.getState().clearHistory();
    // 使用 generateFullJsFile 生成新的空 JS 文件（包含默认 event-start 节点和完整运行时 API）
    const defaultEventStart: ParsedNode = {
      id: 'event_start',
      label: '事件开始',
      nodeType: 'event-start',
      position: { x: 100, y: 200 },
      code: '',
      fullCode: '',
      dynamicPorts: [],
      jumpConfig: undefined, // jump 节点配置（jump 节点专用）
    };
    const emptyJsContent = generateFullJsFile([defaultEventStart], [], [], [], []);
    flowStore.getState().loadFromJsFile(emptyJsContent);
  }, [flowStore, historyStore]);

  return { saveFlow, loadFlow, newFlow };
}
