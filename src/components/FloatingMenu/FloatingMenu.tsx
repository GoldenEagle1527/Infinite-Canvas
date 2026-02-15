import { useState } from 'react';
import { useExecutionStore } from '@/store/useExecutionStore';
import { executeFlow, stopFlow } from '@/engine/executor';
import GlobalVariablesPanel from '@/components/GlobalVariables/GlobalVariablesPanel';
import { ExecutionLog } from '@/components/ExecutionControls/ExecutionLog';
import styles from './FloatingMenu.module.css';

export default function FloatingMenu() {
  const [showGlobalVars, setShowGlobalVars] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  
  const isRunning = useExecutionStore((s) => s.isRunning);

  const handleRunToggle = () => {
    if (isRunning) {
      stopFlow();
    } else {
      executeFlow();
      setShowLogs(true); // 运行时自动显示日志
    }
  };

  return (
    <>
      <div className={styles.container}>
        <button 
          className={`${styles.menuItem} ${showGlobalVars ? styles.active : ''}`}
          onClick={() => setShowGlobalVars(true)}
          data-tooltip="全局变量"
        >
          <span className={styles.icon}>𝑥</span>
        </button>
        
        <button 
          className={`${styles.menuItem} ${showLogs ? styles.active : ''}`}
          onClick={() => setShowLogs(!showLogs)}
          data-tooltip="历史输出"
        >
          <span className={styles.icon}>📝</span>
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

      {/* 日志面板现在由状态控制显示 */}
      {showLogs && (
        <div style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 90
        }}>
          <ExecutionLog />
        </div>
      )}
    </>
  );
}
