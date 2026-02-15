import { useCallback, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  ConnectionMode,
  SelectionMode,
  useReactFlow,
  type Node,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useFlowStore } from '@/store/useFlowStore';
import type { NodeData, NodeType } from '@/types';
import CustomNode from '../Node/CustomNode';
import CircularMenu from './CircularMenu';
import styles from './Canvas.module.css';

/**
 * 注册自定义节点类型
 * 必须在组件外部定义，避免每次渲染重新创建导致节点重新挂载
 */
const nodeTypes = {
  custom: CustomNode,
};

/** 默认连线配置 */
const defaultEdgeOptions = {
  type: 'smoothstep' as const,
  animated: false,
  style: { strokeWidth: 2 },
};

/** 对齐网格 */
const snapGrid: [number, number] = [16, 16];

/** 拖拽画布按键：中键(1) 和 右键(2) */
const panOnDrag = [1, 2];

/**
 * Canvas — ReactFlow 画布容器
 *
 * 包含：
 * - ReactFlow 主画布（背景网格 + 控制面板 + 小地图）
 * - 工具栏（添加节点）
 * - 拖放支持
 */
export default function Canvas() {
  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    setSelectedNode,
    addNode,
  } = useFlowStore();

  const reactFlowInstance = useReactFlow();
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);

  // 节点点击 -> 选中并可打开设置面板
  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNode(node.id);
    },
    [setSelectedNode],
  );

  const lastClickTimeRef = useRef(0);

  // 画布空白区域点击 -> 取消选中 or 双击打开菜单
  const onPaneClick = useCallback((event: React.MouseEvent) => {
    const currentTime = new Date().getTime();
    const timeDiff = currentTime - lastClickTimeRef.current;
    
    // Double click detection (300ms threshold)
    if (timeDiff < 300) {
      event.preventDefault();
      setMenuPosition({ x: event.clientX, y: event.clientY });
    } else {
      setSelectedNode(null);
    }
    
    lastClickTimeRef.current = currentTime;
  }, [setSelectedNode]);

  const handleMenuSelect = useCallback(
    (type: NodeType) => {
      if (!menuPosition) return;

      const position = reactFlowInstance.screenToFlowPosition({
        x: menuPosition.x,
        y: menuPosition.y,
      });

      addNode(type, position);
      setMenuPosition(null);
    },
    [addNode, menuPosition, reactFlowInstance],
  );

  // 拖放添加节点
  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const nodeType = event.dataTransfer.getData(
        'application/reactflow-type',
      ) as NodeType;
      if (!nodeType) return;

      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      addNode(nodeType, position);
    },
    [reactFlowInstance, addNode],
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // MiniMap 节点颜色
  const minimapNodeColor = useCallback((node: Node) => {
    const data = node.data as NodeData;
    switch (data.nodeType) {
      case 'event-start':
        return 'var(--node-event-start)';
      case 'beacon':
        return 'var(--node-beacon)';
      case 'flashback':
        return 'var(--node-flashback)';
      default:
        return 'var(--node-normal)';
    }
  }, []);

  return (
    <div className={styles.canvasWrapper}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onPaneContextMenu={(e) => {
            // Prevent default browser context menu on canvas pane
            e.preventDefault();
        }}
        onDrop={onDrop}
        onDragOver={onDragOver}
        nodeTypes={nodeTypes}
        connectionMode={ConnectionMode.Loose}
        selectionMode={SelectionMode.Partial}
        selectionOnDrag
        panOnDrag={panOnDrag}
        selectNodesOnDrag
        multiSelectionKeyCode="Shift"
        deleteKeyCode={['Backspace', 'Delete']}
        snapToGrid
        snapGrid={snapGrid}
        fitView
        defaultEdgeOptions={defaultEdgeOptions}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color="var(--text-tertiary)"
        />
        <Controls showInteractive={false} className={styles.controls} />
        <MiniMap
          nodeColor={minimapNodeColor}
          maskColor="var(--bg-canvas)"
          className={styles.minimap}
        />
        {menuPosition && (
          <CircularMenu
            x={menuPosition.x}
            y={menuPosition.y}
            onClose={() => setMenuPosition(null)}
            onSelect={handleMenuSelect}
          />
        )}
      </ReactFlow>
    </div>
  );
}
