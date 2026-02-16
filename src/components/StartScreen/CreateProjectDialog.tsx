import { useState, useEffect } from 'react';
import styles from './CreateProjectDialog.module.css';

interface CreateProjectDialogProps {
  onCreateProject: (name: string, description: string) => void;
  onClose: () => void;
  isCreating: boolean;
}

export default function CreateProjectDialog({
  onCreateProject,
  onClose,
  isCreating,
}: CreateProjectDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ name?: string }>({});

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const validate = (): boolean => {
    const newErrors: { name?: string } = {};

    if (!name.trim()) {
      newErrors.name = '项目名称不能为空';
    } else if (name.trim().length < 2) {
      newErrors.name = '项目名称至少2个字符';
    } else if (name.trim().length > 50) {
      newErrors.name = '项目名称不能超过50个字符';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    onCreateProject(name.trim(), description.trim());
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>创建新项目</h2>
          <button
            className={styles.closeBtn}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className={styles.content}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-name">
                项目名称 <span className={styles.required}>*</span>
              </label>
              <input
                id="project-name"
                type="text"
                className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
                placeholder="输入项目名称..."
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors({});
                }}
                disabled={isCreating}
                autoFocus
              />
              {errors.name && <span className={styles.error}>{errors.name}</span>}
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-description">
                项目描述
              </label>
              <textarea
                id="project-description"
                className={styles.textarea}
                placeholder="输入项目描述..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                disabled={isCreating}
              />
            </div>
          </div>

          <div className={styles.footer}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
              disabled={isCreating}
            >
              取消
            </button>
            <button
              type="submit"
              className={styles.createBtn}
              disabled={isCreating}
            >
              {isCreating ? '创建中...' : '创建'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
