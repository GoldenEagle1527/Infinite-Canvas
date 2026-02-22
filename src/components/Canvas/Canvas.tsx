import { useCallback, useState } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  ConnectionMode,
  SelectionMode,
  useReactFlow,
  type Node,
} from "reactflow";
import "reactflow/dist/style.css";
import { useProjectFlowStore } from "@/store/ProjectStoreContext";
import { useProjectStores } from "@/store/ProjectStoreContext";
import type { NodeData, NodeType } from "@/types";
import CustomNode from "../Node/CustomNode";
import CircularMenu from "./CircularMenu";
import { validateJsFile } from "@/utils/nodeValidator";
import { useToast } from "@/components/Toast/useToast";
import styles from "./Canvas.module.css";

/**
 * 注册自定义节点类型
 * 必须在组件外部定义，避免每次渲染重新创建导致节点重新挂载
 */
const nodeTypes = {
  custom: CustomNode,
};

/** 默认连线配置 */
const defaultEdgeOptions = {
  type: "smoothstep" as const,
  animated: false,
  style: { strokeWidth: 2 },
};

/** 对齐网格 */
const snapGrid: [number, number] = [16, 16];

/** 拖拽画布按键：仅中键(1)，右键(2) 用于打开菜单 */
const panOnDrag = [1];

/**
 * Canvas — ReactFlow 画布容器
 *
 * 包含：
 * - ReactFlow 主画布（背景网格 + 控制面板 + 小地图）
 * - 工具栏（添加节点）
 * - 拖放支持
 */
export default function Canvas() {
  const nodes = useProjectFlowStore((s) => s.nodes);
  const edges = useProjectFlowStore((s) => s.edges);
  const onNodesChange = useProjectFlowStore((s) => s.onNodesChange);
  const onEdgesChange = useProjectFlowStore((s) => s.onEdgesChange);
  const onConnect = useProjectFlowStore((s) => s.onConnect);
  const setSelectedNode = useProjectFlowStore((s) => s.setSelectedNode);
  const addNode = useProjectFlowStore((s) => s.addNode);

  const { flowStore, historyStore } = useProjectStores();
  const toast = useToast();
  const reactFlowInstance = useReactFlow();
  
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // 节点点击 -> 选中并可打开设置面板
  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNode(node.id);
    },
    [setSelectedNode],
  );

  // 画布空白区域点击 -> 取消选中
  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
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

  // 公共导入处理函数
  const handleImportJsContent = useCallback(
    async (content: string, fileName: string = 'clipboard.js') => {
      // 校验文件（提取节点、连线、变量，重建模板）
      const validationResult = validateJsFile(content, fileName);

      if (!validationResult.valid) {
        // 校验失败，显示错误
        toast.error(validationResult.errors[0] || '文件校验失败', 6000);
        return;
      }

      // 校验通过，加载到画布
      try {
        // 使用重建后的内容（总是重新生成，确保模板安全）
        const contentToLoad = validationResult.rebuiltContent!;
        
        // 清空历史
        historyStore.getState().clearHistory();
        
        // 加载文件内容
        flowStore.getState().loadFromJsFile(contentToLoad);

        // 显示成功提示（简洁版）
        toast.success('导入成功', 3000);
      } catch (error) {
        console.error('加载文件失败:', error);
        toast.error(
          `加载文件失败: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    },
    [flowStore, historyStore, toast],
  );

  // 拖放外部 .js 文件到画布
  const onDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      setIsDraggingFile(false);

      // 检查是否拖入了文件
      const files = event.dataTransfer.files;
      if (files.length === 0) {
        return;
      }

      const file = files[0];

      // 检查文件类型
      if (!file.name.toLowerCase().endsWith('.js')) {
        toast.error('仅支持拖入 .js 文件');
        return;
      }

      // 读取文件内容
      const reader = new FileReader();
      reader.onload = async (e) => {
        const content = e.target?.result as string;
        if (!content) {
          toast.error('无法读取文件内容');
          return;
        }

        await handleImportJsContent(content, file.name);
      };

      reader.onerror = () => {
        toast.error('文件读取失败');
      };

      reader.readAsText(file);
    },
    [handleImportJsContent, toast],
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    
    // 检查是否拖入文件
    const hasFiles = event.dataTransfer.types.includes('Files');
    if (hasFiles) {
      event.dataTransfer.dropEffect = "copy";
      setIsDraggingFile(true);
    } else {
      event.dataTransfer.dropEffect = "none";
    }
  }, []);

  const onDragLeave = useCallback((event: React.DragEvent) => {
    // 只在离开整个画布时取消高亮（不是离开子元素）
    if (event.currentTarget === event.target) {
      setIsDraggingFile(false);
    }
  }, []);

  // MiniMap 节点颜色
  const minimapNodeColor = useCallback((node: Node) => {
    const data = node.data as NodeData;
    switch (data.nodeType) {
      case "event-start":
        return "var(--node-event-start)";
      default:
        return "var(--node-normal)";
    }
  }, []);

  return (
    <div
      className={`${styles.canvasWrapper} ${isDraggingFile ? styles.draggingFile : ''}`}
      onDragLeave={onDragLeave}
    >
      {isDraggingFile && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropMessage}>
            <div className={styles.dropIcon}>📄</div>
            <div>释放以导入 .js 文件</div>
          </div>
        </div>
      )}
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
          setMenuPosition({ x: e.clientX, y: e.clientY });
        }}
        onDrop={onDrop}
        onDragOver={onDragOver}
        nodeTypes={nodeTypes}
        connectionMode={ConnectionMode.Strict}
        selectionMode={SelectionMode.Partial}
        selectionOnDrag
        panOnDrag={panOnDrag}
        selectNodesOnDrag
        multiSelectionKeyCode="Shift"
        deleteKeyCode={["Backspace", "Delete"]}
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
