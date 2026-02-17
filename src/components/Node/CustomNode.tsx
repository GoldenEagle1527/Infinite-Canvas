import { memo, useMemo, useCallback } from 'react';
import { NodeProps, Handle, Position } from 'reactflow';
import type { NodeData, NodeType } from '@/types';
import { calculateNodeWidth } from '@/utils/nodeUtils';
import { executeFlowFromNode, stopFlow } from '@/engine/executor';
import { useProjectStores, useProjectExecutionStore } from '@/store/ProjectStoreContext';
import styles from './CustomNode.module.css';

/** 8 个端点配置：顶部3 + 左右各1 + 底部3 */
const HANDLES = [
  // 顶部 3 个
  { id: 'top-left', position: Position.Top, style: { left: '10%' } },
  { id: 'top-center', position: Position.Top, style: { left: '50%' } },
  { id: 'top-right', position: Position.Top, style: { left: '90%' } },
  // 左右中间各 1 个
  { id: 'middle-left', position: Position.Left, style: { top: '50%' } },
  { id: 'middle-right', position: Position.Right, style: { top: '50%' } },
  // 底部 3 个
  { id: 'bottom-left', position: Position.Bottom, style: { left: '10%' } },
  { id: 'bottom-center', position: Position.Bottom, style: { left: '50%' } },
  { id: 'bottom-right', position: Position.Bottom, style: { left: '90%' } },
] as const;

/**
 * 根据节点类型返回对应图标
 */
function getTypeIcon(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '▶';
    case 'beacon':
      return '📍';
    case 'flashback':
      return '⚡';
    case 'normal':
    default:
      return '✨';
  }
}

/**
 * 自定义节点组件
 *
 * - 每个端点位置渲染一个 Handle（type="source"），在 ConnectionMode.Loose 下可双向连接
 * - `data-node-type` 和 `data-status` 属性驱动 reactflow-overrides.css 中的样式
 */
const CustomNode = memo(({ id, data, selected }: NodeProps<NodeData>) => {
  const typeIcon = getTypeIcon(data.nodeType);
  const { flowStore, executionStore } = useProjectStores();
  const isRunning = useProjectExecutionStore((s) => s.isRunning);

  const width = useMemo(() => {
    return calculateNodeWidth(data.label);
  }, [data.label]);

  const handleExecuteClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (isRunning) {
      stopFlow(executionStore);
    } else {
      executeFlowFromNode(id, flowStore, executionStore);
    }
  }, [id, isRunning, flowStore, executionStore]);

  return (
    <div
      className={`${styles.node} ${selected ? styles.selected : ''}`}
      style={{ width }}
      data-node-type={data.nodeType}
      data-status={data.executionStatus}
    >
      {/* 运行中状态的流动虚线边框 (SVG) */}
      {data.executionStatus === 'running' && (
        <div className={styles.runningBorder}>
          <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
            <rect
              x="1.5"
              y="1.5"
              width="calc(100% - 3px)"
              height="calc(100% - 3px)"
              rx="13"
              ry="13"
            />
          </svg>
        </div>
      )}

      {/* 8 个端点 — 在 ConnectionMode.Loose 下，type="source" 的 Handle 可双向连接 */}
      {HANDLES.map((h) => (
        <Handle
          key={h.id}
          type="source"
          position={h.position}
          id={h.id}
          style={h.style}
          className={styles.handle}
        />
      ))}

      {/* 节点类型颜色条（颜色由 data-node-type 在 reactflow-overrides.css 中控制） */}
      <div className={styles.typeBar} />

      {/* 节点内容 */}
      <div className={styles.content}>
        <span className={styles.typeIcon}>{typeIcon}</span>
        <span className={styles.label}>{data.label}</span>
        
        {/* event-start 节点的执行按钮 */}
        {data.nodeType === 'event-start' && (
          <button
            className={`${styles.executeBtn} ${isRunning ? styles.executeBtnRunning : ''}`}
            onClick={handleExecuteClick}
            title={isRunning ? '停止执行' : '执行此线路'}
          >
            {isRunning ? '■' : '▶'}
          </button>
        )}
      </div>

      {/* 执行状态指示器 */}
      {data.executionStatus !== 'idle' && (
        <div
          className={`${styles.statusIndicator} ${
            data.executionStatus === 'running' ? styles.statusRunning : ''
          } ${data.executionStatus === 'completed' ? styles.statusCompleted : ''} ${
            data.executionStatus === 'error' ? styles.statusError : ''
          } ${data.executionStatus === 'skipped' ? styles.statusSkipped : ''}`}
        />
      )}
    </div>
  );
});

CustomNode.displayName = 'CustomNode';

export default CustomNode;
