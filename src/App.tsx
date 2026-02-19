import { useTabStore } from './store/useTabStore';
import { useTheme } from './hooks/useTheme';
import TabBar from './components/TabBar/TabBar';
import StartScreen from './components/StartScreen/StartScreen';
import ProjectCanvas from './components/ProjectCanvas/ProjectCanvas';
import Dashboard from './components/Dashboard/Dashboard';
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
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={styles.tabPanel}
            style={{ display: tab.id === activeTabId ? 'flex' : 'none' }}
          >
            {tab.type === 'home' ? (
              <StartScreen />
            ) : tab.type === 'dashboard' ? (
              <Dashboard />
            ) : (
              <ProjectCanvas projectId={tab.projectId!} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
