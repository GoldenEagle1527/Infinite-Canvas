import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { NodeType } from '@/types';
import NodeNameSection from './NodeNameSection';
import CodeEditorSection from './CodeEditorSection';
import ExecuteConfigSection from './ExecuteConfigSection';
import JumpConfigSection from './JumpConfigSection';
import styles from './SettingsPanel.module.css';

/** 节点类型的中文标签 */
function getNodeTypeLabel(nodeType: NodeType): string {
  switch (nodeType) {
    case 'event-start':
      return '事件开始';
    case 'execute':
      return '执行画布';
    case 'jump':
      return '跳转节点';
    case 'normal':
      return '普通节点';
    default:
      return '节点';
  }
}

/**
 * SettingsPanel - 节点设置面板（适配新 JS 架构）
 *
 * 简化逻辑：
 * - event-start 节点：仅显示节点名称
 * - normal 节点：节点名称 + 代码编辑器
 * - execute 节点：节点名称 + 执行配置
 * - jump 节点：节点名称 + 跳转配置
 */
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
            {selectedNode.data.nodeType === 'event-start' ? (
              // event-start 节点：只显示名称（函数体为空）
              <div className={styles.section}>
                <p className={styles.helpText}>
                  事件开始节点是执行流程的入口点，无需编写代码。
                </p>
              </div>
            ) : selectedNode.data.nodeType === 'execute' ? (
              // execute 节点：执行配置
              <ExecuteConfigSection
                nodeId={selectedNode.id}
                config={selectedNode.data.executeConfig}
              />
            ) : selectedNode.data.nodeType === 'jump' ? (
              // jump 节点：跳转配置
              <JumpConfigSection
                nodeId={selectedNode.id}
                jumpConfig={selectedNode.data.jumpConfig}
                code={selectedNode.data.code}
              />
            ) : (
              // normal 节点：代码编辑器
              <CodeEditorSection
                nodeId={selectedNode.id}
                code={selectedNode.data.code}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
