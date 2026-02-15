import { useEffect } from 'react';
import { ReactFlowProvider } from 'reactflow';
import Canvas from './components/Canvas/Canvas';
import SettingsPanel from './components/SettingsPanel/SettingsPanel';
import FloatingMenu from './components/FloatingMenu/FloatingMenu';
import StartScreen from './components/StartScreen/StartScreen';
import { useTheme } from './hooks/useTheme';
import { useKeyboard } from './hooks/useKeyboard';
import { useProjectFileOps } from './hooks/useProjectFileOps';
import { useAutoSave } from './hooks/useAutoSave';
import { useAppStore } from './store/useAppStore';
import { useFlowStore } from './store/useFlowStore';
import { useHistoryStore } from './store/useHistoryStore';
import styles from './App.module.css';

export default function App() {
  const currentView = useAppStore((state) => state.currentView);

  // 初始化主题（跟随系统）
  useTheme();

  // 注册全局快捷键
  useKeyboard();

  // 项目文件操作 hook
  const { newFlow, saveFlow } = useProjectFileOps();

  // 自动保存（仅在画布视图中启用）
  useAutoSave();

  // 监听 Electron 菜单命令
  useEffect(() => {
    if (!window.electronAPI?.onMenuCommand) return;

    const cleanup = window.electronAPI.onMenuCommand((command: string) => {
      switch (command) {
        case 'new-flow':
          newFlow();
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
  }, [newFlow, saveFlow]);

  // 根据当前视图渲染不同内容
  if (currentView === 'start') {
    return <StartScreen />;
  }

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
