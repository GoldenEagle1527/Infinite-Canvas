import { useCallback, useMemo } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import type { InputVariable, InputVariableSource, VariableType } from '@/types';
import styles from './SettingsPanel.module.css';
import KeyValueEditor from './KeyValueEditor';
import ArrayEditor from './ArrayEditor';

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

export default function InputVarsSection({ nodeId }: Props) {
  const nodes = useFlowStore((s) => s.nodes);
  const addInputVar = useFlowStore((s) => s.addInputVar);
  const removeInputVar = useFlowStore((s) => s.removeInputVar);
  const updateInputVar = useFlowStore((s) => s.updateInputVar);
  const getUpstreamNodes = useFlowStore((s) => s.getUpstreamNodes);

  const currentNode = nodes.find((n) => n.id === nodeId);
  const inputVars = currentNode?.data.inputVars ?? [];

  const upstreamNodes = useMemo(() => getUpstreamNodes(nodeId), [getUpstreamNodes, nodeId]);

  // 收集全局变量
  const globalVariables = useFlowStore((s) => s.globalVariables);
  const allGlobalVars = useMemo(() => {
    return globalVariables.map((gv) => ({
      nodeLabel: 'Global',
      varName: gv.name,
      type: gv.type
    }));
  }, [globalVariables]);

  const handleNameChange = useCallback(
    (varId: string, name: string) => {
      updateInputVar(nodeId, varId, { name });
    },
    [nodeId, updateInputVar],
  );

  const handleTypeChange = useCallback(
    (varId: string, type: VariableType) => {
      updateInputVar(nodeId, varId, { type });
    },
    [nodeId, updateInputVar],
  );

  const handleSourceTypeChange = useCallback(
    (varId: string, type: InputVariableSource['type']) => {
      let source: InputVariableSource;
      switch (type) {
        case 'manual':
          source = { type: 'manual', value: '' };
          break;
        case 'upstream':
          source = { type: 'upstream', nodeId: '', variableName: '' };
          break;
        case 'global':
          source = { type: 'global', variableName: '' };
          break;
      }
      updateInputVar(nodeId, varId, { source });
    },
    [nodeId, updateInputVar],
  );

  const handleManualValueChange = useCallback(
    (varId: string, value: string) => {
      updateInputVar(nodeId, varId, { source: { type: 'manual', value } });
    },
    [nodeId, updateInputVar],
  );

  const handleUpstreamNodeChange = useCallback(
    (varId: string, upstreamNodeId: string) => {
      updateInputVar(nodeId, varId, {
        source: { type: 'upstream', nodeId: upstreamNodeId, variableName: '' },
      });
    },
    [nodeId, updateInputVar],
  );

  const handleUpstreamVarChange = useCallback(
    (varId: string, currentSource: InputVariableSource, variableName: string) => {
      if (currentSource.type !== 'upstream') return;
      updateInputVar(nodeId, varId, {
        source: { type: 'upstream', nodeId: currentSource.nodeId, variableName },
      });
    },
    [nodeId, updateInputVar],
  );

  const handleGlobalVarChange = useCallback(
    (varId: string, variableName: string) => {
      updateInputVar(nodeId, varId, { source: { type: 'global', variableName } });
    },
    [nodeId, updateInputVar],
  );

  const renderSourceConfig = (v: InputVariable) => {
    const { source, type } = v;

    switch (source.type) {
      case 'manual':
        if (type === 'string' || type === 'number') {
            return (
              <input
                className={styles.inputSmall}
                type={type === 'number' ? 'number' : 'text'}
                value={source.value}
                onChange={(e) => handleManualValueChange(v.id, e.target.value)}
                placeholder={`请输入${type === 'number' ? '数字' : '字符串'}`}
              />
            );
        } else if (type === 'boolean') {
            return (
                <select
                    className={styles.select}
                    value={source.value}
                    onChange={(e) => handleManualValueChange(v.id, e.target.value)}
                >
                    <option value="">选择布尔值</option>
                    <option value="true">True</option>
                    <option value="false">False</option>
                </select>
            );
        } else if (type === 'object' || type === 'map') {
            return (
                <KeyValueEditor 
                    value={source.value} 
                    onChange={(val) => handleManualValueChange(v.id, val)}
                    type={type}
                />
            );
        } else if (type === 'array' || type === 'set') {
            return (
                <ArrayEditor
                    value={source.value}
                    onChange={(val) => handleManualValueChange(v.id, val)}
                    type={type}
                />
            );
        } else {
            return (
                <textarea
                    className={styles.textarea}
                    value={source.value}
                    onChange={(e) => handleManualValueChange(v.id, e.target.value)}
                    placeholder="请输入JSON格式的值"
                />
            );
        }

      case 'upstream': {
        const selectedUpstream = upstreamNodes.find((n) => n.id === source.nodeId);
        const upstreamOutputVars = selectedUpstream?.data.outputVars ?? [];
        return (
          <>
            <select
              className={styles.select}
              value={source.nodeId}
              onChange={(e) => handleUpstreamNodeChange(v.id, e.target.value)}
            >
              <option value="">选择上游节点…</option>
              {upstreamNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.data.label}
                </option>
              ))}
            </select>
            <div className={styles.fieldGap} />
            <select
              className={styles.select}
              value={source.variableName}
              onChange={(e) => handleUpstreamVarChange(v.id, source, e.target.value)}
              disabled={!source.nodeId}
            >
              <option value="">选择输出变量…</option>
              {upstreamOutputVars.map((ov) => (
                <option key={ov.id} value={ov.name}>
                  {ov.name} ({ov.type})
                </option>
              ))}
            </select>
          </>
        );
      }

      case 'global':
        return (
          <select
            className={styles.select}
            value={source.variableName}
            onChange={(e) => handleGlobalVarChange(v.id, e.target.value)}
          >
            <option value="">选择全局变量…</option>
            {allGlobalVars.map((gv, idx) => (
              <option key={`${gv.varName}-${idx}`} value={gv.varName}>
                {gv.varName} ({gv.type}) - {gv.nodeLabel}
              </option>
            ))}
          </select>
        );
    }
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>输入变量</h3>
      <div className={styles.scrollListInput}>
        {inputVars.length === 0 && (
          <div className={styles.emptyHint}>暂无输入变量</div>
        )}
        {inputVars.map((v) => (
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
                onClick={() => removeInputVar(nodeId, v.id)}
                title="删除变量"
              >
                ×
              </button>
            </div>
            
            {/* 变量类型选择 */}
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

            {/* 来源类型选择 */}
            <div className={styles.radioGroup}>
              <button
                className={v.source.type === 'manual' ? styles.radioBtnActive : styles.radioBtn}
                onClick={() => handleSourceTypeChange(v.id, 'manual')}
              >
                手动
              </button>
              <button
                className={v.source.type === 'upstream' ? styles.radioBtnActive : styles.radioBtn}
                onClick={() => handleSourceTypeChange(v.id, 'upstream')}
              >
                上游
              </button>
              <button
                className={v.source.type === 'global' ? styles.radioBtnActive : styles.radioBtn}
                onClick={() => handleSourceTypeChange(v.id, 'global')}
              >
                全局
              </button>
            </div>

            {/* 根据来源类型显示不同配置 */}
            <div className={styles.varItemBody}>
              {renderSourceConfig(v)}
            </div>
          </div>
        ))}
      </div>
      <button className={styles.addBtn} onClick={() => addInputVar(nodeId)}>
        + 添加输入变量
      </button>
    </div>
  );
}
