import { useFlowStore } from '@/store/useFlowStore';
import type { NodeType } from '@/types';
import NodeNameSection from './NodeNameSection';
import InputVarsSection from './InputVarsSection';
import OutputVarsSection from './OutputVarsSection';
import CodeEditorSection from './CodeEditorSection';
import ConditionSection from './ConditionSection';
import LoopSection from './LoopSection';
import styles from './SettingsPanel.module.css';

/** 节点类型的中文标签 */
function getNodeTypeLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'condition':
      return '条件判断';
    case 'loop':
      return '循环';
    case 'normal':
      return '普通节点';
    default:
      return '节点';
  }
}

export default function SettingsPanel() {
  const selectedNodeId = useFlowStore((s) => s.selectedNodeId);
  const nodes = useFlowStore((s) => s.nodes);
  const setSelectedNode = useFlowStore((s) => s.setSelectedNode);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  // 面板始终渲染，通过 data-open 控制滑入/滑出动画
  const isOpen = !!selectedNode;

  return (
    <div className={styles.panel} data-open={isOpen}>
      {selectedNode && (
        <>
          {/* 顶部 Header */}
          <div className={styles.header}>
            <span className={styles.nodeTypeLabel}>
              {getNodeTypeLabel(selectedNode.data.nodeType)}
            </span>
            <button
              className={styles.closeBtn}
              onClick={() => setSelectedNode(null)}
              title="关闭面板"
            >
              ✕
            </button>
          </div>

          {/* 可滚动内容区 */}
          <div className={styles.content}>
            {/* 节点名称 */}
            <NodeNameSection nodeId={selectedNode.id} label={selectedNode.data.label} />

            {/* 根据节点类型渲染不同内容 */}
            {selectedNode.data.nodeType === 'condition' ? (
              <>
                <InputVarsSection nodeId={selectedNode.id} />
                <ConditionSection
                  nodeId={selectedNode.id}
                  config={selectedNode.data.conditionConfig}
                />
                <OutputVarsSection nodeId={selectedNode.id} />
              </>
            ) : selectedNode.data.nodeType === 'loop' ? (
              <>
                <InputVarsSection nodeId={selectedNode.id} />
                <LoopSection
                  nodeId={selectedNode.id}
                  config={selectedNode.data.loopConfig}
                />
                <OutputVarsSection nodeId={selectedNode.id} />
              </>
            ) : selectedNode.data.nodeType === 'event-start' ? (
              <OutputVarsSection nodeId={selectedNode.id} />
            ) : (
              /* normal 节点：完整布局 */
              <>
                <InputVarsSection nodeId={selectedNode.id} />
                <CodeEditorSection
                  nodeId={selectedNode.id}
                  code={selectedNode.data.code}
                />
                <OutputVarsSection nodeId={selectedNode.id} />
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
