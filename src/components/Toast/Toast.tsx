/**
 * Toast 通知组件
 * 显示各种类型的临时通知消息
 */

import { useToastStore, type Toast as ToastType } from './useToast';
import styles from './Toast.module.css';

/**
 * Toast 图标映射
 */
const ICONS = {
  success: '✓',
  error: '✕',
  warning: '⚠',
  info: 'ℹ',
};

/**
 * 单个 Toast 项组件
 */
function ToastItem({ toast }: { toast: ToastType }) {
  const removeToast = useToastStore((state) => state.removeToast);

  return (
    <div className={`${styles.toast} ${styles[toast.type]}`}>
      <div className={`${styles.icon} ${styles[toast.type]}`}>
        {ICONS[toast.type]}
      </div>
      <div className={styles.content}>
        <div className={styles.message}>{toast.message}</div>
      </div>
      <button
        className={styles.closeButton}
        onClick={() => removeToast(toast.id)}
        aria-label="关闭"
      >
        ×
      </button>
    </div>
  );
}

/**
 * Toast 容器组件 - 在应用根组件中挂载
 */
export default function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className={styles.toastContainer}>
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
