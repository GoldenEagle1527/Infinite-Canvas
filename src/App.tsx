import { useTabStore } from './store/useTabStore';
import { useTheme } from './hooks/useTheme';
import TabBar from './components/TabBar/TabBar';
import StartScreen from './components/StartScreen/StartScreen';
import ProjectCanvas from './components/ProjectCanvas/ProjectCanvas';
import Dashboard from './components/Dashboard/Dashboard';
import ToastContainer from './components/Toast/Toast';
import styles from './App.module.css';

export default function App() {
  const tabs = useTabStore((s) => s.tabs);
  const activeTabId = useTabStore((s) => s.activeTabId);

  // 初始化主题（跟随系统）
  useTheme();

  return (
    <div className={styles.app}>
      <TabBar />
      <div className={styles.content}>
        {tabs.map((tab) => {
          // 只渲染活动标签页的内容，避免多个画布实例同时挂载
          if (tab.id !== activeTabId) {
            return null;
          }

          return (
            <div
              key={tab.id}
              className={styles.tabPanel}
            >
              {tab.type === 'home' ? (
                <StartScreen />
              ) : tab.type === 'dashboard' ? (
                <Dashboard />
              ) : (
                <ProjectCanvas projectId={tab.projectId!} />
              )}
            </div>
          );
        })}
      </div>
      {/* Toast 通知容器 - 全局挂载 */}
      <ToastContainer />
    </div>
  );
}
