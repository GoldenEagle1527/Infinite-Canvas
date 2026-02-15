import { useEffect, useCallback, useRef } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import type { FlowNode } from '@/types';

/**
 * 快捷键 Hook
 * - Ctrl+Z: 撤销
 * - Ctrl+Shift+Z / Ctrl+Y: 重做
 * - Delete/Backspace: 删除选中节点
 * - Ctrl+C: 复制选中节点
 * - Ctrl+V: 粘贴节点
 * - Ctrl+A: 全选节点
 */
export function useKeyboard() {
  const clipboardRef = useRef<FlowNode[]>([]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // 如果焦点在输入框内，不拦截快捷键
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return;
      }

      const isCtrlOrMeta = e.ctrlKey || e.metaKey;

      // Ctrl+Z: 撤销
      if (isCtrlOrMeta && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        const { nodes, edges } = useFlowStore.getState();
        const entry = useHistoryStore.getState().undo();
        if (entry) {
          // 将当前状态推入 future
          useHistoryStore.setState((state) => ({
            future: [...state.future, { nodes, edges }],
          }));
          useFlowStore.getState().setFlow(entry.nodes, entry.edges);
        }
        return;
      }

      // Ctrl+Shift+Z 或 Ctrl+Y: 重做
      if (
        (isCtrlOrMeta && e.shiftKey && e.key === 'z') ||
        (isCtrlOrMeta && e.key === 'y')
      ) {
        e.preventDefault();
        const { nodes, edges } = useFlowStore.getState();
        const entry = useHistoryStore.getState().redo();
        if (entry) {
          // 将当前状态推入 past
          useHistoryStore.setState((state) => ({
            past: [...state.past, { nodes, edges }],
          }));
          useFlowStore.getState().setFlow(entry.nodes, entry.edges);
        }
        return;
      }

      // Delete / Backspace: 删除选中节点
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const { nodes, edges, removeNode } = useFlowStore.getState();
        const selectedNodes = nodes.filter((n) => n.selected);
        if (selectedNodes.length > 0) {
          // 记录历史
          useHistoryStore.getState().pushHistory({ nodes, edges });
          selectedNodes.forEach((n) => removeNode(n.id));
        }
        return;
      }

      // Ctrl+C: 复制选中节点
      if (isCtrlOrMeta && e.key === 'c') {
        e.preventDefault();
        const { nodes } = useFlowStore.getState();
        const selectedNodes = nodes.filter((n) => n.selected);
        if (selectedNodes.length > 0) {
          clipboardRef.current = selectedNodes.map((n) => ({
            ...n,
            data: { ...n.data },
          }));
        }
        return;
      }

      // Ctrl+V: 粘贴节点
      if (isCtrlOrMeta && e.key === 'v') {
        e.preventDefault();
        if (clipboardRef.current.length > 0) {
          const { nodes, edges } = useFlowStore.getState();
          // 记录历史
          useHistoryStore.getState().pushHistory({ nodes, edges });
          const nodeIds = clipboardRef.current.map((n) => n.id);
          useFlowStore.getState().duplicateNodes(nodeIds);
        }
        return;
      }

      // Ctrl+A: 全选
      if (isCtrlOrMeta && e.key === 'a') {
        e.preventDefault();
        const { nodes } = useFlowStore.getState();
        const selectAllChanges = nodes.map((n) => ({
          id: n.id,
          type: 'select' as const,
          selected: true,
        }));
        useFlowStore.getState().onNodesChange(selectAllChanges);
        return;
      }
    },
    [],
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}
