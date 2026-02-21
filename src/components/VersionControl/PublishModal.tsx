import { useState } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { generateVersionId } from '@/utils/idGenerator';
import styles from './PublishModal.module.css';

interface Props {
  onClose: () => void;
}

/**
 * PublishModal - 发布版本模态框（适配新 JS 架构）
 * 
 * 变更：
 * - 直接保存 JS 文件内容作为版本快照
 * - 移除 environmentVariables/threadVariables 相关逻辑
 */
export default function PublishModal({ onClose }: Props) {
  const [description, setDescription] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getJsFileContent = useProjectFlowStore((s) => s.getJsFileContent);
  const currentProject = useProjectStore((s) => s.currentProject);

  const handlePublish = async () => {
    if (!description.trim()) {
      setError('请填写版本说明');
      return;
    }

    if (!currentProject || !window.electronAPI?.publishVersion) {
      setError('无法发布版本：项目未打开或 API 不可用');
      return;
    }

    setIsPublishing(true);
    setError(null);

    try {
      // 获取当前的 JS 文件内容作为快照
      const jsFileContent = getJsFileContent();

      await window.electronAPI.publishVersion(
        currentProject.id,
        description.trim(),
        jsFileContent
      );

      // publishVersion 直接返回 WorkflowVersion 对象
      // 如果成功，返回版本对象；如果失败，会抛出异常
      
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
