import { useState, useRef, useEffect } from 'react';
import styles from './FilterBar.module.css';

const TAG_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e',
  '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6',
];

export function getTagColor(tag: string): string {
  const hash = tag.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return TAG_COLORS[hash % TAG_COLORS.length];
}

interface FilterBarProps {
  projectCount: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  allTags: string[];
  selectedTags: string[];
  onSelectedTagsChange: (tags: string[]) => void;
}

export default function FilterBar({
  projectCount,
  searchQuery,
  onSearchChange,
  allTags,
  selectedTags,
  onSelectedTagsChange,
}: FilterBarProps) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    if (isDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDropdownOpen]);

  const handleToggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      onSelectedTagsChange(selectedTags.filter(t => t !== tag));
    } else {
      onSelectedTagsChange([...selectedTags, tag]);
    }
  };

  const handleClearFilters = () => {
    onSelectedTagsChange([]);
    setIsDropdownOpen(false);
  };

  const getDropdownButtonText = () => {
    if (selectedTags.length === 0) {
      return '全部标签 ▾';
    }
    return `${selectedTags.length} 个标签 ▾`;
  };

  return (
    <div className={styles.filterBar}>
      <div className={styles.leftSection}>
        <div className={styles.projectCount}>
          {projectCount} 个项目
        </div>

        <div className={styles.tagFilter} ref={dropdownRef}>
          <button
            className={styles.tagButton}
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          >
            {getDropdownButtonText()}
          </button>

          {isDropdownOpen && (
            <div className={styles.dropdown}>
              <div className={styles.dropdownContent}>
                {allTags.length === 0 ? (
                  <div className={styles.emptyMessage}>暂无标签</div>
                ) : (
                  allTags.map(tag => (
                    <label key={tag} className={styles.tagItem}>
                      <input
                        type="checkbox"
                        checked={selectedTags.includes(tag)}
                        onChange={() => handleToggleTag(tag)}
                        className={styles.checkbox}
                      />
                      <span
                        className={styles.tagLabel}
                        style={{ color: getTagColor(tag) }}
                      >
                        {tag}
                      </span>
                    </label>
                  ))
                )}
              </div>
              {selectedTags.length > 0 && (
                <div className={styles.dropdownFooter}>
                  <button
                    className={styles.clearButton}
                    onClick={handleClearFilters}
                  >
                    清除筛选
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={styles.searchBox}>
        <span className={styles.searchIcon}>🔍</span>
        <input
          type="text"
          className={styles.searchInput}
          placeholder="搜索项目..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
    </div>
  );
}
