import { useState } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { generateVersionId } from '@/utils/idGenerator';
import styles from './PublishModal.module.css';

interface Props {
  onClose: () => void;
}

export default function PublishModal({ onClose }: Props) {
  const [description, setDescription] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nodes = useProjectFlowStore((s) => s.nodes);
  const edges = useProjectFlowStore((s) => s.edges);
  const environmentVariables = useProjectFlowStore((s) => s.environmentVariables);
  const currentProject = useProjectStore((s) => s.currentProject);

  const handlePublish = async () => {
    if (!description.trim()) {
      setError('请填写版本说明');
      return;
    }

    if (!currentProject || !window.electronAPI?.publishVersionWithCompile) {
      setError('无法发布版本：项目未打开或 API 不可用');
      return;
    }

    setIsPublishing(true);
    setError(null);

    try {
      const snapshot = {
        nodes,
        edges,
        environmentVariables,
      };

      // 查找起始节点（event-start）
      const startNode = nodes.find((n) => n.data.nodeType === 'event-start');
      if (!startNode) {
        setError('无法编译：未找到起始节点（事件开始节点）');
        setIsPublishing(false);
        return;
      }

      // 准备编译payload（包含线程变量）
      const threadVars = (startNode.data.threadVariables || []).reduce((acc: Record<string, any>, tv: any) => {
        try {
          acc[tv.name] = JSON.parse(tv.defaultValue);
        } catch {
          acc[tv.name] = tv.defaultValue;
        }
        return acc;
      }, {});

      const threadOutVars = (startNode.data.threadOutVars || []).reduce((acc: Record<string, any>, tv: any) => {
        try {
          acc[tv.name] = JSON.parse(tv.defaultValue);
        } catch {
          acc[tv.name] = tv.defaultValue;
        }
        return acc;
      }, {});

      const compilePayload = {
        startNodeId: startNode.id,
        nodes,
        edges,
        envVars: environmentVariables.reduce((acc, ev) => {
          try {
            acc[ev.name] = JSON.parse(ev.defaultValue);
          } catch {
            acc[ev.name] = ev.defaultValue;
          }
          return acc;
        }, {} as Record<string, any>),
        threadVars,
        threadOutVars,
      };

      const snapshotJson = JSON.stringify(snapshot);
      const result = await window.electronAPI.publishVersionWithCompile(
        currentProject.id,
        description.trim(),
        snapshotJson,
        compilePayload
      );

      if (!result.success) {
        // 编译失败，显示错误
        const errorMessages = result.errors?.map(e => `${e.nodeName || e.nodeId}: ${e.message}`).join('\n') || '编译失败';
        setError(`编译失败：\n${errorMessages}`);
        return;
      }

      // 发布成功，关闭模态框
      onClose();
    } catch (err) {
      console.error('Failed to publish version:', err);
      setError(err instanceof Error ? err.message : '发布失败');
    } finally {
      setIsPublishing(false);
    }
  };

  // 生成预览版本 ID（基于当前时间的估计）
  const previewVersionId = currentProject 
    ? `${generateVersionId(currentProject.id, 0).replace('-v0', '-v?')}` 
    : '加载中...';

  return (
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div className={styles.modal}>
        <div className={styles.header}>
          <span className={styles.title}>发布新版本</span>
          <button className={styles.closeBtn} onClick={onClose} title="关闭">
            ✕
          </button>
        </div>

        <div className={styles.content}>
          <div className={styles.field}>
            <label className={styles.label}>版本 ID（自动生成）</label>
            <div className={styles.versionIdPreview}>{previewVersionId}</div>
            <div className={styles.hint}>ID 格式：wf-{'{项目ID}'}-v{'{版本号}'}</div>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>版本说明 *</label>
            <textarea
              className={styles.textarea}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="描述此版本的更新内容、功能变化等..."
              rows={6}
              disabled={isPublishing}
            />
          </div>

          {error && <div className={styles.error}>{error}</div>}
        </div>

        <div className={styles.footer}>
          <button
            className={styles.cancelBtn}
            onClick={onClose}
            disabled={isPublishing}
          >
            取消
          </button>
          <button
            className={styles.publishBtn}
            onClick={handlePublish}
            disabled={isPublishing || !description.trim()}
          >
            {isPublishing ? '发布中...' : '确认发布'}
          </button>
        </div>
      </div>
    </>
  );
}
