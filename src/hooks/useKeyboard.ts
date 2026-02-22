import { useEffect, useCallback, useRef } from 'react';
import { useProjectStores, useCurrentProjectId } from '@/store/ProjectStoreContext';
import { useTabStore } from '@/store/useTabStore';
import { validateJsFile } from '@/utils/nodeValidator';
import { useToast } from '@/components/Toast/useToast';
import type { FlowNode } from '@/types';

/**
 * 快捷键 Hook
 * - Ctrl+Z: 撤销
 * - Ctrl+Shift+Z / Ctrl+Y: 重做
 * - Delete/Backspace: 删除选中节点
 * - Ctrl+C: 复制选中节点
 * - Ctrl+V: 粘贴节点 / 导入 .js 文件
 * - Ctrl+A: 全选节点
 */
export function useKeyboard() {
  const { flowStore, historyStore } = useProjectStores();
  const currentProjectId = useCurrentProjectId();
  const activeTabId = useTabStore((s) => s.activeTabId);
  const clipboardRef = useRef<FlowNode[]>([]);
  const toast = useToast();

  // 检查当前画布是否为活动标签页
  const isActiveTab = activeTabId === `project-${currentProjectId}`;

  /**
   * 从系统剪贴板读取内容并尝试导入 .js 文件
   * 使用 navigator.clipboard API 异步读取剪贴板
   */
  const handleClipboardImport = useCallback(async () => {
    try {
      // 尝试读取剪贴板中的文件（Clipboard API 支持的情况）
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        try {
          const items = await navigator.clipboard.read();
          for (const item of items) {
            // 查找文本类型
            if (item.types.includes('text/plain')) {
              const blob = await item.getType('text/plain');
              const text = await blob.text();
              if (text && text.trim()) {
                const validationResult = validateJsFile(text, 'clipboard.js');
                if (validationResult.valid) {
                  historyStore.getState().clearHistory();
                  flowStore.getState().loadFromJsFile(validationResult.rebuiltContent!);
                  toast.success('导入成功', 3000);
                  return;
                } else {
                  toast.error(validationResult.errors[0] || '剪贴板内容校验失败', 6000);
                  return;
                }
              }
            }
          }
        } catch {
          // clipboard.read() 可能被拒绝权限，fallback 到 readText
        }
      }

      // Fallback: 尝试用 readText 读取纯文本
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          const validationResult = validateJsFile(text, 'clipboard.js');
          if (validationResult.valid) {
            historyStore.getState().clearHistory();
            flowStore.getState().loadFromJsFile(validationResult.rebuiltContent!);
            toast.success('导入成功', 3000);
          } else {
            toast.error(validationResult.errors[0] || '剪贴板内容校验失败', 6000);
          }
        }
      }
    } catch (error) {
      console.error('读取剪贴板失败:', error);
      toast.error('无法读取剪贴板内容');
    }
  }, [flowStore, historyStore, toast]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // 如果当前标签页不活动，不处理快捷键
      if (!isActiveTab) {
        return;
      }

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
        const { nodes, edges } = flowStore.getState();
        const entry = historyStore.getState().undo();
        if (entry) {
          // 将当前状态推入 future
          historyStore.setState((state) => ({
            future: [...state.future, { nodes, edges }],
          }));
          flowStore.getState().setFlow(entry.nodes, entry.edges);
        }
        return;
      }

      // Ctrl+Shift+Z 或 Ctrl+Y: 重做
      if (
        (isCtrlOrMeta && e.shiftKey && e.key === 'z') ||
        (isCtrlOrMeta && e.key === 'y')
      ) {
        e.preventDefault();
        const { nodes, edges } = flowStore.getState();
        const entry = historyStore.getState().redo();
        if (entry) {
          // 将当前状态推入 past
          historyStore.setState((state) => ({
            past: [...state.past, { nodes, edges }],
          }));
          flowStore.getState().setFlow(entry.nodes, entry.edges);
        }
        return;
      }

      // Delete / Backspace: 删除选中节点（event-start 不可删除）
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const { nodes, edges, removeNode } = flowStore.getState();
        const selectedNodes = nodes.filter(
          (n) => n.selected && n.data.nodeType !== 'event-start',
        );
        if (selectedNodes.length > 0) {
          // 记录历史
          historyStore.getState().pushHistory({ nodes, edges });
          selectedNodes.forEach((n) => removeNode(n.id));
        }
        return;
      }

      // Ctrl+C: 复制选中节点
      if (isCtrlOrMeta && e.key === 'c') {
        // 如果有文本被选中，允许默认的复制行为
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) {
          return;
        }

        e.preventDefault();
        const { nodes } = flowStore.getState();
        const selectedNodes = nodes.filter((n) => n.selected);
        if (selectedNodes.length > 0) {
          clipboardRef.current = selectedNodes.map((n) => ({
            ...n,
            data: { ...n.data },
          }));
        }
        return;
      }

      // Ctrl+V: 粘贴节点 或 导入 .js 文件
      if (isCtrlOrMeta && e.key === 'v') {
        // 如果内部剪贴板有复制的节点，执行粘贴节点
        if (clipboardRef.current.length > 0) {
          e.preventDefault();
          const { nodes, edges } = flowStore.getState();
          // 记录历史
          historyStore.getState().pushHistory({ nodes, edges });
          const nodeIds = clipboardRef.current.map((n) => n.id);
          flowStore.getState().duplicateNodes(nodeIds);
          return;
        }

        // 否则尝试从系统剪贴板读取 .js 文件内容
        // 不 preventDefault，让浏览器的 paste 事件触发后再处理
        // 通过 navigator.clipboard API 异步读取
        handleClipboardImport();
        return;
      }

      // Ctrl+A: 全选
      if (isCtrlOrMeta && e.key === 'a') {
        e.preventDefault();
        const { nodes } = flowStore.getState();
        const selectAllChanges = nodes.map((n) => ({
          id: n.id,
          type: 'select' as const,
          selected: true,
        }));
        flowStore.getState().onNodesChange(selectAllChanges);
        return;
      }
    },
    [flowStore, historyStore, handleClipboardImport, isActiveTab],
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}
