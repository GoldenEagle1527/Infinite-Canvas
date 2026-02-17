import { useState } from 'react';
import { useProjectStores, useProjectExecutionStore } from '@/store/ProjectStoreContext';
import { executeFlow, stopFlow } from '@/engine/executor';
import GlobalVariablesPanel from '@/components/GlobalVariables/GlobalVariablesPanel';
import { ExecutionLog } from '@/components/ExecutionControls/ExecutionLog';
import PublishModal from '@/components/VersionControl/PublishModal';
import VersionHistoryModal from '@/components/VersionControl/VersionHistoryModal';
import styles from './FloatingMenu.module.css';

export default function FloatingMenu() {
  const [showGlobalVars, setShowGlobalVars] = useState(false);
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
          className={`${styles.menuItem} ${showGlobalVars ? styles.active : ''}`}
          onClick={() => setShowGlobalVars(true)}
          data-tooltip="环境变量"
        >
          <span className={styles.icon}>𝑥</span>
        </button>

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

      {showGlobalVars && (
        <GlobalVariablesPanel onClose={() => setShowGlobalVars(false)} />
      )}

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
