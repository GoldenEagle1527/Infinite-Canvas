import { useProjectFlowStore } from '@/store/ProjectStoreContext';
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
  const nodes = useProjectFlowStore((s) => s.nodes);
  const updateOutputVar = useProjectFlowStore((s) => s.updateOutputVar);

  const currentNode = nodes.find((n) => n.id === nodeId);
  const outputVars = currentNode?.data.outputVars ?? [];

  // 获取类型的中文名称
  const getTypeLabel = (type: VariableType): string => {
    const found = VARIABLE_TYPES.find(t => t.value === type);
    return found ? found.label : type;
  };

  const handleDescriptionChange = (varId: string, description: string) => {
    updateOutputVar(nodeId, varId, { description });
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>输出变量</h3>
      <div className={styles.scrollListOutput}>
        {outputVars.length === 0 && (
          <div className={styles.emptyHint}>暂无输出变量 (由代码运行时自动生成)</div>
        )}
        {outputVars.map((v) => (
          <div key={v.id} className={styles.varItem}>
            <div className={styles.outputVarItem}>
              <div className={styles.varNameLabel}>
                {v.name}
              </div>
              <div>
                <span className={styles.typeIndicator} data-type={v.type}>
                  {getTypeLabel(v.type)}
                </span>
              </div>
            </div>
            
            {/* 变量描述输入区域 */}
            <textarea
              className={styles.varDescriptionTextarea}
              value={v.description || ''}
              onChange={(e) => handleDescriptionChange(v.id, e.target.value)}
              placeholder="变量描述（可选，将用于代码提示）"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
