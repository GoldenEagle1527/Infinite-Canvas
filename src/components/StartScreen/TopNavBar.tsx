import styles from './TopNavBar.module.css';

interface TopNavBarProps {
  onOpenSettings: () => void;
}

export default function TopNavBar({ onOpenSettings }: TopNavBarProps) {
  return (
    <div className={styles.topNavBar}>
      <h1 className={styles.title}>Infinite Canvas</h1>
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
