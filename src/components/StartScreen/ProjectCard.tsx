import { useState, useRef, useEffect } from 'react';
import styles from './ProjectCard.module.css';
import ConfirmDialog from './ConfirmDialog';
import { getTagColor } from './FilterBar';
import type { ProjectMetadata } from '@/types/project';

interface ProjectCardProps {
  project: ProjectMetadata;
  onClick: () => void;
  onDelete: () => void;
  onUpdateTags: (tags: string[]) => void;
  isSelected?: boolean;
}

const formatDateTime = (dateStr: string): string => {
  const date = new Date(dateStr);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `编辑于 ${y}/${m}/${d} ${h}:${min}`;
};

export default function ProjectCard({
  project,
  onClick,
  onDelete,
  onUpdateTags,
  isSelected,
}: ProjectCardProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [hoveredTagIndex, setHoveredTagIndex] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 点击外部关闭菜单
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowMenu(false);
      }
    };

    if (showMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showMenu]);

  // 自动聚焦输入框
  useEffect(() => {
    if (isAddingTag && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isAddingTag]);

  const handleMenuClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(!showMenu);
  };

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    setShowConfirm(true);
  };

  const handleConfirmDelete = () => {
    setShowConfirm(false);
    onDelete();
  };

  const handleCancelDelete = () => {
    setShowConfirm(false);
  };

  const handleRemoveTag = (e: React.MouseEvent, tagToRemove: string) => {
    e.stopPropagation();
    const updatedTags = (project.tags || []).filter((t) => t !== tagToRemove);
    onUpdateTags(updatedTags);
  };

  const handleAddTagClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsAddingTag(true);
  };

  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (trimmed && !(project.tags || []).includes(trimmed)) {
      const updatedTags = [...(project.tags || []), trimmed];
      onUpdateTags(updatedTags);
    }
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const handleCancelAddTag = () => {
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      handleAddTag();
    } else if (e.key === 'Escape') {
      handleCancelAddTag();
    }
  };

  const handleInputClick = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  return (
    <>
      <div
        className={`${styles.card} ${isSelected ? styles.selected : ''}`}
        onClick={onClick}
      >
        {/* 标题行 */}
        <div className={styles.titleRow}>
          <h3 className={styles.title}>{project.name}</h3>
          <div className={styles.menuContainer} ref={menuRef}>
            <button className={styles.menuButton} onClick={handleMenuClick}>
              ⋯
            </button>
            {showMenu && (
              <div className={styles.menu}>
                <button className={styles.menuItem} onClick={handleDeleteClick}>
                  删除
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 更新时间 */}
        <div className={styles.timeRow}>{formatDateTime(project.updatedAt)}</div>

        {/* 描述区域 */}
        <div className={styles.description}>
          {project.description || '无描述'}
        </div>

        {/* 标签区域 */}
        <div className={styles.tagsRow}>
          {(project.tags || []).map((tag, index) => (
            <div
              key={tag}
              className={styles.tag}
              style={{ backgroundColor: getTagColor(tag) }}
              onMouseEnter={() => setHoveredTagIndex(index)}
              onMouseLeave={() => setHoveredTagIndex(null)}
            >
              <span className={styles.tagText}>{tag}</span>
              {hoveredTagIndex === index && (
                <button
                  className={styles.tagRemove}
                  onClick={(e) => handleRemoveTag(e, tag)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {isAddingTag ? (
            <input
              ref={inputRef}
              type="text"
              className={styles.tagInput}
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              onKeyDown={handleInputKeyDown}
              onClick={handleInputClick}
              onBlur={handleCancelAddTag}
              placeholder="输入标签..."
            />
          ) : (
            <button className={styles.addTagButton} onClick={handleAddTagClick}>
              + 添加标签
            </button>
          )}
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
