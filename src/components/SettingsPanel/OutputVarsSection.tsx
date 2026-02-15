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

  const currentNode = nodes.find((n) => n.id === nodeId);
  const outputVars = currentNode?.data.outputVars ?? [];

  // 获取类型的中文名称
  const getTypeLabel = (type: VariableType): string => {
    const found = VARIABLE_TYPES.find(t => t.value === type);
    return found ? found.label : type;
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>输出变量</h3>
      <div className={styles.scrollListOutput}>
        {outputVars.length === 0 && (
          <div className={styles.emptyHint}>暂无输出变量 (由代码运行时自动生成)</div>
        )}
        {outputVars.map((v) => (
          <div key={v.id} className={styles.outputVarItem}>
            <div className={styles.varNameLabel}>
              {v.name}
            </div>
            <div>
              <span className={styles.typeIndicator} data-type={v.type}>
                {getTypeLabel(v.type)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
