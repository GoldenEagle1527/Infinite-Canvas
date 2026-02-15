import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import { type ConditionConfig, HandlePosition } from '@/types';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
  config?: ConditionConfig;
}

const handleOptions = [
  { value: HandlePosition.TopLeft, label: '左上' },
  { value: HandlePosition.TopCenter, label: '上' },
  { value: HandlePosition.TopRight, label: '右上' },
  { value: HandlePosition.MiddleLeft, label: '左' },
  { value: HandlePosition.MiddleRight, label: '右' },
  { value: HandlePosition.BottomLeft, label: '左下' },
  { value: HandlePosition.BottomCenter, label: '下' },
  { value: HandlePosition.BottomRight, label: '右下' },
];

export default function ConditionSection({ nodeId, config }: Props) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  const currentConfig: ConditionConfig = config ?? {
    variableName: '',
    trueHandleId: '',
    falseHandleId: '',
  };

  const inputVars = useFlowStore(
    (s) => s.nodes.find((n) => n.id === nodeId)?.data.inputVars || [],
  );

  const handleUpdate = useCallback(
    (updates: Partial<ConditionConfig>) => {
      updateNodeData(nodeId, {
        conditionConfig: { ...currentConfig, ...updates },
      });
    },
    [nodeId, currentConfig, updateNodeData],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>条件配置</h3>

      <div className={styles.row}>
        <span className={styles.rowLabel}>条件变量</span>
        <div className={styles.rowContent}>
          <select
            className={styles.select}
            value={currentConfig.variableName}
            onChange={(e) => handleUpdate({ variableName: e.target.value })}
          >
            <option value="">请选择布尔变量</option>
            {inputVars.map((iv) => (
              <option key={iv.id} value={iv.name}>
                {iv.name} ({iv.type})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={styles.row}>
        <span className={styles.rowLabel}>True 端点</span>
        <div className={styles.rowContent}>
          <select
            className={styles.select}
            value={currentConfig.trueHandleId}
            onChange={(e) => handleUpdate({ trueHandleId: e.target.value })}
          >
            <option value="">请选择端口</option>
            {handleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} ({option.value})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={styles.row}>
        <span className={styles.rowLabel}>False 端点</span>
        <div className={styles.rowContent}>
          <select
            className={styles.select}
            value={currentConfig.falseHandleId}
            onChange={(e) => handleUpdate({ falseHandleId: e.target.value })}
          >
            <option value="">请选择端口</option>
            {handleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} ({option.value})
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
