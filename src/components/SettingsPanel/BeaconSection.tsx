import { useCallback } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { BeaconConfig } from '@/types';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
  config?: BeaconConfig;
}

export default function BeaconSection({ nodeId, config }: Props) {
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);

  const currentConfig: BeaconConfig = config ?? {
    maxHits: 0,
  };

  const handleUpdate = useCallback(
    (updates: Partial<BeaconConfig>) => {
      updateNodeData(nodeId, {
        beaconConfig: { ...currentConfig, ...updates },
      });
    },
    [nodeId, currentConfig, updateNodeData],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>信标配置</h3>

      {/* 最大被跳转次数 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>最大使用次数</span>
        <div className={styles.rowContent}>
          <input
            className={styles.input}
            type="number"
            min={0}
            value={currentConfig.maxHits}
            onChange={(e) => handleUpdate({ maxHits: parseInt(e.target.value) || 0 })}
            placeholder="0 = 无限制"
          />
          <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
            0 表示无限制，达到上限时流程将报错
          </span>
        </div>
      </div>
    </div>
  );
}
