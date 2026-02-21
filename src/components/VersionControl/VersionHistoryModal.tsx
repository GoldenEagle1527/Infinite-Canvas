import { useState, useEffect } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { useProjectStores } from '@/store/ProjectStoreContext';
import type { WorkflowVersion } from '@/types';
import VersionCard from './VersionCard';
import styles from './VersionHistoryModal.module.css';

interface Props {
  onClose: () => void;
}

/**
 * VersionHistoryModal - 版本历史模态框（适配新 JS 架构）
 * 
 * 变更：
 * - 版本还原使用 loadFromJsFile() 加载 JS 文件内容
 * - 移除对 environmentVariables 的引用
 */
export default function VersionHistoryModal({ onClose }: Props) {
  const [versions, setVersions] = useState<WorkflowVersion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apiPort, setApiPort] = useState(3000);

  const currentProject = useProjectStore((s) => s.currentProject);
  const { historyStore } = useProjectStores();
  const loadFromJsFile = useProjectFlowStore((s) => s.loadFromJsFile);

  // 加载版本列表
  const loadVersions = async () => {
    if (!currentProject || !window.electronAPI?.listVersions) {
      setError('无法加载版本列表');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const versionList = await window.electronAPI.listVersions(currentProject.id);
      setVersions(versionList);
    } catch (err) {
      console.error('Failed to load versions:', err);
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadVersions();
    // 加载 API 端口配置
    (async () => {
      try {
        const settings = await window.electronAPI?.getSettings?.();
        if (settings?.apiPort) {
          setApiPort(settings.apiPort);
        }
      } catch {
        // 使用默认端口
      }
    })();
  }, []);

  // 还原版本
  const handleRestore = async (version: WorkflowVersion) => {
    if (!window.confirm(`确定要还原到版本 ${version.versionNumber} 吗？\n\n当前未保存的更改将会丢失。`)) {
      return;
    }

    try {
      // 加载版本的 JS 文件内容
      const jsFileContent = version.jsFileContent;
      
      if (!jsFileContent) {
        alert('还原失败：版本数据不完整');
        return;
      }
      
      // 使用 loadFromJsFile 加载 JS 文件内容
      loadFromJsFile(jsFileContent);
      
      // 清空历史记录
      historyStore.getState().clearHistory();
      
      // 关闭模态框
      onClose();
    } catch (err) {
      console.error('Failed to restore version:', err);
      alert('还原失败：' + (err instanceof Error ? err.message : '未知错误'));
    }
  };

  // 删除版本
  const handleDelete = async (versionId: string) => {
    if (!currentProject || !window.electronAPI?.deleteVersion) {
      alert('删除失败：API 不可用');
      return;
    }

    try {
      const success = await window.electronAPI.deleteVersion(currentProject.id, versionId);
      if (success) {
        // 重新加载版本列表
        await loadVersions();
      } else {
        alert('删除失败');
      }
    } catch (err) {
      console.error('Failed to delete version:', err);
      alert('删除失败：' + (err instanceof Error ? err.message : '未知错误'));
    }
  };

  return (
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div className={styles.panel}>
        <div className={styles.header}>
          <span className={styles.title}>历史版本</span>
          <button className={styles.closeBtn} onClick={onClose} title="关闭">
            ✕
          </button>
        </div>

        <div className={styles.content}>
          {isLoading && (
            <div className={styles.loading}>加载中...</div>
          )}

          {error && (
            <div className={styles.error}>{error}</div>
          )}

          {!isLoading && !error && versions.length === 0 && (
            <div className={styles.emptyHint}>
              暂无发布的版本
              <br />
              点击顶部的 🚀 按钮发布第一个版本
            </div>
          )}

          {!isLoading && !error && versions.length > 0 && (
            <div className={styles.versionList}>
              {versions.map((version) => (
                <VersionCard
                  key={version.id}
                  version={version}
                  apiPort={apiPort}
                  onRestore={handleRestore}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
