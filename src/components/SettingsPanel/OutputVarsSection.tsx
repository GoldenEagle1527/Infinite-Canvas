import { useCallback, useState, useEffect, useRef } from 'react';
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

  const [selectedVarIndex, setSelectedVarIndex] = useState(0);

  useEffect(() => {
    if (outputVars.length > 0 && selectedVarIndex >= outputVars.length) {
      setSelectedVarIndex(Math.max(0, outputVars.length - 1));
    }
  }, [outputVars.length, selectedVarIndex]);

  // 获取类型的中文名称
  const getTypeLabel = (type: VariableType): string => {
    const found = VARIABLE_TYPES.find(t => t.value === type);
    return found ? found.label : type;
  };

  const handleDescriptionChange = useCallback((varId: string, description: string) => {
    updateOutputVar(nodeId, varId, { description });
  }, [nodeId, updateOutputVar]);

  // 用于绑定原生 wheel 事件（passive: false 才能 preventDefault）
  const wheelContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wheelContainerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (outputVars.length <= 1) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY > 0) {
        setSelectedVarIndex((prev) => (prev + 1) % outputVars.length);
      } else {
        setSelectedVarIndex((prev) => (prev - 1 + outputVars.length) % outputVars.length);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [outputVars.length]);

  const selectedVar = outputVars[selectedVarIndex];

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>
        输出变量
        {outputVars.length > 1 && (
          <span className={styles.sectionTitleCount}>
            {selectedVarIndex + 1} / {outputVars.length}
          </span>
        )}
      </h3>
      {outputVars.length === 0 ? (
        <div className={styles.emptyHint}>暂无输出变量 (由代码运行时自动生成)</div>
      ) : (
        <div ref={wheelContainerRef}>

          {/* 选中变量的详情 */}
          <div className={styles.varItem}>
            <div className={styles.outputVarItem}>
              <select
                className={styles.varNameSelect}
                value={selectedVarIndex}
                onChange={(e) => setSelectedVarIndex(Number(e.target.value))}
              >
                {outputVars.map((v, idx) => (
                  <option key={v.id} value={idx}>
                    {v.name}
                  </option>
                ))}
              </select>
              <div>
                <span className={styles.typeIndicator} data-type={selectedVar.type}>
                  {getTypeLabel(selectedVar.type)}
                </span>
              </div>
            </div>
            
            {/* 变量描述输入区域 */}
            <textarea
              className={styles.varDescriptionTextarea}
              value={selectedVar.description || ''}
              onChange={(e) => handleDescriptionChange(selectedVar.id, e.target.value)}
              placeholder="变量描述（可选，将用于代码提示）"
            />
          </div>
        </div>
      )}
    </div>
  );
}
