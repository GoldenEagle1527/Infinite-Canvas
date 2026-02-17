import { useCallback, useMemo } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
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
  const nodes = useProjectFlowStore((s) => s.nodes);
  const updateInputVar = useProjectFlowStore((s) => s.updateInputVar);
  const getUpstreamNodes = useProjectFlowStore((s) => s.getUpstreamNodes);

  const currentNode = nodes.find((n) => n.id === nodeId);
  const inputVars = currentNode?.data.inputVars ?? [];

  const upstreamNodes = useMemo(() => getUpstreamNodes(nodeId), [getUpstreamNodes, nodeId]);

  // 收集环境变量
  const environmentVariables = useProjectFlowStore((s) => s.environmentVariables);
  const allGlobalVars = useMemo(() => {
    return environmentVariables.map((gv) => ({
      nodeLabel: 'Global',
      varName: gv.name,
      type: gv.type
    }));
  }, [environmentVariables]);

  // 收集可用的线程变量（从所在 event-start 节点获取）
  const allThreadVars = useMemo(() => {
    // 查找所有 event-start 节点的线程变量
    return nodes
      .filter((n) => n.data.nodeType === 'event-start')
      .flatMap((n) => (n.data.threadVariables ?? []).map((tv) => ({
        startNodeLabel: n.data.label,
        varName: tv.name,
        type: tv.type,
      })));
  }, [nodes]);

  const handleSourceTypeChange = useCallback(
    (varId: string, type: InputVariableSource['type']) => {
      let source: InputVariableSource;
      switch (type) {
        case 'manual':
          source = { type: 'manual', value: '' };
          break;
        case 'upstream':
          // 自动获取唯一的上游节点ID(如果存在)
          const firstUpstreamNode = upstreamNodes[0];
          source = { type: 'upstream', nodeId: firstUpstreamNode?.id || '', variableName: '' };
          break;
        case 'env':
          source = { type: 'env', variableName: '' };
          break;
        case 'threadVar':
          source = { type: 'threadVar', variableName: '' };
          break;
      }
      updateInputVar(nodeId, varId, { source });
    },
    [nodeId, updateInputVar, upstreamNodes],
  );

  const handleManualValueChange = useCallback(
    (varId: string, value: string) => {
      updateInputVar(nodeId, varId, { source: { type: 'manual', value } });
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
      updateInputVar(nodeId, varId, { source: { type: 'env', variableName } });
    },
    [nodeId, updateInputVar],
  );

  const handleThreadVarChange = useCallback(
    (varId: string, variableName: string) => {
      updateInputVar(nodeId, varId, { source: { type: 'threadVar', variableName } });
    },
    [nodeId, updateInputVar],
  );

  const handleDescriptionChange = useCallback(
    (varId: string, description: string) => {
      updateInputVar(nodeId, varId, { description });
    },
    [nodeId, updateInputVar],
  );

  // 获取类型的中文名称
  const getTypeLabel = (type: VariableType): string => {
    const found = VARIABLE_TYPES.find(t => t.value === type);
    return found ? found.label : type;
  };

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
        // 只能连接一个上游节点,直接使用第一个(也是唯一的)上游节点
        const selectedUpstream = upstreamNodes.length > 0 ? upstreamNodes[0] : null;
        const upstreamOutputVars = selectedUpstream?.data.outputVars ?? [];
        
        // 如果没有上游节点连接
        if (!selectedUpstream) {
          return (
            <div className={styles.emptyHint}>
              请先连接上游节点
            </div>
          );
        }
        
        // 只显示类型完全一致的变量
        const matchingVars = upstreamOutputVars.filter((ov) => ov.type === v.type);
        
        return (
          <>
            {/* 显示上游节点名称 */}
            <div className={styles.upstreamNodeInfo}>
              来自节点: <strong>{selectedUpstream.data.label}</strong>
            </div>
            <div className={styles.fieldGap} />
            {/* 直接显示变量选择器 */}
            <select
              className={styles.select}
              value={source.variableName}
              onChange={(e) => handleUpstreamVarChange(v.id, source, e.target.value)}
            >
              <option value="">选择输出变量…</option>
              {matchingVars.length > 0 ? (
                matchingVars.map((ov) => (
                  <option key={ov.id} value={ov.name}>
                    {ov.name} ({ov.type})
                  </option>
                ))
              ) : (
                <option value="" disabled>
                  无匹配类型的变量 (需要: {v.type})
                </option>
              )}
            </select>
          </>
        );
      }

      case 'env': {
        // 只显示类型完全一致的环境变量
        const matchingGlobals = allGlobalVars.filter((gv) => gv.type === v.type);
        
        return (
          <>
            <select
              className={styles.select}
              value={source.variableName}
              onChange={(e) => handleGlobalVarChange(v.id, e.target.value)}
            >
              <option value="">选择环境变量…</option>
              {matchingGlobals.length > 0 ? (
                matchingGlobals.map((gv, idx) => (
                  <option key={`${gv.varName}-${idx}`} value={gv.varName}>
                    {gv.varName} ({gv.type}) - {gv.nodeLabel}
                  </option>
                ))
              ) : (
                <option value="" disabled>
                  无匹配类型的环境变量 (需要: {v.type})
                </option>
              )}
            </select>
          </>
        );
      }

      case 'threadVar': {
        const matchingThreadVars = allThreadVars.filter((tv) => tv.type === v.type);
        return (
          <select
            className={styles.select}
            value={source.variableName}
            onChange={(e) => handleThreadVarChange(v.id, e.target.value)}
          >
            <option value="">选择线程变量…</option>
            {matchingThreadVars.length > 0 ? (
              matchingThreadVars.map((tv, idx) => (
                <option key={`${tv.varName}-${idx}`} value={tv.varName}>
                  {tv.varName} ({tv.type}) - {tv.startNodeLabel}
                </option>
              ))
            ) : (
              <option value="" disabled>
                无匹配类型的线程变量 (需要: {v.type})
              </option>
            )}
          </select>
        );
      }
    }
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>输入变量</h3>
      <div className={styles.scrollListInput}>
        {inputVars.length === 0 && (
          <div className={styles.emptyHint}>暂无输入变量 (由代码中的main函数参数自动生成)</div>
        )}
        {inputVars.map((v) => (
          <div key={v.id} className={styles.varItem}>
            <div className={styles.twoColumnLayout}>
              {/* 第一列: 变量名 + 类型 */}
              <div className={styles.varNameColumn}>
                <div className={styles.varNameLabel}>
                  {v.name}
                </div>
                <div>
                  <span className={styles.typeIndicator} data-type={v.type}>
                    {getTypeLabel(v.type)}
                  </span>
                </div>
              </div>
              
              {/* 第二列: 绑定配置 */}
              <div className={styles.varBindingColumn}>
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
                    className={v.source.type === 'env' ? styles.radioBtnActive : styles.radioBtn}
                    onClick={() => handleSourceTypeChange(v.id, 'env')}
                  >
                    环境
                  </button>
                  <button
                    className={v.source.type === 'threadVar' ? styles.radioBtnActive : styles.radioBtn}
                    onClick={() => handleSourceTypeChange(v.id, 'threadVar')}
                  >
                    线程
                  </button>
                </div>

                {/* 根据来源类型显示不同配置 */}
                <div className={styles.bindingGroup}>
                  {renderSourceConfig(v)}
                </div>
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
