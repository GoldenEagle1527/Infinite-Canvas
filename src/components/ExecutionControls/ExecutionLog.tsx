/**
 * ExecutionLog — VSCode 终端风格的执行输出面板
 *
 * 功能：
 * - 默认只显示一行标题（Tab 栏），点击展开，点击外部自动收起
 * - 多个 Worker 通过标签页（Tab）切换
 * - 单个 Worker 的输出是纯文本字符串，通过不断拼接显示
 * - 仿 VSCode 终端样式：Tab 栏 + 等宽字体终端区域
 */

import { useState, useRef, useEffect } from 'react';
import { useProjectExecutionStore } from '@/store/ProjectStoreContext';
import type { TerminalTab } from '@/store/createExecutionStore';
import styles from './ExecutionLog.module.css';

export function ExecutionLog() {
  const terminalTabs = useProjectExecutionStore((s) => s.terminalTabs);
  const clearLogs = useProjectExecutionStore((s) => s.clearLogs);
  const status = useProjectExecutionStore((s) => s.context.status);
  
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLPreElement>(null);
  const scrollToBottomRef = useRef<boolean>(true);

  // 细粒度订阅：仅订阅当前激活 Tab 的终端输出
  const activeOutput = useProjectExecutionStore((s) =>
    activeTabId ? s.terminalOutputs[activeTabId] || '' : ''
  );

  // 自动激活第一个 Tab
  useEffect(() => {
    if (terminalTabs.length > 0 && !activeTabId) {
      setActiveTabId(terminalTabs[0].threadId);
    }
  }, [terminalTabs, activeTabId]);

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
  }, [activeOutput, isExpanded]);

  // 手动滚动时暂停自动滚动
  const handleScroll = () => {
    if (!terminalRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = terminalRef.current;
    const isAtBottom = Math.abs(scrollHeight - scrollTop - clientHeight) < 5;
    scrollToBottomRef.current = isAtBottom;
  };

  // 点击 Tab 栏切换展开/收起
  const handleTabBarClick = () => {
    setIsExpanded(!isExpanded);
  };

  // 点击 Tab 切换（阻止冒泡，避免触发收起）
  const handleTabClick = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveTabId(threadId);
    if (!isExpanded) {
      setIsExpanded(true);
    }
  };

  // 点击清空按钮（阻止冒泡）
  const handleClearClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearLogs();
  };

  const getStatusIcon = (tab: TerminalTab) => {
    switch (tab.status) {
      case 'running':
        return <span className={styles.spinner} />;
      case 'completed':
        return '✓';
      case 'error':
        return '✗';
    }
  };

  const statusLabel =
    status === 'running'
      ? '执行中...'
      : status === 'completed'
        ? '执行完成'
        : status === 'error'
          ? '执行出错'
          : '就绪';

  return (
    <div
      ref={containerRef}
      className={`${styles.container} ${isExpanded ? styles.expanded : styles.collapsed}`}
    >
      {/* Tab 栏（标题区域） - 点击展开/收起 */}
      <div
        className={styles.tabBar}
        onClick={handleTabBarClick}
        title={isExpanded ? '点击收起' : '点击展开'}
      >
        <div className={styles.tabList}>
          {terminalTabs.map((tab) => (
            <button
              key={tab.threadId}
              className={`${styles.tab} ${activeTabId === tab.threadId ? styles.tabActive : ''} ${styles[`tab_${tab.status}`]}`}
              onClick={(e) => handleTabClick(tab.threadId, e)}
            >
              <span className={styles.tabIcon}>{getStatusIcon(tab)}</span>
              <span className={styles.tabLabel}>{tab.label}</span>
            </button>
          ))}
          {terminalTabs.length === 0 && (
            <span className={styles.emptyTabLabel}>执行输出</span>
          )}
        </div>
        
        <div className={styles.tabBarActions}>
          <span className={`${styles.statusBadge} ${styles[status]}`}>
            {statusLabel}
          </span>
          {terminalTabs.length > 0 && (
            <button
              className={styles.clearBtn}
              onClick={handleClearClick}
              title="清空所有输出"
            >
              清空
            </button>
          )}
          <span className={styles.expandIcon}>
            {isExpanded ? '▼' : '▲'}
          </span>
        </div>
      </div>

      {/* 终端输出区域 - 仅在展开时显示 */}
      {isExpanded && (
        <div className={styles.terminalContainer}>
          {terminalTabs.length === 0 ? (
            <div className={styles.emptyState}>
              暂无输出，运行流程后会在此显示执行记录
            </div>
          ) : (
            <pre
              ref={terminalRef}
              className={styles.terminal}
              onScroll={handleScroll}
            >
              {activeOutput || '等待输出...'}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
