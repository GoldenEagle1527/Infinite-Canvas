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

/** WebSocket 消息格式 */
interface WsMessage {
  type: string;
  data: any;
  requestId?: string;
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

  // WebSocket 引用
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const portRef = useRef<number>(3000);

  // 辅助函数：将后端历史记录格式转换为统一格式
  const normalizeHistoryRecord = useCallback((r: any): ExecutionRecord => ({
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
  }), []);

  // 辅助函数：将运行中记录格式转换为统一格式
  const normalizeRunningRecord = useCallback((r: any): ExecutionRecord => ({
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
  }), []);

  // 加载历史数据（通过 IPC 从数据库获取）
  const loadHistoryData = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;

    try {
      // 并行加载：历史记录 + 统计 + 模块列表 + 可用日期 + 运行中记录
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
    } catch (error) {
      console.error('[Dashboard] Failed to load history data:', error);
    } finally {
      setIsLoading(false);
    }
  }, [selectedModule, selectedStatus, selectedDate, page, pageSize, normalizeHistoryRecord, normalizeRunningRecord]);

  // 初始加载 + 筛选变化时重新加载历史数据
  useEffect(() => {
    setIsLoading(true);
    loadHistoryData();
  }, [loadHistoryData]);

  // WebSocket 消息处理
  const handleWsMessage = useCallback((event: MessageEvent) => {
    try {
      const msg: WsMessage = JSON.parse(event.data);

      switch (msg.type) {
        case 'execution:created': {
          // 新执行记录创建
          const newRecord = normalizeRunningRecord(msg.data);
          setRecords((prev) => {
            // 避免重复添加
            if (prev.some(r => r.id === newRecord.id)) return prev;
            return [newRecord, ...prev];
          });
          break;
        }

        case 'execution:log-updated': {
          // 日志更新：只更新 logTail
          const { id, logTail } = msg.data;
          setRecords((prev) => {
            const index = prev.findIndex(r => r.id === id);
            if (index === -1) return prev;
            const newRecords = [...prev];
            newRecords[index] = { ...newRecords[index], logTail };
            return newRecords;
          });
          break;
        }

        case 'execution:completed':
        case 'execution:failed':
        case 'execution:cancelled': {
          // 执行终态：更新记录状态
          const updatedRecord = normalizeRunningRecord(msg.data);
          setRecords((prev) => {
            const index = prev.findIndex(r => r.id === updatedRecord.id);
            if (index !== -1) {
              const newRecords = [...prev];
              newRecords[index] = updatedRecord;
              return newRecords;
            }
            // 如果不存在，添加到列表开头
            return [updatedRecord, ...prev];
          });
          break;
        }

        case 'stats:update': {
          // 统计数据更新：直接覆盖
          setStats(msg.data);
          break;
        }

        case 'response': {
          // WebSocket 请求的响应（get-initial-data 等）
          if (msg.data?.running) {
            const runningRecords = (msg.data.running as any[]).map(normalizeRunningRecord);
            if (runningRecords.length > 0) {
              setRecords((prev) => {
                // 合并运行中记录（避免重复）
                const existingIds = new Set(prev.map(r => r.id));
                const newRunning = runningRecords.filter(r => !existingIds.has(r.id));
                if (newRunning.length === 0) return prev;
                return [...newRunning, ...prev];
              });
            }
          }
          if (msg.data?.stats) {
            setStats(msg.data.stats);
          }
          break;
        }
      }
    } catch (error) {
      console.error('[Dashboard WS] Failed to parse message:', error);
    }
  }, [normalizeRunningRecord]);

  // WebSocket 连接管理
  useEffect(() => {
    let unmounted = false;

    const connect = async () => {
      // 获取 API 端口
      const api = window.electronAPI;
      if (api?.getApiPort) {
        try {
          const port = await api.getApiPort();
          if (port) portRef.current = port;
        } catch {
          // 使用默认端口
        }
      }

      if (unmounted) return;

      // 关闭旧连接
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      try {
        const ws = new WebSocket(`ws://localhost:${portRef.current}/ws`);

        ws.onopen = () => {
          console.log('[Dashboard WS] Connected');
          // 连接成功后，请求初始运行中数据
          ws.send(JSON.stringify({
            action: 'get-initial-data',
            requestId: 'init-' + Date.now(),
          }));
        };

        ws.onmessage = handleWsMessage;

        ws.onclose = () => {
          if (!unmounted) {
            console.log('[Dashboard WS] Disconnected, reconnecting in 3s...');
            // 自动重连
            reconnectTimerRef.current = setTimeout(() => {
              if (!unmounted) connect();
            }, 3000);
          }
        };

        ws.onerror = (err) => {
          console.error('[Dashboard WS] Error:', err);
          // onclose 会自动触发重连
        };

        wsRef.current = ws;
      } catch (error) {
        console.error('[Dashboard WS] Failed to connect:', error);
        // 重试
        if (!unmounted) {
          reconnectTimerRef.current = setTimeout(() => {
            if (!unmounted) connect();
          }, 3000);
        }
      }
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [handleWsMessage]);

  // 终止执行
  const cancelExecution = useCallback(async (id: string): Promise<boolean> => {
    const api = window.electronAPI;
    if (!api?.dashboardCancelExecution) return false;
    
    try {
      const result = await api.dashboardCancelExecution(id);
      return result.success;
    } catch (error) {
      console.error('[Dashboard] Failed to cancel execution:', error);
      return false;
    }
  }, []);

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
    loadHistoryData();
    
    // 同时通过 WebSocket 请求最新运行中数据
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        action: 'get-initial-data',
        requestId: 'refresh-' + Date.now(),
      }));
    }
  }, [loadHistoryData]);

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
