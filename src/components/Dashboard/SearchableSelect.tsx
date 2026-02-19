import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import styles from './SearchableSelect.module.css';

interface SearchableSelectProps {
  options: Array<{ value: string; label: string }>;
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
}

const SearchableSelect = React.memo(function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = '全部',
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 当前选中项的 label
  const selectedLabel = useMemo(() => {
    if (!value) return '';
    const option = options.find(o => o.value === value);
    return option?.label || '';
  }, [value, options]);

  // 过滤后的选项
  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options;
    const query = searchQuery.toLowerCase();
    return options.filter(o => o.label.toLowerCase().includes(query));
  }, [options, searchQuery]);

  // 点击外部关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // 键盘导航
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightIndex(prev => 
          prev < filteredOptions.length ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightIndex(prev => prev > -1 ? prev - 1 : -1);
        break;
      case 'Enter':
        e.preventDefault();
        if (highlightIndex === -1) {
          // 选择 "全部"
          onChange(null);
        } else if (highlightIndex < filteredOptions.length) {
          onChange(filteredOptions[highlightIndex].value);
        }
        setIsOpen(false);
        setSearchQuery('');
        break;
      case 'Escape':
        setIsOpen(false);
        setSearchQuery('');
        break;
    }
  }, [isOpen, filteredOptions, highlightIndex, onChange]);

  // 选择选项
  const handleSelect = useCallback((optionValue: string | null) => {
    onChange(optionValue);
    setIsOpen(false);
    setSearchQuery('');
  }, [onChange]);

  // 清除选择
  const handleClear = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(null);
    setSearchQuery('');
  }, [onChange]);

  // 打开下拉
  const handleOpen = useCallback(() => {
    setIsOpen(true);
    setHighlightIndex(-1);
    // 打开时聚焦输入框
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  return (
    <div className={styles.container} ref={containerRef} onKeyDown={handleKeyDown}>
      <div className={styles.inputWrapper} onClick={handleOpen}>
        {isOpen ? (
          <input
            ref={inputRef}
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setHighlightIndex(-1);
            }}
            placeholder={value ? selectedLabel : placeholder}
          />
        ) : (
          <span className={value ? styles.selectedText : styles.placeholderText}>
            {value ? selectedLabel : placeholder}
          </span>
        )}
        {value && !isOpen ? (
          <button className={styles.clearBtn} onClick={handleClear} title="清除选择">
            ×
          </button>
        ) : (
          <span className={`${styles.arrow} ${isOpen ? styles.arrowOpen : ''}`}>
            ▼
          </span>
        )}
      </div>

      {isOpen && (
        <div className={styles.dropdown} ref={listRef}>
          {/* "全部" 选项 */}
          <div
            className={`${styles.option} ${highlightIndex === -1 ? styles.highlighted : ''} ${!value ? styles.selected : ''}`}
            onClick={() => handleSelect(null)}
            onMouseEnter={() => setHighlightIndex(-1)}
          >
            {placeholder}
          </div>
          {/* 过滤后的选项 */}
          {filteredOptions.length === 0 ? (
            <div className={styles.noResults}>无匹配结果</div>
          ) : (
            filteredOptions.map((option, index) => (
              <div
                key={option.value}
                className={`${styles.option} ${index === highlightIndex ? styles.highlighted : ''} ${option.value === value ? styles.selected : ''}`}
                onClick={() => handleSelect(option.value)}
                onMouseEnter={() => setHighlightIndex(index)}
              >
                {option.label}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
});

export default SearchableSelect;
