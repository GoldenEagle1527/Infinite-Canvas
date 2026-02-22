import { useState } from 'react';
import type { WorkflowVersion } from '@/types';
import ApiInfoModal from './ApiInfoModal';
import styles from './VersionCard.module.css';

interface Props {
  version: WorkflowVersion & { snapshot?: any };
  apiPort: number;
  projectName: string;
  onRestore: (version: WorkflowVersion & { snapshot?: any }) => void;
  onDelete: (versionId: string) => void;
}

export default function VersionCard({ version, apiPort, projectName, onRestore, onDelete }: Props) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showApiInfo, setShowApiInfo] = useState(false);

  const handleCopyId = () => {
    navigator.clipboard.writeText(version.id);
  };

  const formatDate = (isoString: string) => {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  };

  const handleDelete = () => {
    if (showDeleteConfirm) {
      onDelete(version.id);
      setShowDeleteConfirm(false);
    } else {
      setShowDeleteConfirm(true);
      // 3秒后自动取消确认状态
      setTimeout(() => setShowDeleteConfirm(false), 3000);
    }
  };

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <div className={styles.versionId} onClick={handleCopyId} title="点击复制版本 ID">
          {version.id}
        </div>
        <div className={styles.versionNumber}>v{version.versionNumber}</div>
      </div>

      <div className={styles.date}>
        📅 {formatDate(version.publishedAt)}
      </div>

      <div className={styles.description}>
        {version.description}
      </div>

      <div className={styles.actions}>
        <button
          className={styles.restoreBtn}
          onClick={() => onRestore(version)}
          title="还原到此版本"
        >
          ↺ 还原
        </button>
        <button
          className={styles.apiBtn}
          onClick={() => setShowApiInfo(true)}
          title="查看 API 调用说明"
        >
          📡 API
        </button>
        <button
          className={`${styles.deleteBtn} ${showDeleteConfirm ? styles.confirmDelete : ''}`}
          onClick={handleDelete}
          title={showDeleteConfirm ? '再次点击确认删除' : '删除此版本'}
        >
          {showDeleteConfirm ? '确认删除？' : '✕ 删除'}
        </button>
      </div>

      {showApiInfo && (
        <ApiInfoModal
          version={version}
          apiPort={apiPort}
          projectName={projectName}
          onClose={() => setShowApiInfo(false)}
        />
      )}
    </div>
  );
}
