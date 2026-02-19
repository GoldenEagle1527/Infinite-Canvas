import { useTabStore } from '@/store/useTabStore';
import styles from './TopNavBar.module.css';

interface TopNavBarProps {
  onOpenSettings: () => void;
}

export default function TopNavBar({ onOpenSettings }: TopNavBarProps) {
  return (
    <div className={styles.topNavBar}>
      <h1
        className={styles.title}
        onDoubleClick={() => {
          useTabStore.getState().openDashboardTab();
        }}
        title="双击打开仪表盘"
      >
        Infinite Canvas
      </h1>
      <button
        className={styles.settingsBtn}
        onClick={onOpenSettings}
        title="设置"
      >
        ⚙️
      </button>
    </div>
  );
}
