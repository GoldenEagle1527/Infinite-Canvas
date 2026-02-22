import { useState, useCallback, useRef, useEffect } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import type { IOField } from '@/types';
import styles from './IOPanel.module.css';

/**
 * IOPanel - IO Schema 编辑面板
 * 
 * 上半区：Input Schema
 * 下半区：Output Schema
 */
export default function IOPanel() {
  const inputSchema = useProjectFlowStore((s) => s.inputSchema);
  const outputSchema = useProjectFlowStore((s) => s.outputSchema);
  const addInputField = useProjectFlowStore((s) => s.addInputField);
  const removeInputField = useProjectFlowStore((s) => s.removeInputField);
  const updateInputField = useProjectFlowStore((s) => s.updateInputField);
  const addOutputField = useProjectFlowStore((s) => s.addOutputField);
  const removeOutputField = useProjectFlowStore((s) => s.removeOutputField);
  const updateOutputField = useProjectFlowStore((s) => s.updateOutputField);
  const setInputSchema = useProjectFlowStore((s) => s.setInputSchema);
  const setOutputSchema = useProjectFlowStore((s) => s.setOutputSchema);

  const [inputSourceMode, setInputSourceMode] = useState(false);
  const [outputSourceMode, setOutputSourceMode] = useState(false);

  return (
    <div className={styles.panel}>
      {/* Input Schema 区域 */}
      <div className={styles.section}>
        <div className={styles.header}>
          <h2 className={styles.title}>Input Schema</h2>
          <div className={styles.headerActions}>
            <button
              className={styles.sourceBtn}
              onClick={() => setInputSourceMode(!inputSourceMode)}
              title={inputSourceMode ? '切换到可视化模式' : '切换到源码模式'}
            >
              {'</>'}
            </button>
            <button
              className={styles.addBtn}
              onClick={addInputField}
              title="添加字段"
            >
              +
            </button>
          </div>
        </div>

        <div className={styles.content}>
          {inputSourceMode ? (
            <SourceEditor
              schema={inputSchema}
              onApply={(fields) => {
                setInputSchema(fields);
                setInputSourceMode(false);
              }}
              onCancel={() => setInputSourceMode(false)}
            />
          ) : (
            <>
              {inputSchema.length === 0 ? (
                <div className={styles.empty}>暂无输入字段</div>
              ) : (
                <div className={styles.fieldList}>
                  {inputSchema.map((field) => (
                    <SchemaFieldRow
                      key={field.name}
                      field={field}
                      isInput={true}
                      onUpdate={(updated) => updateInputField(field.name, updated)}
                      onRemove={() => removeInputField(field.name)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* 分隔线 */}
      <div className={styles.divider} />

      {/* Output Schema 区域 */}
      <div className={styles.section}>
        <div className={styles.header}>
          <h2 className={styles.title}>Output Schema</h2>
          <div className={styles.headerActions}>
            <button
              className={styles.sourceBtn}
              onClick={() => setOutputSourceMode(!outputSourceMode)}
              title={outputSourceMode ? '切换到可视化模式' : '切换到源码模式'}
            >
              {'</>'}
            </button>
            <button
              className={styles.addBtn}
              onClick={addOutputField}
              title="添加字段"
            >
              +
            </button>
          </div>
        </div>

        <div className={styles.content}>
          {outputSourceMode ? (
            <SourceEditor
              schema={outputSchema}
              onApply={(fields) => {
                setOutputSchema(fields);
                setOutputSourceMode(false);
              }}
              onCancel={() => setOutputSourceMode(false)}
            />
          ) : (
            <>
              {outputSchema.length === 0 ? (
                <div className={styles.empty}>暂无输出字段</div>
              ) : (
                <div className={styles.fieldList}>
                  {outputSchema.map((field) => (
                    <SchemaFieldRow
                      key={field.name}
                      field={field}
                      isInput={false}
                      onUpdate={(updated) => updateOutputField(field.name, updated)}
                      onRemove={() => removeOutputField(field.name)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 源码编辑器组件
 */
interface SourceEditorProps {
  schema: IOField[];
  onApply: (fields: IOField[]) => void;
  onCancel: () => void;
}

function SourceEditor({ schema, onApply, onCancel }: SourceEditorProps) {
  const [jsonText, setJsonText] = useState(() => JSON.stringify(schema, null, 2));
  const [error, setError] = useState<string | null>(null);

  const handleApply = () => {
    try {
      const parsed = JSON.parse(jsonText);
      
      // 验证是否是数组
      if (!Array.isArray(parsed)) {
        setError('必须是 JSON 数组格式');
        return;
      }

      // 验证每个元素是否有 name 和 type 字段
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i];
        if (!item.name || typeof item.name !== 'string') {
          setError(`第 ${i + 1} 个元素缺少有效的 name 字段`);
          return;
        }
        if (!item.type || typeof item.type !== 'string') {
          setError(`第 ${i + 1} 个元素缺少有效的 type 字段`);
          return;
        }
        // 验证 type 是否是允许的值
        const validTypes = ['string', 'number', 'boolean', 'object', 'array'];
        if (!validTypes.includes(item.type)) {
          setError(`第 ${i + 1} 个元素的 type 必须是以下之一: ${validTypes.join(', ')}`);
          return;
        }
      }

      // 检查是否有重复的字段名
      const names = parsed.map((item: IOField) => item.name);
      const uniqueNames = new Set(names);
      if (names.length !== uniqueNames.size) {
        setError('存在重复的字段名');
        return;
      }

      // 验证通过，应用更改
      setError(null);
      onApply(parsed as IOField[]);
    } catch (e) {
      setError(`JSON 解析错误: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className={styles.sourceEditor}>
      <textarea
        className={styles.sourceTextarea}
        value={jsonText}
        onChange={(e) => setJsonText(e.target.value)}
        spellCheck={false}
      />
      {error && <div className={styles.sourceError}>{error}</div>}
      <div className={styles.sourceActions}>
        <button className={styles.sourceBtnApply} onClick={handleApply}>
          应用
        </button>
        <button className={styles.sourceBtnCancel} onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}

/**
 * 单个字段行组件（竖向小卡片布局）
 */
interface SchemaFieldRowProps {
  field: IOField;
  isInput: boolean;
  onUpdate: (field: IOField) => void;
  onRemove: () => void;
}

function SchemaFieldRow({ field, isInput, onUpdate, onRemove }: SchemaFieldRowProps) {
  const [localField, setLocalField] = useState(field);
  const [showTypeSelector, setShowTypeSelector] = useState(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const typeSelectorRef = useRef<HTMLDivElement>(null);

  // 当外部 field 变化时同步到本地状态
  // 只有当字段名变化时才更新(避免输入过程中失去焦点)
  useEffect(() => {
    if (field.name !== localField.name) {
      setLocalField(field);
    }
  }, [field, localField.name]);

  // 点击外部关闭类型选择器
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (typeSelectorRef.current && !typeSelectorRef.current.contains(event.target as Node)) {
        setShowTypeSelector(false);
      }
    };

    if (showTypeSelector) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showTypeSelector]);

  // 防抖更新
  const debouncedUpdate = useCallback(
    (updated: IOField) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        onUpdate(updated);
      }, 300);
    },
    [onUpdate]
  );

  const handleChange = useCallback(
    (changes: Partial<IOField>) => {
      const updated = { ...localField, ...changes };
      setLocalField(updated);
      debouncedUpdate(updated);
    },
    [localField, debouncedUpdate]
  );

  // 类型图标映射
  const getTypeIcon = (type: IOField['type']) => {
    switch (type) {
      case 'string': return 'Aa';
      case 'number': return '123';
      case 'boolean': return '✓';
      case 'object': return '{}';
      case 'array': return '[]';
      default: return '?';
    }
  };

  const getTypeLabel = (type: IOField['type']) => {
    switch (type) {
      case 'string': return '文本';
      case 'number': return '数字';
      case 'boolean': return '布尔';
      case 'object': return '对象';
      case 'array': return '数组';
      default: return type;
    }
  };

  return (
    <div className={styles.fieldCard}>
      {/* 卡片标题栏：字段名 + 类型图标 + 删除 */}
      <div className={styles.cardHeader}>
        <input
          type="text"
          className={styles.cardTitleInput}
          placeholder="字段名"
          value={localField.name}
          onChange={(e) => handleChange({ name: e.target.value })}
        />
        <div className={styles.typeSelector} ref={typeSelectorRef}>
          <button
            className={styles.typeButton}
            onClick={() => setShowTypeSelector(!showTypeSelector)}
            title={`类型: ${getTypeLabel(localField.type)}`}
          >
            {getTypeIcon(localField.type)}
          </button>
          {showTypeSelector && (
            <div className={styles.typeModal}>
              <div className={styles.typeModalTitle}>选择类型</div>
              <div className={styles.typeOptions}>
                {(['string', 'number', 'boolean', 'object', 'array'] as const).map((type) => (
                  <button
                    key={type}
                    className={`${styles.typeOption} ${localField.type === type ? styles.typeOptionActive : ''}`}
                    onClick={() => {
                      handleChange({ type });
                      setShowTypeSelector(false);
                    }}
                  >
                    <span className={styles.typeOptionIcon}>{getTypeIcon(type)}</span>
                    <span className={styles.typeOptionLabel}>{getTypeLabel(type)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button
          className={styles.cardDeleteBtn}
          onClick={onRemove}
          title="删除字段"
        >
          ×
        </button>
      </div>

      {/* 卡片内容区 */}
      <div className={styles.cardBody}>
        {/* 默认值 + 必填（仅 Input Schema 显示） */}
        {isInput && (
          <div className={styles.cardRow}>
            <input
              type="text"
              className={styles.cardInput}
              placeholder="默认值（JSON 格式）"
              value={localField.defaultValue || ''}
              onChange={(e) => handleChange({ defaultValue: e.target.value })}
            />
            <label className={styles.cardRequired} title="必填">
              <input
                type="checkbox"
                checked={localField.required || false}
                onChange={(e) => handleChange({ required: e.target.checked })}
              />
              <span>必填</span>
            </label>
          </div>
        )}

        {/* 描述 */}
        <div className={styles.cardField}>
          <textarea
            className={styles.cardTextarea}
            placeholder="描述（可选）"
            value={localField.description || ''}
            onChange={(e) => handleChange({ description: e.target.value })}
            rows={2}
          />
        </div>
      </div>
    </div>
  );
}
