import { useCallback, useMemo } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { FlashbackConfig } from '@/types';
import styles from './SettingsPanel.module.css';

interface Props {
  nodeId: string;
  config?: FlashbackConfig;
}

export default function FlashbackSection({ nodeId, config }: Props) {
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);
  const setFlashbackLink = useProjectFlowStore((s) => s.setFlashbackLink);
  const nodes = useProjectFlowStore((s) => s.nodes);
  const getReachableNodesFromEventStart = useProjectFlowStore((s) => s.getReachableNodesFromEventStart);

  const currentConfig: FlashbackConfig = config ?? {
    targetSource: { type: 'static', targetNodeId: '' },
    maxJumps: 10,
    maxTargetHits: 0,
  };

  // 收集同线程内的普通节点供选择（排除自己）
  const targetNodes = useMemo(() => {
    const reachableIds = getReachableNodesFromEventStart(nodeId);
    return nodes.filter((n) =>
      n.data.nodeType === 'normal' && reachableIds.has(n.id) && n.id !== nodeId
    );
  }, [nodes, nodeId, getReachableNodesFromEventStart]);

  // 获取上游可引用的节点（用于动态模式）
  const getUpstreamNodes = useProjectFlowStore((s) => s.getUpstreamNodes);
  const upstreamNodes = useMemo(
    () => getUpstreamNodes(nodeId),
    [getUpstreamNodes, nodeId],
  );

  const handleUpdate = useCallback(
    (updates: Partial<FlashbackConfig>) => {
      const newConfig = { ...currentConfig, ...updates };
      updateNodeData(nodeId, { flashbackConfig: newConfig });

      // 同步更新闪回连线
      if (updates.targetSource) {
        if (updates.targetSource.type === 'static' && updates.targetSource.targetNodeId) {
          setFlashbackLink(nodeId, updates.targetSource.targetNodeId);
        } else if (updates.targetSource.type === 'dynamic') {
          // 动态模式下移除连线（编辑态无法确定目标）
          setFlashbackLink(nodeId, null);
        } else {
          setFlashbackLink(nodeId, null);
        }
      }
    },
    [nodeId, currentConfig, updateNodeData, setFlashbackLink],
  );

  const handleSourceTypeChange = useCallback(
    (type: 'static' | 'dynamic') => {
      if (type === 'static') {
        handleUpdate({
          targetSource: { type: 'static', targetNodeId: '' },
        });
      } else {
        handleUpdate({
          targetSource: { type: 'dynamic', nodeId: '', variableName: '' },
        });
      }
    },
    [handleUpdate],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>闪回配置</h3>

      {/* 目标节点来源模式 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>目标模式</span>
        <div className={styles.radioGroup}>
          <button
            className={currentConfig.targetSource.type === 'static' ? styles.radioBtnActive : styles.radioBtn}
            onClick={() => handleSourceTypeChange('static')}
          >
            静态选择
          </button>
          <button
            className={currentConfig.targetSource.type === 'dynamic' ? styles.radioBtnActive : styles.radioBtn}
            onClick={() => handleSourceTypeChange('dynamic')}
          >
            动态绑定
          </button>
        </div>
      </div>

      {/* 根据模式显示不同选择器 */}
      {currentConfig.targetSource.type === 'static' ? (
        <div className={styles.row}>
          <span className={styles.rowLabel}>目标节点</span>
          <div className={styles.rowContent}>
            <select
              className={styles.select}
              value={currentConfig.targetSource.targetNodeId}
              onChange={(e) =>
                handleUpdate({
                  targetSource: { type: 'static', targetNodeId: e.target.value },
                })
              }
            >
              <option value="">-- 请选择普通节点 --</option>
              {targetNodes.map((tn) => (
                <option key={tn.id} value={tn.id}>
                  {tn.data.label} ({tn.id.slice(0, 6)})
                </option>
              ))}
            </select>
            {targetNodes.length === 0 && (
              <span style={{ fontSize: '11px', color: 'var(--status-error)', marginTop: '4px' }}>
                当前执行线路内没有可跳转的普通节点
              </span>
            )}
          </div>
        </div>
      ) : currentConfig.targetSource.type === 'dynamic' ? (
        <>
          <div className={styles.row}>
            <span className={styles.rowLabel}>来源节点</span>
            <div className={styles.rowContent}>
              <select
                className={styles.select}
                value={currentConfig.targetSource.nodeId}
                onChange={(e) =>
                  handleUpdate({
                    targetSource: {
                      type: 'dynamic',
                      nodeId: e.target.value,
                      variableName: currentConfig.targetSource.type === 'dynamic' ? currentConfig.targetSource.variableName : '',
                    },
                  })
                }
              >
                <option value="">-- 请选择上游节点 --</option>
                {upstreamNodes.map((un) => (
                  <option key={un.id} value={un.id}>
                    {un.data.label} ({un.id.slice(0, 6)})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className={styles.row}>
            <span className={styles.rowLabel}>变量名</span>
            <div className={styles.rowContent}>
              <input
                className={styles.input}
                type="text"
                value={currentConfig.targetSource.variableName}
                onChange={(e) =>
                  handleUpdate({
                    targetSource: {
                      type: 'dynamic',
                      nodeId: currentConfig.targetSource.type === 'dynamic' ? currentConfig.targetSource.nodeId : '',
                      variableName: e.target.value,
                    },
                  })
                }
                placeholder="输出变量名（值为目标节点ID或标签）"
              />
            </div>
          </div>
        </>
      ) : null}

      {/* 目标节点最大被跳转次数 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>目标节点最大次数</span>
        <div className={styles.rowContent}>
          <input
            className={styles.input}
            type="number"
            min={0}
            value={currentConfig.maxTargetHits}
            onChange={(e) => handleUpdate({ maxTargetHits: parseInt(e.target.value) || 0 })}
            placeholder="0 = 无限制"
          />
          <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
            0 表示无限制，达到上限时流程将报错
          </span>
        </div>
      </div>

      {/* 闪回节点自身最大跳转次数 */}
      <div className={styles.row}>
        <span className={styles.rowLabel}>闪回节点最大次数</span>
        <div className={styles.rowContent}>
          <input
            className={styles.input}
            type="number"
            min={1}
            value={currentConfig.maxJumps}
            onChange={(e) => handleUpdate({ maxJumps: parseInt(e.target.value) || 10 })}
            placeholder="默认: 10"
          />
          <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
            达到上限后将继续执行下游节点
          </span>
        </div>
      </div>
    </div>
  );
}
