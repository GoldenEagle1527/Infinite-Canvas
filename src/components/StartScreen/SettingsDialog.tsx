import { useState, useEffect } from 'react';
import styles from './SettingsDialog.module.css';
import type { AppSettings } from '@/types/project';

interface SettingsDialogProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (updates: Partial<AppSettings>) => void;
}

export default function SettingsDialog({ settings, onClose, onSave }: SettingsDialogProps) {
  const [projectsDir, setProjectsDir] = useState(settings.projectsDirectory);

  useEffect(() => {
    setProjectsDir(settings.projectsDirectory);
  }, [settings.projectsDirectory]);

  const handleSelectDirectory = async () => {
    if (!window.electronAPI?.selectDirectory) return;

    const selectedDir = await window.electronAPI.selectDirectory();
    if (selectedDir) {
      setProjectsDir(selectedDir);
    }
  };

  const handleSave = () => {
    if (projectsDir !== settings.projectsDirectory) {
      onSave({ projectsDirectory: projectsDir });
    }
    onClose();
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  // ESC 键关闭
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>项目设置</h2>
          <button className={styles.closeBtn} onClick={onClose}>
            ×
          </button>
        </div>

        <div className={styles.content}>
          <div className={styles.field}>
            <label className={styles.label}>项目存储路径</label>
            <div className={styles.pathControl}>
              <input
                type="text"
                className={styles.pathInput}
                value={projectsDir}
                readOnly
              />
              <button
                className={styles.browseBtn}
                onClick={handleSelectDirectory}
              >
                浏览...
              </button>
            </div>
            <p className={styles.hint}>
              所有项目文件将保存在此目录下
            </p>
          </div>
        </div>

        <div className={styles.footer}>
          <button className={styles.cancelBtn} onClick={onClose}>
            取消
          </button>
          <button className={styles.saveBtn} onClick={handleSave}>
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
