import { useState, useEffect, useCallback, useRef } from 'react';

/** 统一的执行记录格式（合并运行中记录和历史记录） */
export interface ExecutionRecord {
  id: string;
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  inputParams: any;
  outputResult: any;
  errorMessage: string | null;
  logTail: string;          // 运行中的来自内存，历史记录来自文件尾部
  callerIp: string;
}

/** 统计数据 */
export interface DashboardStats {
  total: number;
  running: number;
  completed: number;
  error: number;
  cancelled: number;
  byVersion: Array<{
    versionId: string;
    projectName: string;
    versionNumber: number;
    count: number;
    running: number;
  }>;
}

/** 模块（工作流版本）信息 */
export interface ModuleInfo {
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
}

/** Hook 返回值 */
export interface DashboardData {
  records: ExecutionRecord[];
  stats: DashboardStats;
  modules: ModuleInfo[];
  availableDates: string[];  // 可用的日期列表
  isLoading: boolean;
  
  // 筛选状态
  selectedModule: string | null;    // 选中的 versionId
  setSelectedModule: (versionId: string | null) => void;
  selectedStatus: string | null;    // 选中的状态
  setSelectedStatus: (status: string | null) => void;
  selectedDate: string | null;     // 选中的日期，格式 YYYY-MM-DD
  setSelectedDate: (date: string | null) => void;
  
  // 分页
  total: number;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  
  // 操作
  cancelExecution: (id: string) => Promise<boolean>;
  downloadLog: (id: string) => Promise<void>;
  refresh: () => void;
}

export function useDashboardData(): DashboardData {
  // 状态
  const [records, setRecords] = useState<ExecutionRecord[]>([]);
  const [stats, setStats] = useState<DashboardStats>({ total: 0, running: 0, completed: 0, error: 0, cancelled: 0, byVersion: [] });
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  // 默认选中今天
  const getTodayString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  const [selectedDate, setSelectedDate] = useState<string | null>(getTodayString());
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const pageSize = 50;

  // 用于轮询间隔控制的 ref
  const hasRunningRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 辅助函数：将后端历史记录格式转换为统一格式
  const normalizeHistoryRecord = (r: any): ExecutionRecord => ({
    id: r.id,
    versionId: r.version_id,
    projectId: r.project_id,
    projectName: r.project_name,
    versionNumber: r.version_number,
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    durationMs: r.duration_ms,
    inputParams: r.input_params ? (typeof r.input_params === 'string' ? JSON.parse(r.input_params) : r.input_params) : null,
    outputResult: r.output_result ? (typeof r.output_result === 'string' ? JSON.parse(r.output_result) : r.output_result) : null,
    errorMessage: r.error_message,
    logTail: r.log_tail || '',  // 从数据库中读取保存的日志预览
    callerIp: r.caller_ip || '',
  });

  // 辅助函数：将运行中记录格式转换为统一格式
  const normalizeRunningRecord = (r: any): ExecutionRecord => ({
    id: r.id,
    versionId: r.versionId,
    projectId: r.projectId,
    projectName: r.projectName,
    versionNumber: r.versionNumber,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    durationMs: r.durationMs,
    inputParams: r.inputParams,
    outputResult: r.outputResult,
    errorMessage: r.errorMessage,
    logTail: r.logTail || '',
    callerIp: r.callerIp || '',
  });

  // 加载数据的核心函数
  const loadData = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;

    try {
      // 并行加载：运行中记录 + 历史记录 + 统计 + 模块列表 + 可用日期
      const [runningResult, historyResult, statsResult, modulesResult, datesResult] = await Promise.all([
        api.dashboardGetRunning?.() || [],
        api.dashboardGetHistory?.({
          versionId: selectedModule || undefined,
          status: selectedStatus || undefined,
          dateStr: selectedDate || undefined,
          limit: pageSize,
          offset: page * pageSize,
        }) || { records: [], total: 0 },
        api.dashboardGetStats?.() || { total: 0, running: 0, completed: 0, error: 0, cancelled: 0, byVersion: [] },
        api.dashboardGetModules?.() || [],
        api.dashboardGetDates?.() || [],
      ]);

      // 转换运行中记录
      const runningRecords = (runningResult || []).map(normalizeRunningRecord);
      
      // 筛选运行中记录
      let filteredRunning = runningRecords;
      if (selectedModule) {
        filteredRunning = filteredRunning.filter(r => r.versionId === selectedModule);
      }
      if (selectedStatus && selectedStatus !== 'running') {
        filteredRunning = [];
      }

      // 转换历史记录
      const historyRecords = (historyResult.records || []).map(normalizeHistoryRecord);

      // 合并：运行中的在前
      const mergedRecords = [...filteredRunning, ...historyRecords];

      setRecords(mergedRecords);
      setTotal(historyResult.total + filteredRunning.length);
      setStats(statsResult);
      setModules(modulesResult);
      setAvailableDates(datesResult || []);
      hasRunningRef.current = runningRecords.length > 0;
    } catch (error) {
      console.error('[Dashboard] Failed to load data:', error);
    } finally {
      setIsLoading(false);
    }
  }, [selectedModule, selectedStatus, selectedDate, page, pageSize]);

  // 初始加载 + 筛选变化时重新加载
  useEffect(() => {
    setIsLoading(true);
    loadData();
  }, [loadData]);

  // 轮询逻辑：有运行中任务时 2s，否则 10s
  useEffect(() => {
    const poll = () => {
      const interval = hasRunningRef.current ? 2000 : 10000;
      pollTimerRef.current = setTimeout(async () => {
        await loadData();
        poll();
      }, interval);
    };

    poll();

    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, [loadData]);

  // 监听后端推送的执行状态更新
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onDashboardUpdate) return;

    const unsubscribe = api.onDashboardUpdate((event) => {
      // 根据事件类型处理
      if (event.type === 'log-updated' && event.data) {
        // 日志更新：直接更新本地状态（实时）
        setRecords((prevRecords) => {
          const updatedRecord = normalizeRunningRecord(event.data);
          const index = prevRecords.findIndex(r => r.id === updatedRecord.id);
          if (index !== -1) {
            // 更新现有记录
            const newRecords = [...prevRecords];
            newRecords[index] = updatedRecord;
            return newRecords;
          }
          // 如果记录不存在，添加到列表开头（新创建的记录）
          return [updatedRecord, ...prevRecords];
        });
      } else if (event.type === 'created' && event.data) {
        // 创建记录：直接添加到状态开头
        const newRecord = normalizeRunningRecord(event.data);
        setRecords((prevRecords) => [newRecord, ...prevRecords]);
      } else {
        // 其他事件（completed、failed、cancelled）重新加载数据
        loadData();
      }
    });

    return unsubscribe;
  }, [loadData]);

  // 终止执行
  const cancelExecution = useCallback(async (id: string): Promise<boolean> => {
    const api = window.electronAPI;
    if (!api?.dashboardCancelExecution) return false;
    
    try {
      const result = await api.dashboardCancelExecution(id);
      if (result.success) {
        await loadData(); // 刷新数据
      }
      return result.success;
    } catch (error) {
      console.error('[Dashboard] Failed to cancel execution:', error);
      return false;
    }
  }, [loadData]);

  // 下载日志
  const downloadLog = useCallback(async (id: string): Promise<void> => {
    const api = window.electronAPI;
    if (!api?.dashboardGetFullLog) return;
    
    try {
      const logContent = await api.dashboardGetFullLog(id);
      
      // 创建 Blob 并触发下载
      const blob = new Blob([logContent], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `execution-${id}.log`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('[Dashboard] Failed to download log:', error);
    }
  }, []);

  // 手动刷新
  const refresh = useCallback(() => {
    setIsLoading(true);
    loadData();
  }, [loadData]);

  return {
    records,
    stats,
    modules,
    availableDates,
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
  };
}
