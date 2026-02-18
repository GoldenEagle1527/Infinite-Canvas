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
  const [apiEnabled, setApiEnabled] = useState(settings.apiEnabled !== false);
  const [apiPort, setApiPort] = useState(settings.apiPort || 3000);

  useEffect(() => {
    setProjectsDir(settings.projectsDirectory);
    setApiEnabled(settings.apiEnabled !== false);
    setApiPort(settings.apiPort || 3000);
  }, [settings.projectsDirectory, settings.apiEnabled, settings.apiPort]);

  const handleSelectDirectory = async () => {
    if (!window.electronAPI?.selectDirectory) return;

    const selectedDir = await window.electronAPI.selectDirectory();
    if (selectedDir) {
      setProjectsDir(selectedDir);
    }
  };

  const handleSave = () => {
    const updates: Partial<AppSettings> = {};
    if (projectsDir !== settings.projectsDirectory) {
      updates.projectsDirectory = projectsDir;
    }
    if (apiEnabled !== (settings.apiEnabled !== false)) {
      updates.apiEnabled = apiEnabled;
    }
    if (apiPort !== (settings.apiPort || 3000)) {
      updates.apiPort = apiPort;
    }
    if (Object.keys(updates).length > 0) {
      onSave(updates);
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

          <div className={styles.divider} />

          <div className={styles.field}>
            <label className={styles.label}>HTTP API 服务器</label>
            <div className={styles.switchRow}>
              <span className={styles.switchLabel}>启用 API 服务器</span>
              <button
                className={`${styles.toggleSwitch} ${apiEnabled ? styles.toggleOn : ''}`}
                onClick={() => setApiEnabled(!apiEnabled)}
                title={apiEnabled ? '点击关闭' : '点击开启'}
              >
                <span className={styles.toggleKnob} />
              </button>
            </div>
            {apiEnabled && (
              <div className={styles.portControl}>
                <label className={styles.portLabel}>监听端口</label>
                <input
                  type="number"
                  className={styles.portInput}
                  value={apiPort}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 1 && val <= 65535) {
                      setApiPort(val);
                    }
                  }}
                  min={1}
                  max={65535}
                />
              </div>
            )}
            <p className={styles.hint}>
              启用后，外部程序可通过 HTTP API 调用已发布的工作流。
              {apiEnabled && ` 监听地址: 0.0.0.0:${apiPort}`}
              {apiEnabled && <><br />修改端口后需重启应用生效。</>}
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
