import { memo, useMemo } from 'react';
import { NodeProps, Handle, Position } from 'reactflow';
import type { NodeData, NodeType } from '@/types';
import { calculateNodeWidth } from '@/utils/nodeUtils';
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
 * 解析表达式为 [左变量, 操作符, 右变量]
 * 支持的操作符: ===, ==, !==, !=, >=, <=, >, <
 */
function parseExpression(expr: string): [string, string, string] | null {
  if (!expr) return null;
  const regex = /^(.*?)\s*(===|==|!==|!=|>=|<=|>|<)\s*(.*)$/;
  const match = expr.match(regex);
  if (match) {
    return [match[1].trim(), match[2].trim(), match[3].trim()];
  }
  return null;
}

/**
 * 根据节点类型返回对应图标
 */
function getTypeIcon(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '▶';
    case 'condition':
      return '◇';
    case 'loop':
      return '↻';
    case 'normal':
    default:
      return '⬜';
  }
}

/**
 * 自定义节点组件
 *
 * - 每个端点位置渲染一个 Handle（type="source"），在 ConnectionMode.Loose 下可双向连接
 * - `data-node-type` 和 `data-status` 属性驱动 reactflow-overrides.css 中的样式
 */
const CustomNode = memo(({ data, selected }: NodeProps<NodeData>) => {
  const typeIcon = getTypeIcon(data.nodeType);

  const conditionParts = useMemo(() => {
    if (data.nodeType === 'condition' && data.conditionConfig?.expression) {
      return parseExpression(data.conditionConfig.expression);
    }
    return null;
  }, [data.nodeType, data.conditionConfig?.expression]);

  const width = useMemo(() => {
    if (data.nodeType === 'condition' && conditionParts) {
      // Find the longest part of the condition to determine width
      const longestPart = conditionParts.reduce((a, b) => (a.length > b.length ? a : b), '');
      return calculateNodeWidth(longestPart);
    }
    return calculateNodeWidth(data.label);
  }, [data.nodeType, data.label, conditionParts]);

  return (
    <div
      className={`${styles.node} ${selected ? styles.selected : ''}`}
      style={{ width }}
      data-node-type={data.nodeType}
      data-status={data.executionStatus}
    >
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
        {data.nodeType === 'condition' && conditionParts ? (
          <div className={styles.conditionLayout}>
            <div className={styles.conditionVar} title={conditionParts[0]}>
              {conditionParts[0]}
            </div>
            <div className={styles.conditionOp}>{conditionParts[1]}</div>
            <div className={styles.conditionVar} title={conditionParts[2]}>
              {conditionParts[2]}
            </div>
          </div>
        ) : (
          <span className={styles.label}>{data.label}</span>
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
        >
          {data.executionStatus === 'completed' && '✓'}
          {data.executionStatus === 'error' && '✗'}
          {data.executionStatus === 'running' && '⟳'}
        </div>
      )}
    </div>
  );
});

CustomNode.displayName = 'CustomNode';

export default CustomNode;
