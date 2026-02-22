import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { JumpConfig, JumpMode } from '@/types';
import CodeEditorSection from './CodeEditorSection';
import styles from './JumpConfigSection.module.css';

interface JumpConfigSectionProps {
  nodeId: string;
  jumpConfig?: JumpConfig;
  code: string;
}

/**
 * JumpConfigSection - 跳转节点配置面板
 * 
 * 功能：
 * - 模式切换：条件跳转 / 计数跳转
 * - 跳转目标选择：从上游节点中选择
 * - 条件模式：显示代码编辑器
 * - 计数模式：显示跳转次数输入框
 */
export default function JumpConfigSection({ nodeId, jumpConfig, code }: JumpConfigSectionProps) {
  const updateJumpConfig = useProjectFlowStore((s) => s.updateJumpConfig);
  const getUpstreamNodes = useProjectFlowStore((s) => s.getUpstreamNodes);
  
  // 获取上游节点列表
  const upstreamNodes = getUpstreamNodes(nodeId);
  
  // 当前配置（提供默认值）
  const currentMode: JumpMode = jumpConfig?.mode || 'condition';
  const currentTargetNodeId = jumpConfig?.targetNodeId || '';
  const currentMaxCount = jumpConfig?.maxCount || 10;

  // 处理模式切换
  const handleModeChange = (mode: JumpMode) => {
    updateJumpConfig(nodeId, { mode });
  };

  // 处理跳转目标选择
  const handleTargetChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const targetNodeId = e.target.value;
    updateJumpConfig(nodeId, { targetNodeId });
  };

  // 处理跳转次数输入
  const handleMaxCountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const maxCount = parseInt(e.target.value, 10);
    if (!isNaN(maxCount) && maxCount >= 1) {
      updateJumpConfig(nodeId, { maxCount });
    }
  };

  return (
    <>
      <div className={styles.section}>
        <div className={styles.sectionTitle}>跳转配置</div>

        {/* 模式切换按钮 */}
        <div className={styles.field}>
          <label className={styles.label}>跳转模式</label>
          <div className={styles.modeToggle}>
            <button
              className={currentMode === 'condition' ? styles.modeButtonActive : styles.modeButton}
              onClick={() => handleModeChange('condition')}
            >
              条件跳转
            </button>
            <button
              className={currentMode === 'count' ? styles.modeButtonActive : styles.modeButton}
              onClick={() => handleModeChange('count')}
            >
              计数跳转
            </button>
          </div>
        </div>

        {/* 跳转目标选择 */}
        <div className={styles.field}>
          <label className={styles.label}>跳转目标</label>
          {upstreamNodes.length > 0 ? (
            <select
              className={styles.select}
              value={currentTargetNodeId}
              onChange={handleTargetChange}
            >
              <option value="">选择上游节点...</option>
              {upstreamNodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.data.label}
                </option>
              ))}
            </select>
          ) : (
            <div className={styles.empty}>
              暂无上游节点，请先连接上游节点
            </div>
          )}
        </div>

        {/* 计数模式：显示跳转次数输入框 */}
        {currentMode === 'count' && (
          <div className={styles.field}>
            <label className={styles.label}>跳转次数</label>
            <input
              type="number"
              className={styles.numberInput}
              value={currentMaxCount}
              onChange={handleMaxCountChange}
              min="1"
              placeholder="输入跳转次数"
            />
          </div>
        )}

        {/* 提示文字 */}
        <div className={styles.hint}>
          {currentMode === 'condition'
            ? '💡 函数返回 true 时跳转到目标节点，返回 false 则继续执行后续节点'
            : `💡 执行 ${currentMaxCount} 次跳转后继续执行后续节点`}
        </div>
      </div>

      {/* 条件模式：显示代码编辑器 */}
      {currentMode === 'condition' && (
        <div className={styles.editorSection}>
          <CodeEditorSection nodeId={nodeId} code={code} />
        </div>
      )}
    </>
  );
}
