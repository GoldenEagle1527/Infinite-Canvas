import { useTabStore } from '@/store/useTabStore';
import styles from './TabBar.module.css';

export default function TabBar() {
  const tabs = useTabStore(s => s.tabs);
  const activeTabId = useTabStore(s => s.activeTabId);
  const setActiveTab = useTabStore(s => s.setActiveTab);
  const closeTab = useTabStore(s => s.closeTab);

  return (
    <div className={styles.tabBar}>
      {/* macOS 交通灯预留区域 */}
      <div className={styles.trafficLightSpacer} />
      
      <div className={styles.tabList}>
        {tabs.map(tab => (
          <div
            key={tab.id}
            className={`${styles.tab} ${tab.id === activeTabId ? styles.active : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <span className={styles.tabIcon}>
              {tab.type === 'home' ? '🏠' : tab.type === 'dashboard' ? '📊' : '📄'}
            </span>
            <span className={styles.tabTitle}>{tab.title}</span>
            {tab.type !== 'home' && (
              <button
                className={styles.closeBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                title="关闭标签页"
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
