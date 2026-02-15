import { useState, useEffect, useRef } from 'react';
import styles from './SettingsPanel.module.css';

interface KeyValuePair {
  id: string;
  key: string;
  value: string;
}

interface Props {
  value: string; // JSON string
  onChange: (value: string) => void;
  type: 'object' | 'map';
}

export default function KeyValueEditor({ value, onChange, type }: Props) {
  // Use a ref to prevent re-parsing when the update comes from us
  const isInternalUpdate = useRef(false);
  
  const parseValue = (val: string, t: 'object' | 'map'): KeyValuePair[] => {
      try {
        const parsed = JSON.parse(val || (t === 'object' ? '{}' : '[]'));
        
        if (t === 'object') {
          return Object.entries(parsed).map(([k, v]) => ({
            id: Math.random().toString(36).substr(2, 9),
            key: k,
            value: typeof v === 'string' ? v : JSON.stringify(v)
          }));
        } else { // map
          if (Array.isArray(parsed)) {
              return parsed.map(([k, v]) => ({
                  id: Math.random().toString(36).substr(2, 9),
                  key: String(k),
                  value: typeof v === 'string' ? v : JSON.stringify(v)
              }));
          }
        }
      } catch (e) {
        console.error('Failed to parse JSON value for editor', e);
      }
      return [];
  };

  const [pairs, setPairs] = useState<KeyValuePair[]>(() => parseValue(value, type));

  useEffect(() => {
    if (!isInternalUpdate.current) {
        setPairs(parseValue(value, type));
    } else {
        isInternalUpdate.current = false;
    }
  }, [value, type]);

  const updateParent = (newPairs: KeyValuePair[]) => {
    isInternalUpdate.current = true;
    try {
      let result;
      if (type === 'object') {
        result = newPairs.reduce((acc, pair) => {
          if (pair.key) acc[pair.key] = pair.value; 
          return acc;
        }, {} as Record<string, string>);
      } else {
        result = newPairs.filter(p => p.key).map(p => [p.key, p.value]);
      }
      onChange(JSON.stringify(result));
    } catch (e) {
      console.error('Failed to stringify editor value', e);
    }
  };

  const handleAdd = () => {
    const newPairs = [...pairs, { id: Math.random().toString(36).substr(2, 9), key: '', value: '' }];
    setPairs(newPairs);
    // Don't update parent immediately on add, allow user to type first
  };

  const handleRemove = (id: string) => {
    const newPairs = pairs.filter(p => p.id !== id);
    setPairs(newPairs);
    updateParent(newPairs);
  };

  const handleChange = (id: string, field: 'key' | 'value', newValue: string) => {
    const newPairs = pairs.map(p => p.id === id ? { ...p, [field]: newValue } : p);
    setPairs(newPairs);
    updateParent(newPairs);
  };

  return (
    <div className={styles.editorContainer}>
      {pairs.map((pair) => (
        <div key={pair.id} className={styles.kvRow}>
          <input
            className={styles.inputSmall}
            style={{ flex: 1 }}
            value={pair.key}
            onChange={(e) => handleChange(pair.id, 'key', e.target.value)}
            placeholder="Key"
          />
          <span className={styles.kvSeparator}>:</span>
          <input
            className={styles.inputSmall}
            style={{ flex: 1 }}
            value={pair.value}
            onChange={(e) => handleChange(pair.id, 'value', e.target.value)}
            placeholder="Value"
          />
          <button
            className={styles.deleteBtn}
            onClick={() => handleRemove(pair.id)}
            title="删除"
          >
            ×
          </button>
        </div>
      ))}
      <button className={styles.addBtn} onClick={handleAdd}>
        + 添加键值对
      </button>
    </div>
  );
}
