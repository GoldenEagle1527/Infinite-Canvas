import { useState } from 'react';
import styles from './NewProjectPanel.module.css';

interface NewProjectPanelProps {
  onCreateProject: (name: string, description: string) => void;
  onOpenSettings: () => void;
  isCreating: boolean;
}

export default function NewProjectPanel({
  onCreateProject,
  onOpenSettings,
  isCreating,
}: NewProjectPanelProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ name?: string }>({});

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
    
    // 清空表单
    setName('');
    setDescription('');
    setErrors({});
  };

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <h1 className={styles.mainTitle}>Infinite Canvas</h1>
        <button
          className={styles.settingsBtn}
          onClick={onOpenSettings}
          title="项目设置"
        >
          ⚙️
        </button>
      </div>

      <div className={styles.formSection}>
        <h2 className={styles.sectionTitle}>创建新项目</h2>
        
        <form className={styles.form} onSubmit={handleSubmit}>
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

          <button
            type="submit"
            className={styles.submitBtn}
            disabled={isCreating}
          >
            {isCreating ? '创建中...' : '创建项目'}
          </button>
        </form>
      </div>

      <div className={styles.illustration}>
        <div className={styles.illustrationIcon}>🚀</div>
        <p className={styles.illustrationText}>
          开始你的新项目,创建无限可能
        </p>
      </div>
    </div>
  );
}
