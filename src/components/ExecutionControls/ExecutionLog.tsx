/**
 * ExecutionLog — 底部可折叠的执行日志面板
 *
 * 功能：
 * - 显示 executionStore.context.logs
 * - 每条日志显示：时间戳、节点名、级别图标、消息
 * - 支持清空日志
 * - 苹果风格：毛玻璃背景
 */

import { useState, useRef, useEffect, useMemo } from 'react';
import { useExecutionStore } from '@/store/useExecutionStore';
import styles from './ExecutionLog.module.css';

/** 线程标签颜色数组 */
const THREAD_COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

/** 根据 threadId 获取稳定的线程颜色 */
function getThreadColor(threadId: string): string {
  let hash = 0;
  for (let i = 0; i < threadId.length; i++) {
    hash = ((hash << 5) - hash + threadId.charCodeAt(i)) | 0;
  }
  return THREAD_COLORS[Math.abs(hash) % THREAD_COLORS.length];
}

/** 级别对应的图标 */
const levelIcons: Record<string, string> = {
  info: 'ℹ️',
  warn: '⚠️',
  error: '❌',
};

/** 格式化时间戳为 HH:MM:SS.mmm */
function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
}

export function ExecutionLog() {
  const logs = useExecutionStore((s) => s.context.logs);
  const status = useExecutionStore((s) => s.context.status);
  const threads = useExecutionStore((s) => s.threads);
  const clearLogs = useExecutionStore((s) => s.clearLogs);
  const [isCollapsed, setIsCollapsed] = useState(true);
  const logEndRef = useRef<HTMLDivElement>(null);

  // 创建 threadId 到 startNodeName 的映射
  const threadNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    threads.forEach((t) => { map[t.threadId] = t.startNodeName; });
    return map;
  }, [threads]);

  // 自动滚动到底部
  useEffect(() => {
    if (!isCollapsed && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, isCollapsed]);

  // 有新日志时自动展开
  useEffect(() => {
    if (logs.length > 0 && status === 'running') {
      setIsCollapsed(false);
    }
  }, [logs.length, status]);

  const statusLabel =
    status === 'running'
      ? '执行中...'
      : status === 'completed'
        ? '执行完成'
        : status === 'error'
          ? '执行出错'
          : '就绪';

  return (
    <div className={`${styles.container} ${isCollapsed ? styles.collapsed : ''}`}>
      {/* 标题栏 */}
      <div
        className={styles.header}
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className={styles.headerLeft}>
          <span className={styles.chevron}>{isCollapsed ? '▲' : '▼'}</span>
          <span className={styles.title}>执行日志</span>
          <span className={`${styles.statusBadge} ${styles[status]}`}>
            {statusLabel}
          </span>
          {logs.length > 0 && (
            <span className={styles.logCount}>{logs.length} 条</span>
          )}
        </div>
        <div className={styles.headerRight}>
          {logs.length > 0 && (
            <button
              className={styles.clearBtn}
              onClick={(e) => {
                e.stopPropagation();
                clearLogs();
              }}
              title="清空日志"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {/* 日志列表 */}
      {!isCollapsed && (
        <div className={styles.logList}>
          {logs.length === 0 ? (
            <div className={styles.emptyState}>暂无日志，运行流程后会在此显示执行记录</div>
          ) : (
            logs.map((log, index) => (
              <div
                key={index}
                className={`${styles.logItem} ${styles[`level_${log.level}`]}`}
              >
                <span className={styles.logTimestamp}>
                  {formatTimestamp(log.timestamp)}
                </span>
                <span className={styles.logIcon}>{levelIcons[log.level] ?? 'ℹ️'}</span>
                {log.threadId && (
                  <span
                    className={styles.threadTag}
                    style={{ backgroundColor: getThreadColor(log.threadId) }}
                  >
                    {log.startNodeName || threadNameMap[log.threadId] || log.threadId}
                  </span>
                )}
                <span className={styles.logNodeName}>[{log.nodeName}]</span>
                <span className={styles.logMessage}>{log.message}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      )}
    </div>
  );
}
