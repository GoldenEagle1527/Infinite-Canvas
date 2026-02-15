import { useState, useEffect, useRef } from 'react';
import styles from './SettingsPanel.module.css';

interface ArrayItem {
  id: string;
  value: string;
}

interface Props {
  value: string; // JSON string
  onChange: (value: string) => void;
  type: 'array' | 'set';
}

export default function ArrayEditor({ value, onChange, type }: Props) {
  // Use a ref to prevent re-parsing when the update comes from us
  const isInternalUpdate = useRef(false);

  const parseValue = (val: string): ArrayItem[] => {
      try {
        const parsed = JSON.parse(val || '[]');
        if (Array.isArray(parsed)) {
            return parsed.map(v => ({
                id: Math.random().toString(36).substr(2, 9),
                value: typeof v === 'string' ? v : JSON.stringify(v)
            }));
        }
      } catch (e) {
        console.error('Failed to parse JSON value for editor', e);
      }
      return [];
  };

  const [items, setItems] = useState<ArrayItem[]>(() => parseValue(value));

  useEffect(() => {
    if (!isInternalUpdate.current) {
        setItems(parseValue(value));
    } else {
        isInternalUpdate.current = false;
    }
  }, [value, type]);

  const updateParent = (newItems: ArrayItem[]) => {
    isInternalUpdate.current = true;
    try {
      const result = newItems.map(i => i.value);
      onChange(JSON.stringify(result)); // Set is also represented as array in JSON for storage
    } catch (e) {
      console.error('Failed to stringify editor value', e);
    }
  };

  const handleAdd = () => {
    const newItems = [...items, { id: Math.random().toString(36).substr(2, 9), value: '' }];
    setItems(newItems);
  };

  const handleRemove = (id: string) => {
    const newItems = items.filter(i => i.id !== id);
    setItems(newItems);
    updateParent(newItems);
  };

  const handleChange = (id: string, newValue: string) => {
    const newItems = items.map(i => i.id === id ? { ...i, value: newValue } : i);
    setItems(newItems);
    updateParent(newItems);
  };

  return (
    <div className={styles.editorContainer}>
      {items.map((item, index) => (
        <div key={item.id} className={styles.kvRow}>
          <span className={styles.indexLabel}>{index + 1}.</span>
          <input
            className={styles.inputSmall}
            style={{ flex: 1 }}
            value={item.value}
            onChange={(e) => handleChange(item.id, e.target.value)}
            placeholder="Value"
          />
          <button
            className={styles.deleteBtn}
            onClick={() => handleRemove(item.id)}
            title="删除"
          >
            ×
          </button>
        </div>
      ))}
      <button className={styles.addBtn} onClick={handleAdd}>
        + 添加项
      </button>
    </div>
  );
}
