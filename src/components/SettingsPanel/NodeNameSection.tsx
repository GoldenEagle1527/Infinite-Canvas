import { useCallback } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
  label: string;
}

export default function NodeNameSection({ nodeId, label }: Props) {
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateNodeData(nodeId, { label: e.target.value });
    },
    [nodeId, updateNodeData],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>节点名称</h3>
      <input
        className={styles.nameInput}
        type="text"
        value={label}
        onChange={handleChange}
        placeholder="输入节点名称"
      />
    </div>
  );
}
