import { useState } from 'react';
import styles from './ProjectCard.module.css';
import ConfirmDialog from './ConfirmDialog';
import type { ProjectMetadata } from '@/types/project';

interface ProjectCardProps {
  project: ProjectMetadata;
  onClick: () => void;
  onDelete: () => void;
  isSelected?: boolean;
}

export default function ProjectCard({ project, onClick, onDelete, isSelected }: ProjectCardProps) {
  const [showConfirm, setShowConfirm] = useState(false);

  // 使用原生 JS 格式化时间
  const formatRelativeTime = (dateStr: string): string => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    if (diffHour < 24) return `${diffHour} 小时前`;
    if (diffDay < 30) return `${diffDay} 天前`;
    
    return date.toLocaleDateString('zh-CN');
  };

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowConfirm(true);
  };

  const handleConfirmDelete = () => {
    setShowConfirm(false);
    onDelete();
  };

  const handleCancelDelete = () => {
    setShowConfirm(false);
  };

  return (
    <>
      <div
        className={`${styles.card} ${isSelected ? styles.selected : ''}`}
        onClick={onClick}
      >
        <div className={styles.header}>
          <div className={styles.icon}>📊</div>
          <button
            className={styles.deleteBtn}
            onClick={handleDeleteClick}
            title="删除项目"
          >
            ×
          </button>
        </div>
        
        <div className={styles.content}>
          <h3 className={styles.title}>{project.name}</h3>
          <p className={styles.description}>{project.description || '无描述'}</p>
        </div>
        
        <div className={styles.footer}>
          <span className={styles.time}>{formatRelativeTime(project.updatedAt)}</span>
        </div>
      </div>

      {showConfirm && (
        <ConfirmDialog
          title="删除项目"
          message={`确定要删除项目 "${project.name}" 吗？此操作不可撤销。`}
          confirmText="删除"
          cancelText="取消"
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
        />
      )}
    </>
  );
}
