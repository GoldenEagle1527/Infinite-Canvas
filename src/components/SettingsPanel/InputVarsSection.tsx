import { useCallback, useMemo, useState, useEffect, useRef } from 'react';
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

  const [selectedVarIndex, setSelectedVarIndex] = useState(0);

  useEffect(() => {
    if (inputVars.length > 0 && selectedVarIndex >= inputVars.length) {
      setSelectedVarIndex(Math.max(0, inputVars.length - 1));
    }
  }, [inputVars.length, selectedVarIndex]);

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

  const handleDescriptionChange = useCallback(
    (varId: string, description: string) => {
      updateInputVar(nodeId, varId, { description });
    },
    [nodeId, updateInputVar],
  );

  // 用于绑定原生 wheel 事件（passive: false 才能 preventDefault）
  const wheelContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wheelContainerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (inputVars.length <= 1) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY > 0) {
        setSelectedVarIndex((prev) => (prev + 1) % inputVars.length);
      } else {
        setSelectedVarIndex((prev) => (prev - 1 + inputVars.length) % inputVars.length);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [inputVars.length]);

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

    }
  };

  const selectedVar = inputVars[selectedVarIndex];

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>
        输入变量
        {inputVars.length > 1 && (
          <span className={styles.sectionTitleCount}>
            {selectedVarIndex + 1} / {inputVars.length}
          </span>
        )}
      </h3>
      {inputVars.length === 0 ? (
        <div className={styles.emptyHint}>暂无输入变量 (由代码中的main函数参数自动生成)</div>
      ) : (
        <div ref={wheelContainerRef}>

          {/* 选中变量的详情 */}
          <div className={styles.varItem}>
            <div className={styles.twoColumnLayout}>
              {/* 第一列: 变量名下拉选择 + 类型 */}
              <div className={styles.varNameColumn}>
                <select
                  className={styles.varNameSelect}
                  value={selectedVarIndex}
                  onChange={(e) => setSelectedVarIndex(Number(e.target.value))}
                >
                  {inputVars.map((v, idx) => (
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
              
              {/* 第二列: 绑定配置 */}
              <div className={styles.varBindingColumn}>
                {/* 来源类型选择 */}
                <div className={styles.radioGroup}>
                  <button
                    className={selectedVar.source.type === 'manual' ? styles.radioBtnActive : styles.radioBtn}
                    onClick={() => handleSourceTypeChange(selectedVar.id, 'manual')}
                  >
                    手动
                  </button>
                  <button
                    className={selectedVar.source.type === 'upstream' ? styles.radioBtnActive : styles.radioBtn}
                    onClick={() => handleSourceTypeChange(selectedVar.id, 'upstream')}
                  >
                    上游
                  </button>
                  <button
                    className={selectedVar.source.type === 'env' ? styles.radioBtnActive : styles.radioBtn}
                    onClick={() => handleSourceTypeChange(selectedVar.id, 'env')}
                  >
                    环境
                  </button>
                </div>

                {/* 根据来源类型显示不同配置 */}
                <div className={styles.bindingGroup}>
                  {renderSourceConfig(selectedVar)}
                </div>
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
