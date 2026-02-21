import { useState } from 'react';
import { useProjectStores, useProjectExecutionStore } from '@/store/ProjectStoreContext';
import { executeFlow, stopFlow } from '@/engine/executor';
import { ExecutionLog } from '@/components/ExecutionControls/ExecutionLog';
import PublishModal from '@/components/VersionControl/PublishModal';
import VersionHistoryModal from '@/components/VersionControl/VersionHistoryModal';
import styles from './FloatingMenu.module.css';

/**
 * FloatingMenu - 浮动工具栏（适配新 JS 架构）
 * 
 * 变更：
 * - 移除全局变量按钮（VarsPanel 现在常驻显示在左侧）
 */
export default function FloatingMenu() {
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [showPublish, setShowPublish] = useState(false);
  
  const { flowStore, executionStore } = useProjectStores();
  const isRunning = useProjectExecutionStore((s) => s.isRunning);

  const handleRunToggle = () => {
    if (isRunning) {
      stopFlow(executionStore);
    } else {
      executeFlow(flowStore, executionStore);
    }
  };

  return (
    <>
      <div className={styles.container}>
        <button
          className={`${styles.menuItem} ${showVersionHistory ? styles.active : ''}`}
          onClick={() => setShowVersionHistory(true)}
          data-tooltip="历史版本"
        >
          <span className={styles.icon}>📋</span>
        </button>

        <button
          className={`${styles.publishButton} ${showPublish ? styles.active : ''}`}
          onClick={() => setShowPublish(true)}
          data-tooltip="发布版本"
        >
          <span className={styles.icon}>🚀</span>
        </button>

        <div style={{ width: 1, height: 24, backgroundColor: 'var(--border-color)', margin: '0 4px' }} />

        <button
          className={`${styles.runButton} ${isRunning ? styles.running : ''}`}
          onClick={handleRunToggle}
          data-tooltip={isRunning ? '停止执行' : '开始执行'}
        >
          <span className={styles.icon}>
            {isRunning ? <div className={styles.spinner} /> : '▶'}
          </span>
        </button>
      </div>

      {showVersionHistory && (
        <VersionHistoryModal onClose={() => setShowVersionHistory(false)} />
      )}

      {showPublish && (
        <PublishModal onClose={() => setShowPublish(false)} />
      )}

      {/* 终端面板常驻显示在底部 */}
      <ExecutionLog />
    </>
  );
}
