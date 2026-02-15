import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import type { LoopConfig } from '@/types';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
  config?: LoopConfig;
}

export default function LoopSection({ nodeId, config }: Props) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  const currentConfig: LoopConfig = config ?? {
    mode: 'count',
    countExpression: '10',
    whileExpression: '',
    iteratorVarName: 'i',
  };

  const handleUpdate = useCallback(
    (updates: Partial<LoopConfig>) => {
      updateNodeData(nodeId, {
        loopConfig: { ...currentConfig, ...updates },
      });
    },
    [nodeId, currentConfig, updateNodeData],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>循环配置</h3>

      {/* 循环模式选择 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>模式</span>
        <div className={styles.radioGroup}>
          <button
            className={currentConfig.mode === 'count' ? styles.radioBtnActive : styles.radioBtn}
            onClick={() => handleUpdate({ mode: 'count' })}
          >
            计数循环
          </button>
          <button
            className={currentConfig.mode === 'while' ? styles.radioBtnActive : styles.radioBtn}
            onClick={() => handleUpdate({ mode: 'while' })}
          >
            条件循环
          </button>
        </div>
      </div>

      {/* 根据模式显示不同输入 */}
      {currentConfig.mode === 'count' ? (
        <div className={styles.row}>
          <span className={styles.rowLabel}>次数</span>
          <div className={styles.rowContent}>
            <input
              className={styles.input}
              type="text"
              value={currentConfig.countExpression ?? ''}
              onChange={(e) => handleUpdate({ countExpression: e.target.value })}
              placeholder="循环次数表达式，如: 10"
            />
          </div>
        </div>
      ) : (
        <div className={styles.row}>
          <span className={styles.rowLabel}>条件</span>
          <div className={styles.rowContent}>
            <input
              className={styles.input}
              type="text"
              value={currentConfig.whileExpression ?? ''}
              onChange={(e) => handleUpdate({ whileExpression: e.target.value })}
              placeholder="继续条件表达式，如: i < arr.length"
            />
          </div>
        </div>
      )}

      {/* 迭代变量名 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>迭代变量</span>
        <div className={styles.rowContent}>
          <input
            className={styles.input}
            type="text"
            value={currentConfig.iteratorVarName}
            onChange={(e) => handleUpdate({ iteratorVarName: e.target.value })}
            placeholder="默认: i"
          />
        </div>
      </div>
    </div>
  );
}
