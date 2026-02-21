import { useState, useCallback } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import styles from './VarsPanel.module.css';

/**
 * VarsPanel - 全局变量管理面板（适配新 JS 架构）
 * 
 * 功能：
 * - 展示全局 vars Map（VarEntry[]）
 * - 添加/删除/编辑变量
 * - 直接调用 flowStore 方法触发 JS 文件更新
 */
export default function VarsPanel() {
  const vars = useProjectFlowStore((s) => s.vars);
  const addVar = useProjectFlowStore((s) => s.addVar);
  const removeVar = useProjectFlowStore((s) => s.removeVar);
  const updateVar = useProjectFlowStore((s) => s.updateVar);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState<{ key: string; value: string }>({ key: '', value: '' });

  // 开始编辑
  const handleStartEdit = useCallback((varEntry: { key: string; value: any }) => {
    setEditingKey(varEntry.key);
    setEditingValue({
      key: varEntry.key,
      value: JSON.stringify(varEntry.value, null, 2),
    });
  }, []);

  // 保存编辑
  const handleSaveEdit = useCallback(() => {
    if (!editingKey) return;

    try {
      const parsedValue = JSON.parse(editingValue.value);
      updateVar(editingKey, editingValue.key, parsedValue);
      setEditingKey(null);
    } catch (error) {
      alert('无效的 JSON 格式');
    }
  }, [editingKey, editingValue, updateVar]);

  // 取消编辑
  const handleCancelEdit = useCallback(() => {
    setEditingKey(null);
  }, []);

  // 删除变量
  const handleDelete = useCallback((key: string) => {
    if (confirm(`确定要删除变量 "${key}" 吗？`)) {
      removeVar(key);
    }
  }, [removeVar]);

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <h2 className={styles.title}>全局变量</h2>
        <button className={styles.addBtn} onClick={addVar} title="添加变量">
          + 添加变量
        </button>
      </div>

      <div className={styles.content}>
        {vars.length === 0 ? (
          <div className={styles.empty}>
            <p>暂无全局变量</p>
            <p className={styles.hint}>点击"添加变量"创建新变量</p>
          </div>
        ) : (
          <div className={styles.varList}>
            {vars.map((varEntry) => (
              <div key={varEntry.key} className={styles.varItem}>
                {editingKey === varEntry.key ? (
                  // 编辑模式
                  <div className={styles.editForm}>
                    <div className={styles.formGroup}>
                      <label className={styles.label}>Key:</label>
                      <input
                        type="text"
                        className={styles.input}
                        value={editingValue.key}
                        onChange={(e) =>
                          setEditingValue({ ...editingValue, key: e.target.value })
                        }
                      />
                    </div>
                    <div className={styles.formGroup}>
                      <label className={styles.label}>Value (JSON):</label>
                      <textarea
                        className={styles.textarea}
                        rows={4}
                        value={editingValue.value}
                        onChange={(e) =>
                          setEditingValue({ ...editingValue, value: e.target.value })
                        }
                      />
                    </div>
                    <div className={styles.actions}>
                      <button className={styles.saveBtn} onClick={handleSaveEdit}>
                        保存
                      </button>
                      <button className={styles.cancelBtn} onClick={handleCancelEdit}>
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  // 查看模式
                  <>
                    <div className={styles.varInfo}>
                      <div className={styles.varKey}>{varEntry.key}</div>
                      <div className={styles.varValue}>
                        <code>{JSON.stringify(varEntry.value)}</code>
                      </div>
                    </div>
                    <div className={styles.varActions}>
                      <button
                        className={styles.editBtn}
                        onClick={() => handleStartEdit(varEntry)}
                        title="编辑"
                      >
                        ✏️
                      </button>
                      <button
                        className={styles.deleteBtn}
                        onClick={() => handleDelete(varEntry.key)}
                        title="删除"
                      >
                        🗑️
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
