import { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { WorkflowVersion } from '@/types';
import { useProjectStore } from '@/store/useProjectStore';
import styles from './ApiInfoModal.module.css';

/**
 * 获取本机内网 IP 地址（通过 Electron IPC 从主进程获取 os.networkInterfaces）
 */
function useLocalIP(): string {
  const [ip, setIp] = useState<string>('localhost');

  useEffect(() => {
    (async () => {
      try {
        if (window.electronAPI?.getLocalIP) {
          const localIP = await window.electronAPI.getLocalIP();
          if (localIP) {
            setIp(localIP);
          }
        }
      } catch {
        // 回退到 localhost
      }
    })();
  }, []);

  return ip;
}

interface Props {
  /** 版本基本信息（可能不包含 snapshot） */
  version: WorkflowVersion & { snapshot?: any };
  apiPort: number;
  onClose: () => void;
}

interface VarInfo {
  name: string;
  type: string;
  defaultValue: string;
  description: string;
}

/**
 * 从版本快照中提取输入输出变量信息
 */
function extractVariableInfo(snapshot: WorkflowVersion['snapshot'] | null) {
  if (!snapshot) {
    return { threadVars: [], threadOutVars: [], envVars: [] };
  }

  const { nodes, environmentVariables } = snapshot;

  // 找到 event-start 节点
  const startNode = (nodes || []).find((n: any) => n.data?.nodeType === 'event-start');

  // 提取 threadVars
  const threadVars: VarInfo[] = (startNode?.data?.threadVariables || []).map((tv: any) => ({
    name: tv.name,
    type: tv.type || 'string',
    defaultValue: tv.defaultValue || '""',
    description: tv.description || '',
  }));

  // 提取 threadOutVars
  const threadOutVars: VarInfo[] = (startNode?.data?.threadOutVars || []).map((tv: any) => ({
    name: tv.name,
    type: tv.type || 'string',
    defaultValue: tv.defaultValue || '""',
    description: tv.description || '',
  }));

  // 提取环境变量
  const envVars: VarInfo[] = (environmentVariables || []).map((ev: any) => ({
    name: ev.name,
    type: ev.type || 'string',
    defaultValue: ev.defaultValue || '""',
    description: '',
  }));

  return { threadVars, threadOutVars, envVars };
}

/**
 * 安全解析 JSON 默认值用于展示
 */
function parseDefaultForDisplay(defaultValue: string): string {
  try {
    const parsed = JSON.parse(defaultValue);
    if (typeof parsed === 'string') return `"${parsed}"`;
    return JSON.stringify(parsed);
  } catch {
    return `"${defaultValue}"`;
  }
}

/**
 * 生成示例请求 body
 */
function generateExampleBody(threadVars: VarInfo[], envVars: VarInfo[]): string {
  const body: any = {};

  if (envVars.length > 0) {
    body.env = {};
    envVars.forEach((v) => {
      try {
        body.env[v.name] = JSON.parse(v.defaultValue);
      } catch {
        body.env[v.name] = v.defaultValue;
      }
    });
  }

  if (threadVars.length > 0) {
    body.threadVars = {};
    threadVars.forEach((v) => {
      try {
        body.threadVars[v.name] = JSON.parse(v.defaultValue);
      } catch {
        body.threadVars[v.name] = v.defaultValue;
      }
    });
  }

  return JSON.stringify(body, null, 2);
}

/**
 * 生成示例响应 body
 */
function generateExampleResponse(threadVars: VarInfo[], threadOutVars: VarInfo[]): string {
  const result: any = {
    success: true,
    result: {
      threadVars: {},
      outVars: {},
    },
    executionTime: 123,
  };

  threadVars.forEach((v) => {
    try {
      result.result.threadVars[v.name] = JSON.parse(v.defaultValue);
    } catch {
      result.result.threadVars[v.name] = v.defaultValue;
    }
  });

  threadOutVars.forEach((v) => {
    try {
      result.result.outVars[v.name] = JSON.parse(v.defaultValue);
    } catch {
      result.result.outVars[v.name] = v.defaultValue;
    }
  });

  return JSON.stringify(result, null, 2);
}

export default function ApiInfoModal({ version, apiPort, onClose }: Props) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [fullVersion, setFullVersion] = useState<WorkflowVersion | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const currentProject = useProjectStore((s) => s.currentProject);

  // 如果版本数据没有 snapshot，则异步加载完整版本
  useEffect(() => {
    if (version.snapshot) {
      setFullVersion(version as WorkflowVersion);
      return;
    }

    // 需要通过 API 加载完整版本数据
    const loadFullVersion = async () => {
      if (!currentProject || !window.electronAPI?.readVersion) {
        setLoadError('无法加载版本详情：API 不可用');
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        const full = await window.electronAPI.readVersion(currentProject.id, version.id);
        setFullVersion(full);
      } catch (err) {
        console.error('Failed to load full version:', err);
        setLoadError(err instanceof Error ? err.message : '加载版本详情失败');
      } finally {
        setIsLoading(false);
      }
    };

    void loadFullVersion();
  }, [version, currentProject]);

  const snapshot = fullVersion?.snapshot || null;

  const { threadVars, threadOutVars, envVars } = useMemo(
    () => extractVariableInfo(snapshot),
    [snapshot]
  );

  const localIP = useLocalIP();
  const apiUrl = `http://${localIP}:${apiPort}/api/workflows/${version.id}/run`;
  const exampleBody = useMemo(() => generateExampleBody(threadVars, envVars), [threadVars, envVars]);
  const exampleResponse = useMemo(
    () => generateExampleResponse(threadVars, threadOutVars),
    [threadVars, threadOutVars]
  );

  // curl 示例
  const curlExample = `curl -X POST "${apiUrl}" \\
  -H "Content-Type: application/json" \\
  -d '${exampleBody.replace(/'/g, "'\\''")}'`;

  // fetch 示例
  const fetchExample = `const response = await fetch("${apiUrl}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${exampleBody})
});
const data = await response.json();
console.log(data);`;

  // Python 示例
  const pythonExample = `import requests

response = requests.post(
    "${apiUrl}",
    json=${exampleBody.replace(/: true/g, ': True').replace(/: false/g, ': False').replace(/: null/g, ': None')}
)
print(response.json())`;

  const codeExamples = [
    { label: 'curl', code: curlExample },
    { label: 'JavaScript (fetch)', code: fetchExample },
    { label: 'Python (requests)', code: pythonExample },
  ];

  const handleCopy = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  /** 生成 Markdown 文档内容 */
  const generateMarkdown = (): string => {
    const projectName = currentProject?.name || '未命名项目';
    const lines: string[] = [];

    lines.push(`# ${projectName} API 调用文档`);
    lines.push('');
    lines.push(`> 版本: ${version.id} (v${version.versionNumber})`);
    lines.push(`> 生成时间: ${new Date().toLocaleString('zh-CN')}`);
    lines.push('');

    // 请求信息
    lines.push('## 请求信息');
    lines.push('');
    lines.push(`- **Method**: \`POST\``);
    lines.push(`- **URL**: \`${apiUrl}\``);
    lines.push(`- **Content-Type**: \`application/json\``);
    lines.push('');

    // 输入参数
    lines.push('## 输入参数');
    lines.push('');
    if (threadVars.length === 0 && envVars.length === 0) {
      lines.push('此工作流无输入参数，请求体可为空 `{}`。');
    } else {
      if (envVars.length > 0) {
        lines.push('### 环境变量 (env)');
        lines.push('');
        lines.push('| 名称 | 类型 | 默认值 |');
        lines.push('|------|------|--------|');
        envVars.forEach((v) => {
          lines.push(`| \`${v.name}\` | ${v.type} | \`${parseDefaultForDisplay(v.defaultValue)}\` |`);
        });
        lines.push('');
      }
      if (threadVars.length > 0) {
        lines.push('### 线程变量 (threadVars)');
        lines.push('');
        lines.push('| 名称 | 类型 | 默认值 | 说明 |');
        lines.push('|------|------|--------|------|');
        threadVars.forEach((v) => {
          lines.push(`| \`${v.name}\` | ${v.type} | \`${parseDefaultForDisplay(v.defaultValue)}\` | ${v.description || '-'} |`);
        });
        lines.push('');
      }
    }

    // 输出说明
    lines.push('## 输出说明');
    lines.push('');
    if (threadOutVars.length === 0) {
      lines.push('此工作流无输出变量定义。');
    } else {
      lines.push('### 输出变量 (outVars)');
      lines.push('');
      lines.push('| 名称 | 类型 | 默认值 | 说明 |');
      lines.push('|------|------|--------|------|');
      threadOutVars.forEach((v) => {
        lines.push(`| \`${v.name}\` | ${v.type} | \`${parseDefaultForDisplay(v.defaultValue)}\` | ${v.description || '-'} |`);
      });
      lines.push('');
    }

    // 响应格式
    lines.push('## 响应格式');
    lines.push('');
    lines.push('```json');
    lines.push(exampleResponse);
    lines.push('```');
    lines.push('');

    // 调用示例
    lines.push('## 调用示例');
    lines.push('');
    lines.push('### curl');
    lines.push('');
    lines.push('```bash');
    lines.push(curlExample);
    lines.push('```');
    lines.push('');
    lines.push('### JavaScript (fetch)');
    lines.push('');
    lines.push('```javascript');
    lines.push(fetchExample);
    lines.push('```');
    lines.push('');
    lines.push('### Python (requests)');
    lines.push('');
    lines.push('```python');
    lines.push(pythonExample);
    lines.push('```');
    lines.push('');

    return lines.join('\n');
  };

  /** 下载 Markdown 文档 */
  const handleDownload = () => {
    const projectName = currentProject?.name || '未命名项目';
    const markdown = generateMarkdown();
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName} API调用.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div className={styles.modal}>
        <div className={styles.header}>
          <span className={styles.title}>📡 API 调用说明</span>
          <div className={styles.headerActions}>
            <button
              className={styles.downloadBtn}
              onClick={handleDownload}
              title="下载为 Markdown 文档"
              disabled={isLoading}
            >
              ⬇ 下载
            </button>
            <button className={styles.closeBtn} onClick={onClose} title="关闭">
              ✕
            </button>
          </div>
        </div>

        <div className={styles.content}>
          {/* 加载状态 */}
          {isLoading && (
            <div className={styles.loadingHint}>正在加载版本详情...</div>
          )}

          {/* 加载错误 */}
          {loadError && (
            <div className={styles.errorHint}>{loadError}</div>
          )}

          {/* 基本信息（始终显示） */}
          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>请求信息</h3>
            <div className={styles.infoRow}>
              <span className={styles.infoLabel}>Method</span>
              <span className={styles.methodBadge}>POST</span>
            </div>
            <div className={styles.infoRow}>
              <span className={styles.infoLabel}>URL</span>
              <code
                className={styles.urlCode}
                onClick={() => handleCopy(apiUrl, -1)}
                title="点击复制"
              >
                {apiUrl}
              </code>
              {copiedIndex === -1 && <span className={styles.copiedHint}>已复制!</span>}
            </div>
            <div className={styles.infoRow}>
              <span className={styles.infoLabel}>Content-Type</span>
              <code className={styles.codeInline}>application/json</code>
            </div>
          </div>

          {/* 以下内容需要 snapshot 加载完成 */}
          {!isLoading && !loadError && (
            <>
              {/* 输入参数 */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>输入参数</h3>
                {threadVars.length === 0 && envVars.length === 0 ? (
                  <p className={styles.emptyHint}>此工作流无输入参数，请求体可为空 {'{}'}</p>
                ) : (
                  <>
                    {envVars.length > 0 && (
                      <>
                        <h4 className={styles.subTitle}>环境变量 (env)</h4>
                        <table className={styles.varTable}>
                          <thead>
                            <tr>
                              <th>名称</th>
                              <th>类型</th>
                              <th>默认值</th>
                            </tr>
                          </thead>
                          <tbody>
                            {envVars.map((v) => (
                              <tr key={v.name}>
                                <td><code>{v.name}</code></td>
                                <td>{v.type}</td>
                                <td><code>{parseDefaultForDisplay(v.defaultValue)}</code></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                    {threadVars.length > 0 && (
                      <>
                        <h4 className={styles.subTitle}>线程变量 (threadVars)</h4>
                        <table className={styles.varTable}>
                          <thead>
                            <tr>
                              <th>名称</th>
                              <th>类型</th>
                              <th>默认值</th>
                              <th>说明</th>
                            </tr>
                          </thead>
                          <tbody>
                            {threadVars.map((v) => (
                              <tr key={v.name}>
                                <td><code>{v.name}</code></td>
                                <td>{v.type}</td>
                                <td><code>{parseDefaultForDisplay(v.defaultValue)}</code></td>
                                <td>{v.description || '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                  </>
                )}
              </div>

              {/* 输出说明 */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>输出说明</h3>
                {threadOutVars.length === 0 ? (
                  <p className={styles.emptyHint}>此工作流无输出变量定义</p>
                ) : (
                  <>
                    <h4 className={styles.subTitle}>输出变量 (outVars)</h4>
                    <table className={styles.varTable}>
                      <thead>
                        <tr>
                          <th>名称</th>
                          <th>类型</th>
                          <th>默认值</th>
                          <th>说明</th>
                        </tr>
                      </thead>
                      <tbody>
                        {threadOutVars.map((v) => (
                          <tr key={v.name}>
                            <td><code>{v.name}</code></td>
                            <td>{v.type}</td>
                            <td><code>{parseDefaultForDisplay(v.defaultValue)}</code></td>
                            <td>{v.description || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </div>

              {/* 响应格式 */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>响应格式</h3>
                <div className={styles.codeBlockWrapper}>
                  <div className={styles.codeBlockHeader}>
                    <span>示例响应</span>
                    <button
                      className={styles.copyBtn}
                      onClick={() => handleCopy(exampleResponse, -2)}
                    >
                      {copiedIndex === -2 ? '已复制 ✓' : '复制'}
                    </button>
                  </div>
                  <pre className={styles.codeBlock}>{exampleResponse}</pre>
                </div>
              </div>

              {/* 示例代码 */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>调用示例</h3>
                {codeExamples.map((example, index) => (
                  <div key={example.label} className={styles.codeBlockWrapper}>
                    <div className={styles.codeBlockHeader}>
                      <span>{example.label}</span>
                      <button
                        className={styles.copyBtn}
                        onClick={() => handleCopy(example.code, index)}
                      >
                        {copiedIndex === index ? '已复制 ✓' : '复制'}
                      </button>
                    </div>
                    <pre className={styles.codeBlock}>{example.code}</pre>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  );
}
