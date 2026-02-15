import { useEffect } from 'react';
import { ReactFlowProvider } from 'reactflow';
import Canvas from './components/Canvas/Canvas';
import SettingsPanel from './components/SettingsPanel/SettingsPanel';
import FloatingMenu from './components/FloatingMenu/FloatingMenu';
import { useTheme } from './hooks/useTheme';
import { useKeyboard } from './hooks/useKeyboard';
import { useFileOps } from './hooks/useFileOps';
import { useFlowStore } from './store/useFlowStore';
import { useHistoryStore } from './store/useHistoryStore';
import styles from './App.module.css';

export default function App() {
  // 初始化主题（跟随系统）
  useTheme();

  // 注册全局快捷键
  useKeyboard();

  // 文件操作 hook
  const { newFlow, loadFlow, saveFlow } = useFileOps();

  // 监听 Electron 菜单命令
  useEffect(() => {
    if (!window.electronAPI?.onMenuCommand) return;

    const cleanup = window.electronAPI.onMenuCommand((command: string) => {
      switch (command) {
        case 'new-flow':
          newFlow();
          break;
        case 'open-flow':
          void loadFlow();
          break;
        case 'save-flow':
          void saveFlow();
          break;
        case 'undo': {
          const { nodes, edges } = useFlowStore.getState();
          const entry = useHistoryStore.getState().undo();
          if (entry) {
            useHistoryStore.setState((state) => ({
              future: [...state.future, { nodes, edges }],
            }));
            useFlowStore.getState().setFlow(entry.nodes, entry.edges);
          }
          break;
        }
        case 'redo': {
          const { nodes, edges } = useFlowStore.getState();
          const entry = useHistoryStore.getState().redo();
          if (entry) {
            useHistoryStore.setState((state) => ({
              past: [...state.past, { nodes, edges }],
            }));
            useFlowStore.getState().setFlow(entry.nodes, entry.edges);
          }
          break;
        }
      }
    });

    return cleanup;
  }, [newFlow, loadFlow, saveFlow]);

  return (
    <ReactFlowProvider>
      <div className={styles.app}>
        {/* 主画布区域 */}
        <div className={styles.canvasArea}>
          <Canvas />
          <FloatingMenu />
        </div>

        {/* 右侧设置面板 */}
        <SettingsPanel />
      </div>
    </ReactFlowProvider>
  );
}
