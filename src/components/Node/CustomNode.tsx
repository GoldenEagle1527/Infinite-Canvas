import { memo, useMemo } from 'react';
import { NodeProps, Handle, Position } from 'reactflow';
import type { NodeData, NodeType } from '@/types';
import styles from './CustomNode.module.css';

/**
 * 根据节点类型返回对应图标
 */
function getTypeIcon(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '▶';
    case 'execute':
      return '📦';
    case 'jump':
      return '🔄';
    case 'normal':
    default:
      return '✨';
  }
}

/**
 * 自定义节点组件 - 端口在边线上
 *
 * 端口布局：
 * - 左侧：固定入口 (id="input", type="target") - 位于左边线中央
 * - 右侧：主出口 (id="default", type="source") + 动态端口 - 沿右边线均匀分布
 * - 端口圆点骑在节点边框上，半内半外
 */
const CustomNode = memo(({ data, selected }: NodeProps<NodeData>) => {
  const typeIcon = getTypeIcon(data.nodeType);

  // 所有右侧端口：主出口 + 动态端口
  const rightPorts = useMemo(() => {
    const ports: Array<{ id: string; label: string }> = [{ id: 'default', label: '默认' }];
    if (data.dynamicPorts && data.dynamicPorts.length > 0) {
      // 确保每个动态端口都有 label
      const dynamicPortsWithLabels = data.dynamicPorts.map(port => ({
        id: port.id,
        label: port.label ?? port.id
      }));
      ports.push(...dynamicPortsWithLabels);
    }
    return ports;
  }, [data.dynamicPorts]);

  // 计算节点高度（基于端口数量）
  const nodeHeight = useMemo(() => {
    const portSpacing = 32;
    const portCount = rightPorts.length;
    return Math.max(48, portCount * portSpacing + 16);
  }, [rightPorts.length]);

  return (
    <div
      className={`${styles.node} ${selected ? styles.selected : ''}`}
      style={{ minWidth: '180px', height: `${nodeHeight}px` }}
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
              rx="9"
              ry="9"
            />
          </svg>
        </div>
      )}

      {/* 上边中心Handle - 用于接收jumpBack连接（隐藏） */}
      <Handle
        type="target"
        position={Position.Top}
        id="jumpBackTarget"
        className={`${styles.handle} ${styles.hiddenHandle}`}
      />

      {/* 上边中心Handle - jump节点的jumpBack输出口（隐藏） */}
      {data.nodeType === 'jump' && (
        <Handle
          type="source"
          position={Position.Top}
          id="jumpBack"
          className={`${styles.handle} ${styles.hiddenHandle}`}
        />
      )}

      {/* 节点类型颜色条 */}
      <div className={styles.typeBar} />

      {/* 两栏布局容器 */}
      <div className={styles.twoColumnLayout}>
        {/* 左侧：输入口 + 节点名称 */}
        <div className={styles.leftColumn}>
          <Handle
            type="target"
            position={Position.Left}
            id="input"
            className={styles.handle}
          />
          <span className={styles.typeIcon}>{typeIcon}</span>
          <span className={styles.label}>{data.label}</span>
        </div>

        {/* 右侧：输出端口列表 */}
        <div className={styles.rightColumn}>
          {rightPorts.map((port) => (
            <div key={port.id} className={styles.portItem}>
              <span className={styles.portLabel}>{port.label}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={port.id}
                className={styles.handle}
              />
            </div>
          ))}
        </div>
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
