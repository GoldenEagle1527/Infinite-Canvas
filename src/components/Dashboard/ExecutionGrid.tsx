import { AgGridReact } from 'ag-grid-react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community';
import type { ExecutionRecord } from './useDashboardData';
import styles from './ExecutionGrid.module.css';

// 注册 AG Grid 社区版模块（v32+ 方式）
ModuleRegistry.registerModules([AllCommunityModule]);

// 自定义主题：适配项目 CSS 变量
const gridTheme = themeQuartz.withParams({
  backgroundColor: 'var(--bg-secondary)',
  headerBackgroundColor: 'var(--bg-primary)',
  foregroundColor: 'var(--text-primary)',
  borderColor: 'var(--border-color)',
  rowHoverColor: 'rgba(99,102,241,0.05)',
  oddRowBackgroundColor: 'transparent',
  fontFamily: 'inherit',
  fontSize: 13,
  headerFontSize: 13,
  headerFontWeight: 600,
  cellHorizontalPaddingScale: 1,
});

// ======= 格式化工具函数 =======
function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

// ======= Cell Renderers =======

function StatusCellRenderer(params: ICellRendererParams<ExecutionRecord>) {
  const status = params.data?.status;
  const statusMap = {
    running: { icon: '🟢', label: '运行中', className: 'status_running' },
    completed: { icon: '✅', label: '完成', className: 'status_completed' },
    error: { icon: '❌', label: '错误', className: 'status_error' },
    cancelled: { icon: '⛔', label: '取消', className: 'status_cancelled' },
  };
  const info = statusMap[status as keyof typeof statusMap] ?? {
    icon: '❓',
    label: status ?? '未知',
    className: '',
  };
  return (
    <span className={`${styles.statusBadge} ${info.className ? styles[info.className as keyof typeof styles] : ''}`}>
      {info.icon} {info.label}
    </span>
  );
}

function LogTailCellRenderer(params: ICellRendererParams<ExecutionRecord>) {
  const logTail = params.data?.logTail ?? '';
  if (!logTail) {
    return <span className={styles.noLog}>—</span>;
  }
  const lines = logTail.split('\n').filter(Boolean);
  const lastLines = lines.slice(-3).join('\n');
  return (
    <pre className={styles.logPreview} title={logTail}>
      {lastLines || '—'}
    </pre>
  );
}

function DurationCellRenderer(params: ICellRendererParams<ExecutionRecord>) {
  const record = params.data;
  if (!record) return null;

  if (record.status === 'running') {
    const startMs = new Date(record.startedAt).getTime();
    const elapsed = Date.now() - startMs;
    return <span className={styles.durationRunning}>{formatDuration(elapsed)} ⏱</span>;
  }

  if (record.durationMs == null) return <span>—</span>;
  return <span>{formatDuration(record.durationMs)}</span>;
}

function ActionCellRenderer(params: ICellRendererParams<ExecutionRecord>) {
  const record = params.data;
  if (!record) return null;
  const { onCancel, onDownload } = params.context as {
    onCancel: (id: string) => void;
    onDownload: (id: string) => void;
  };

  if (record.status === 'running') {
    return (
      <button
        className={styles.cancelBtn}
        onClick={() => onCancel(record.id)}
        title="终止执行"
      >
        ⏹ 终止
      </button>
    );
  }

  return (
    <button
      className={styles.downloadBtn}
      onClick={() => onDownload(record.id)}
      title="下载日志"
    >
      📥 下载
    </button>
  );
}

// ======= 列定义 =======
const columnDefs: ColDef<ExecutionRecord>[] = [
  {
    headerName: '时间',
    field: 'startedAt',
    width: 180,
    sortable: true,
    sort: 'desc',
    valueFormatter: (params) => {
      if (!params.value) return '';
      return new Date(params.value).toLocaleString('zh-CN');
    },
  },
  {
    headerName: '运行状态',
    field: 'status',
    width: 120,
    sortable: true,
    cellRenderer: StatusCellRenderer,
  },
  {
    headerName: '实时输出',
    field: 'logTail',
    flex: 1,
    minWidth: 200,
    cellRenderer: LogTailCellRenderer,
  },
  {
    headerName: '执行总时长',
    field: 'durationMs',
    width: 130,
    sortable: true,
    cellRenderer: DurationCellRenderer,
  },
  {
    headerName: '操作',
    field: 'id',
    width: 100,
    pinned: 'right' as const,
    cellRenderer: ActionCellRenderer,
  },
];

const defaultColDef: ColDef<ExecutionRecord> = {
  resizable: true,
};

// ======= 组件接口 =======
interface ExecutionGridProps {
  records: ExecutionRecord[];
  onCancel: (id: string) => void;
  onDownload: (id: string) => void;
}

// ======= 主组件 =======
export default function ExecutionGrid({ records, onCancel, onDownload }: ExecutionGridProps) {
  return (
    <div className={styles.gridWrapper}>
      <AgGridReact<ExecutionRecord>
        theme={gridTheme}
        rowData={records}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        getRowId={(params) => params.data.id}
        context={{ onCancel, onDownload }}
        animateRows={true}
        rowHeight={48}
        headerHeight={40}
        domLayout="normal"
        suppressCellFocus={true}
        noRowsOverlayComponent={() => (
          <div className={styles.noRows}>暂无执行记录</div>
        )}
      />
    </div>
  );
}
