import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { NodeType } from '@/types';
import NodeNameSection from './NodeNameSection';
import InputVarsSection from './InputVarsSection';
import OutputVarsSection from './OutputVarsSection';
import CodeEditorSection from './CodeEditorSection';
import BeaconSection from './BeaconSection';
import FlashbackSection from './FlashbackSection';
import ThreadVariablesSection from './ThreadVariablesSection';
import ThreadOutVarsSection from './ThreadOutVarsSection';
import styles from './SettingsPanel.module.css';

/** 节点类型的中文标签 */
function getNodeTypeLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'beacon':
      return '信标';
    case 'flashback':
      return '闪回';
    case 'normal':
      return '普通节点';
    default:
      return '节点';
  }
}

export default function SettingsPanel() {
  const selectedNodeId = useProjectFlowStore((s) => s.selectedNodeId);
  const nodes = useProjectFlowStore((s) => s.nodes);
  const setSelectedNode = useProjectFlowStore((s) => s.setSelectedNode);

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
            {selectedNode.data.nodeType === 'beacon' ? (
              <BeaconSection
                nodeId={selectedNode.id}
                config={selectedNode.data.beaconConfig}
              />
            ) : selectedNode.data.nodeType === 'flashback' ? (
              <FlashbackSection
                nodeId={selectedNode.id}
                config={selectedNode.data.flashbackConfig}
              />
            ) : selectedNode.data.nodeType === 'event-start' ? (
              <>
                <ThreadVariablesSection nodeId={selectedNode.id} />
                <ThreadOutVarsSection nodeId={selectedNode.id} />
              </>
            ) : (
              /* normal 节点：输入变量 → 代码 → 输出变量 */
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
