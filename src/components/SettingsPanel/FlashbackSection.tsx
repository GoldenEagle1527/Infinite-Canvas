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
  const edges = useProjectFlowStore((s) => s.edges);

  const currentConfig: FlashbackConfig = config ?? {
    targetSource: { type: 'static', targetNodeId: '' },
    maxJumps: 10,
    maxTargetHits: 0,
  };

  // 获取当前节点的所有上游普通节点
  const targetNodes = useMemo(() => {
    // 递归获取所有上游节点ID
    const getUpstreamNodeIds = (currentNodeId: string, visited = new Set<string>()): Set<string> => {
      if (visited.has(currentNodeId)) return visited;
      visited.add(currentNodeId);
      
      // 找到所有指向当前节点的边(排除闪回连线)
      const incomingEdges = edges.filter(
        (e) => e.target === currentNodeId && !e.data?.isFlashbackLink
      );
      
      // 递归获取上游节点
      for (const edge of incomingEdges) {
        getUpstreamNodeIds(edge.source, visited);
      }
      
      return visited;
    };
    
    // 获取所有上游节点ID（排除自己）
    const upstreamIds = getUpstreamNodeIds(nodeId);
    upstreamIds.delete(nodeId);
    
    // 过滤出上游的普通节点
    return nodes.filter((n) =>
      upstreamIds.has(n.id) && n.data.nodeType === 'normal'
    );
  }, [nodes, edges, nodeId]);

  const handleUpdate = useCallback(
    (updates: Partial<FlashbackConfig>) => {
      const newConfig = { ...currentConfig, ...updates };
      updateNodeData(nodeId, { flashbackConfig: newConfig });

      // 同步更新闪回连线
      if (updates.targetSource) {
        if (updates.targetSource.targetNodeId) {
          setFlashbackLink(nodeId, updates.targetSource.targetNodeId);
        } else {
          setFlashbackLink(nodeId, null);
        }
      }
    },
    [nodeId, currentConfig, updateNodeData, setFlashbackLink],
  );

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>闪回配置</h3>

      {/* 目标节点选择 */}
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
