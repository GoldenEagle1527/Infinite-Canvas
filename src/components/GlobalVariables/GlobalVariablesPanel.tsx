import { useCallback } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { GlobalVariable, VariableType } from '@/types';
import KeyValueEditor from '@/components/SettingsPanel/KeyValueEditor';
import ArrayEditor from '@/components/SettingsPanel/ArrayEditor';
import styles from './GlobalVariablesPanel.module.css';

interface Props {
  onClose: () => void;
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

export default function GlobalVariablesPanel({ onClose }: Props) {
  const environmentVariables = useProjectFlowStore((s) => s.environmentVariables);
  const addEnvironmentVariable = useProjectFlowStore((s) => s.addEnvironmentVariable);
  const removeEnvironmentVariable = useProjectFlowStore((s) => s.removeEnvironmentVariable);
  const updateEnvironmentVariable = useProjectFlowStore((s) => s.updateEnvironmentVariable);

  const handleNameChange = useCallback(
    (varId: string, name: string) => {
      updateEnvironmentVariable(varId, { name });
    },
    [updateEnvironmentVariable],
  );

  const handleTypeChange = useCallback(
    (varId: string, type: VariableType) => {
      updateEnvironmentVariable(varId, { type });
    },
    [updateEnvironmentVariable],
  );

  const handleDefaultValueChange = useCallback(
    (varId: string, defaultValue: string) => {
      updateEnvironmentVariable(varId, { defaultValue });
    },
    [updateEnvironmentVariable],
  );

  const renderValueInput = (v: GlobalVariable) => {
    const { type, defaultValue } = v;

    if (type === 'string' || type === 'number') {
      return (
        <input
          className={styles.inputSmall}
          type={type === 'number' ? 'number' : 'text'}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(v.id, e.target.value)}
          placeholder={`默认值 (${type === 'number' ? '数字' : '字符串'})`}
        />
      );
    } else if (type === 'boolean') {
      return (
        <select
          className={styles.select}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(v.id, e.target.value)}
        >
          <option value="">选择默认值</option>
          <option value="true">True</option>
          <option value="false">False</option>
        </select>
      );
    } else if (type === 'object' || type === 'map') {
      return (
        <KeyValueEditor
          value={defaultValue}
          onChange={(val) => handleDefaultValueChange(v.id, val)}
          type={type}
        />
      );
    } else if (type === 'array' || type === 'set') {
      return (
        <ArrayEditor
          value={defaultValue}
          onChange={(val) => handleDefaultValueChange(v.id, val)}
          type={type}
        />
      );
    } else {
      return (
        <textarea
          className={styles.textarea}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(v.id, e.target.value)}
          placeholder="默认值 (JSON 格式)"
        />
      );
    }
  };

  return (
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div className={styles.panel}>
        <div className={styles.header}>
          <span className={styles.title}>环境变量管理</span>
          <button className={styles.closeBtn} onClick={onClose} title="关闭">
            ✕
          </button>
        </div>
        <div className={styles.hint}>环境变量在执行时对所有线程只读，通过 env.xxx 访问</div>

        <div className={styles.content}>
          {environmentVariables.length === 0 && (
            <div className={styles.emptyHint}>暂无环境变量，点击下方按钮添加</div>
          )}
          
          {environmentVariables.map((v) => (
            <div key={v.id} className={styles.varItem}>
              <div className={styles.varItemHeader}>
                <input
                  className={styles.inputSmall}
                  type="text"
                  value={v.name}
                  onChange={(e) => handleNameChange(v.id, e.target.value)}
                  placeholder="变量名"
                />
                <select
                  className={styles.select}
                  value={v.type}
                  onChange={(e) => handleTypeChange(v.id, e.target.value as VariableType)}
                >
                  {VARIABLE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button
                  className={styles.deleteBtn}
                  onClick={() => removeEnvironmentVariable(v.id)}
                  title="删除变量"
                >
                  ×
                </button>
              </div>
              
              <div className={styles.varItemBody}>
                {renderValueInput(v)}
              </div>
            </div>
          ))}

          <button className={styles.addBtn} onClick={() => addEnvironmentVariable()}>
            + 添加环境变量
          </button>
        </div>
      </div>
    </>
  );
}
