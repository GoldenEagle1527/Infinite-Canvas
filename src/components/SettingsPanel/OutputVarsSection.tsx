import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import type { VariableType } from '@/types';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
}

const VARIABLE_TYPES: { value: VariableType; label: string }[] = [
  { value: 'string', label: '字符串 (String)' },
  { value: 'number', label: '数字 (Number)' },
  { value: 'boolean', label: '布尔值 (Boolean)' },
  { value: 'object', label: '对象 (Object)' },
  { value: 'array', label: '数组 (Array)' },
  { value: 'map', label: 'Map' },
  { value: 'set', label: 'Set' },
];

export default function OutputVarsSection({ nodeId }: Props) {
  const nodes = useFlowStore((s) => s.nodes);
  const addOutputVar = useFlowStore((s) => s.addOutputVar);
  const removeOutputVar = useFlowStore((s) => s.removeOutputVar);
  const updateOutputVar = useFlowStore((s) => s.updateOutputVar);

  const currentNode = nodes.find((n) => n.id === nodeId);
  const outputVars = currentNode?.data.outputVars ?? [];

  const handleNameChange = useCallback(
    (varId: string, name: string) => {
      updateOutputVar(nodeId, varId, { name });
    },
    [nodeId, updateOutputVar],
  );

  const handleTypeChange = useCallback(
    (varId: string, type: VariableType) => {
      updateOutputVar(nodeId, varId, { type });
    },
    [nodeId, updateOutputVar],
  );

  const handleDescChange = useCallback(
    (varId: string, description: string) => {
      updateOutputVar(nodeId, varId, { description });
    },
    [nodeId, updateOutputVar],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>输出变量</h3>
      <div className={styles.scrollListOutput}>
        {outputVars.length === 0 && (
          <div className={styles.emptyHint}>暂无输出变量</div>
        )}
        {outputVars.map((v) => (
          <div key={v.id} className={styles.varItem}>
            <div className={styles.varItemHeader}>
              <input
                className={styles.inputSmall}
                type="text"
                value={v.name}
                onChange={(e) => handleNameChange(v.id, e.target.value)}
                placeholder="变量名"
              />
              <button
                className={styles.deleteBtn}
                onClick={() => removeOutputVar(nodeId, v.id)}
                title="删除变量"
              >
                ×
              </button>
            </div>
            <div className={styles.varItemRow}>
              <select
                className={styles.select}
                value={v.type}
                onChange={(e) => handleTypeChange(v.id, e.target.value as VariableType)}
              >
                {VARIABLE_TYPES.map(t => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div className={styles.varItemBody}>
              <input
                className={styles.inputSmall}
                type="text"
                value={v.description ?? ''}
                onChange={(e) => handleDescChange(v.id, e.target.value)}
                placeholder="描述（可选）"
              />
            </div>
          </div>
        ))}
      </div>
      <button className={styles.addBtn} onClick={() => addOutputVar(nodeId)}>
        + 添加输出变量
      </button>
    </div>
  );
}
