import { useState } from 'react';
import { useDashboardData } from './useDashboardData';
import RingChart from './RingChart';
import SearchableSelect from './SearchableSelect';
import DatePicker from './DatePicker';
import ExecutionGrid from './ExecutionGrid';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const {
    records,
    stats,
    modules,
    isLoading,
    selectedModule,
    setSelectedModule,
    selectedStatus,
    setSelectedStatus,
    selectedDate,
    setSelectedDate,
    total,
    page,
    pageSize,
    setPage,
    cancelExecution,
    downloadLog,
    refresh,
  } = useDashboardData();

  const [isEditingPage, setIsEditingPage] = useState(false);
  const [pageInput, setPageInput] = useState('');

  const totalPages = Math.ceil(total / pageSize);

  const handlePageClick = () => {
    setPageInput(String(page + 1));
    setIsEditingPage(true);
  };

  const handlePageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPageInput(e.target.value);
  };

  const handlePageInputBlur = () => {
    submitPageChange();
  };

  const handlePageInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      submitPageChange();
    } else if (e.key === 'Escape') {
      setIsEditingPage(false);
    }
  };

  const submitPageChange = () => {
    const newPage = parseInt(pageInput, 10);
    if (!isNaN(newPage) && newPage >= 1 && newPage <= totalPages) {
      setPage(newPage - 1);
    }
    setIsEditingPage(false);
  };

  return (
    <div className={styles.container}>
      {/* 头部 */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <h2 className={styles.title}>API 仪表盘</h2>
          <span className={styles.subtitle}>
            监控外部 API 调用的工作流执行情况
          </span>
        </div>
        <div className={styles.headerRight}>
          <span className={styles.statsQuick}>
            运行中: <strong>{stats.running}</strong> / 总计: <strong>{stats.total}</strong>
          </span>
          <button
            className={styles.refreshBtn}
            onClick={refresh}
            disabled={isLoading}
            title="刷新数据"
          >
            {isLoading ? '⏳' : '🔄'}
          </button>
        </div>
      </div>

      {/* 主体内容 */}
      <div className={styles.content}>
        {/* 左侧区域 */}
        <div className={styles.leftSection}>
          {/* 左上：环形图区域 */}
          <div className={styles.ringSection}>
            <RingChart stats={stats} />
          </div>

          {/* 左下：日期选择器区域 */}
          <div className={styles.dateSection}>
            <DatePicker
              value={selectedDate}
              onChange={setSelectedDate}
            />
          </div>
        </div>

        {/* 表格区域 */}
        <div className={styles.gridSection}>
          {/* 表格头部：筛选器 */}
          <div className={styles.gridToolbar}>
            <div className={styles.gridToolbarLeft}>
              <SearchableSelect
                options={modules.map(m => ({
                  value: m.versionId,
                  label: `${m.projectName} v${m.versionNumber}`,
                }))}
                value={selectedModule}
                onChange={setSelectedModule}
                placeholder="全部模块"
              />

              <select
                className={styles.tempSelect}
                value={selectedStatus || ''}
                onChange={(e) => setSelectedStatus(e.target.value || null)}
              >
                <option value="">全部状态</option>
                <option value="running">运行中</option>
                <option value="completed">已完成</option>
                <option value="error">错误</option>
                <option value="cancelled">已取消</option>
              </select>
            </div>
            <div className={styles.gridToolbarRight}>
              {total > pageSize && (
                <div className={styles.paginationInToolbar}>
                  <button
                    disabled={page === 0}
                    onClick={() => setPage(page - 1)}
                    className={styles.pageBtn}
                  >
                    ← 上一页
                  </button>
                  <div className={styles.pageInfo}>
                    第
                    {isEditingPage ? (
                      <input
                        type="text"
                        value={pageInput}
                        onChange={handlePageInputChange}
                        onBlur={handlePageInputBlur}
                        onKeyDown={handlePageInputKeyDown}
                        className={styles.pageInput}
                        autoFocus
                      />
                    ) : (
                      <span
                        className={styles.pageNumberClickable}
                        onClick={handlePageClick}
                      >
                        {page + 1}
                      </span>
                    )}
                    页 / 共 {totalPages} 页
                  </div>
                  <button
                    disabled={(page + 1) * pageSize >= total}
                    onClick={() => setPage(page + 1)}
                    className={styles.pageBtn}
                  >
                    下一页 →
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={styles.gridContent}>
            {isLoading && records.length === 0 ? (
              <div className={styles.loadingState}>加载中...</div>
            ) : records.length === 0 ? (
              <div className={styles.emptyState}>
                <span className={styles.emptyIcon}>📭</span>
                <p>暂无执行记录</p>
                <p className={styles.emptyHint}>当外部通过 API 调用工作流时，记录将显示在此处</p>
              </div>
            ) : (
              <ExecutionGrid
                records={records}
                onCancel={cancelExecution}
                onDownload={downloadLog}
              />
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
