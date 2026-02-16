import { useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import type { VariableType } from '@/types';
import KeyValueEditor from './KeyValueEditor';
import ArrayEditor from './ArrayEditor';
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

export default function ThreadVariablesSection({ nodeId }: Props) {
  const nodes = useFlowStore((s) => s.nodes);
  const addThreadVariable = useFlowStore((s) => s.addThreadVariable);
  const removeThreadVariable = useFlowStore((s) => s.removeThreadVariable);
  const updateThreadVariable = useFlowStore((s) => s.updateThreadVariable);

  const currentNode = nodes.find((n) => n.id === nodeId);
  const threadVars = currentNode?.data.threadVariables ?? [];

  const handleNameChange = useCallback(
    (varId: string, name: string) => {
      updateThreadVariable(nodeId, varId, { name });
    },
    [nodeId, updateThreadVariable],
  );

  const handleTypeChange = useCallback(
    (varId: string, type: VariableType) => {
      updateThreadVariable(nodeId, varId, { type, defaultValue: '' });
    },
    [nodeId, updateThreadVariable],
  );

  const handleDefaultValueChange = useCallback(
    (varId: string, defaultValue: string) => {
      updateThreadVariable(nodeId, varId, { defaultValue });
    },
    [nodeId, updateThreadVariable],
  );

  const renderValueInput = (varId: string, type: VariableType, defaultValue: string) => {
    if (type === 'string' || type === 'number') {
      return (
        <input
          className={styles.inputSmall}
          type={type === 'number' ? 'number' : 'text'}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(varId, e.target.value)}
          placeholder={`默认值 (${type === 'number' ? '数字' : '字符串'})`}
        />
      );
    } else if (type === 'boolean') {
      return (
        <select
          className={styles.select}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(varId, e.target.value)}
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
          onChange={(val) => handleDefaultValueChange(varId, val)}
          type={type}
        />
      );
    } else if (type === 'array' || type === 'set') {
      return (
        <ArrayEditor
          value={defaultValue}
          onChange={(val) => handleDefaultValueChange(varId, val)}
          type={type}
        />
      );
    } else {
      return (
        <textarea
          className={styles.textarea}
          value={defaultValue}
          onChange={(e) => handleDefaultValueChange(varId, e.target.value)}
          placeholder="默认值 (JSON 格式)"
        />
      );
    }
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>线程变量池</h3>
      <p className={styles.sectionHint}>
        定义此线程内可读写的变量,通过 <code>threadVars.xxx</code> 读取,<code>setVar('name', value)</code> 写入
      </p>

      <div className={styles.scrollList}>
        {threadVars.length === 0 && (
          <div className={styles.emptyHint}>暂无线程变量，点击下方按钮添加</div>
        )}
        {threadVars.map((v) => (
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
                onClick={() => removeThreadVariable(nodeId, v.id)}
                title="删除变量"
              >
                ×
              </button>
            </div>
            <div className={styles.varItemBody}>
              {renderValueInput(v.id, v.type, v.defaultValue)}
            </div>
          </div>
        ))}
      </div>

      <button
        className={styles.addBtn}
        onClick={() => addThreadVariable(nodeId)}
      >
        + 添加线程变量
      </button>
    </div>
  );
}
