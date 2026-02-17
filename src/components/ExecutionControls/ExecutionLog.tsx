/**
 * ExecutionLog — VSCode 终端风格的执行输出面板
 *
 * 功能：
 * - 默认只显示一行标题栏，点击展开，点击外部自动收起
 * - 单终端输出（不再有多 Tab 切换）
 * - 纯文本字符串输出
 * - 仿 VSCode 终端样式：标题栏 + 等宽字体终端区域
 */

import { useState, useRef, useEffect } from 'react';
import { useProjectExecutionStore } from '@/store/ProjectStoreContext';
import styles from './ExecutionLog.module.css';

export function ExecutionLog() {
  const clearLogs = useProjectExecutionStore((s) => s.clearLogs);
  const status = useProjectExecutionStore((s) => s.context.status);
  const terminalOutput = useProjectExecutionStore((s) => s.terminalOutput);
  const hideSystemLogs = useProjectExecutionStore((s) => s.hideSystemLogs);
  const toggleSystemLogs = useProjectExecutionStore((s) => s.toggleSystemLogs);
  
  const [isExpanded, setIsExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLPreElement>(null);
  const scrollToBottomRef = useRef<boolean>(true);

  // 执行时自动展开输出区域
  useEffect(() => {
    if (status === 'running' && !isExpanded) {
      setIsExpanded(true);
    }
  }, [status, isExpanded]);

  // 点击外部自动收起
  useEffect(() => {
    if (!isExpanded) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsExpanded(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isExpanded]);

  // 自动滚动到底部（使用 requestAnimationFrame 节流）
  useEffect(() => {
    if (!scrollToBottomRef.current || !terminalRef.current || !isExpanded) return;
    
    const raf = requestAnimationFrame(() => {
      if (terminalRef.current) {
        terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
      }
    });

    return () => cancelAnimationFrame(raf);
  }, [terminalOutput, isExpanded]);

  // 手动滚动时暂停自动滚动
  const handleScroll = () => {
    if (!terminalRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = terminalRef.current;
    const isAtBottom = Math.abs(scrollHeight - scrollTop - clientHeight) < 5;
    scrollToBottomRef.current = isAtBottom;
  };

  // 点击标题栏切换展开/收起
  const handleTitleBarClick = () => {
    setIsExpanded(!isExpanded);
  };

  // 点击清空按钮（阻止冒泡）
  const handleClearClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearLogs();
  };

  // 切换系统日志显示（阻止冒泡）
  const handleToggleSystemLogs = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleSystemLogs();
  };

  const statusLabel =
    status === 'running'
      ? '执行中...'
      : status === 'completed'
        ? '执行完成'
        : status === 'error'
          ? '执行出错'
          : '就绪';

  const hasOutput = terminalOutput.length > 0;

  return (
    <div
      ref={containerRef}
      className={`${styles.container} ${isExpanded ? styles.expanded : styles.collapsed}`}
    >
      {/* 标题栏 - 点击展开/收起 */}
      <div
        className={styles.tabBar}
        onClick={handleTitleBarClick}
        title={isExpanded ? '点击收起' : '点击展开'}
      >
        <div className={styles.tabList}>
          <span className={styles.emptyTabLabel}>执行输出</span>
        </div>
        
        <div className={styles.tabBarActions}>
          <span className={`${styles.statusBadge} ${styles[status]}`}>
            {statusLabel}
          </span>
          {hasOutput && (
            <>
              <button
                className={`${styles.filterBtn} ${hideSystemLogs ? styles.active : ''}`}
                onClick={handleToggleSystemLogs}
                title={hideSystemLogs ? '显示系统输出' : '隐藏系统输出'}
              >
                {hideSystemLogs ? '🔍 显示系统' : '🔍 隐藏系统'}
              </button>
              <button
                className={styles.clearBtn}
                onClick={handleClearClick}
                title="清空所有输出"
              >
                清空
              </button>
            </>
          )}
          <span className={styles.expandIcon}>
            {isExpanded ? '▼' : '▲'}
          </span>
        </div>
      </div>

      {/* 终端输出区域 - 仅在展开时显示 */}
      {isExpanded && (
        <div className={styles.terminalContainer}>
          {!hasOutput ? (
            <div className={styles.emptyState}>
              暂无输出，运行流程后会在此显示执行记录
            </div>
          ) : (
            <pre
              ref={terminalRef}
              className={styles.terminal}
              onScroll={handleScroll}
            >
              {terminalOutput}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
