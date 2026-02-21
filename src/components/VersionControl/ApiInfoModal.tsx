import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { WorkflowVersion } from '@/types';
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
  /** 版本基本信息 */
  version: WorkflowVersion;
  apiPort: number;
  onClose: () => void;
}

export default function ApiInfoModal({ version, apiPort, onClose }: Props) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const localIP = useLocalIP();
  const apiUrl = `http://${localIP}:${apiPort}/api/workflows/${version.id}/run`;
  
  // 简化的示例请求体（新架构中使用 vars Map）
  const exampleBody = JSON.stringify({
    vars: {
      key1: "value1",
      key2: 123
    }
  }, null, 2);

  // 简化的示例响应
  const exampleResponse = JSON.stringify({
    success: true,
    result: {
      output1: "result",
      output2: 456
    },
    executionTime: 123
  }, null, 2);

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
  function generateMarkdownDoc(): string {
    const lines: string[] = [];
    
    lines.push(`# ${version.id} API 文档`);
    lines.push('');
    lines.push(`**版本号**: v${version.versionNumber}`);
    lines.push(`**发布时间**: ${new Date(version.publishedAt).toLocaleString()}`);
    lines.push(`**版本说明**: ${version.description}`);
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('## API 端点');
    lines.push('');
    lines.push('```');
    lines.push(`POST ${apiUrl}`);
    lines.push('```');
    lines.push('');
    lines.push('## 请求示例');
    lines.push('');
    lines.push('### curl');
    lines.push('```bash');
    lines.push(curlExample);
    lines.push('```');
    lines.push('');
    lines.push('### JavaScript (fetch)');
    lines.push('```javascript');
    lines.push(fetchExample);
    lines.push('```');
    lines.push('');
    lines.push('### Python (requests)');
    lines.push('```python');
    lines.push(pythonExample);
    lines.push('```');
    lines.push('');
    lines.push('## 请求参数');
    lines.push('');
    lines.push('使用 `vars` 对象传递变量：');
    lines.push('');
    lines.push('```json');
    lines.push(exampleBody);
    lines.push('```');
    lines.push('');
    lines.push('## 响应示例');
    lines.push('');
    lines.push('```json');
    lines.push(exampleResponse);
    lines.push('```');
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('> 由 Infinite Canvas 自动生成');
    
    return lines.join('\n');
  }

  const handleExportMarkdown = () => {
    const content = generateMarkdownDoc();
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${version.id}-api-doc.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>API 调用信息</h2>
          <button className={styles.closeButton} onClick={onClose}>×</button>
        </div>

        <div className={styles.content}>
          {/* 版本信息 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>版本信息</h3>
            <div className={styles.infoGrid}>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>版本 ID:</span>
                <span className={styles.infoValue}>{version.id}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>版本号:</span>
                <span className={styles.infoValue}>v{version.versionNumber}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>发布时间:</span>
                <span className={styles.infoValue}>{new Date(version.publishedAt).toLocaleString()}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>版本说明:</span>
                <span className={styles.infoValue}>{version.description}</span>
              </div>
            </div>
          </section>

          {/* API 端点 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>API 端点</h3>
            <div className={styles.codeBlock}>
              <code>POST {apiUrl}</code>
              <button
                className={styles.copyButton}
                onClick={() => handleCopy(apiUrl, -1)}
              >
                {copiedIndex === -1 ? '✓ 已复制' : '复制'}
              </button>
            </div>
          </section>

          {/* 代码示例 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>调用示例</h3>
            {codeExamples.map((example, index) => (
              <div key={index} className={styles.exampleBlock}>
                <div className={styles.exampleHeader}>
                  <span className={styles.exampleLabel}>{example.label}</span>
                  <button
                    className={styles.copyButton}
                    onClick={() => handleCopy(example.code, index)}
                  >
                    {copiedIndex === index ? '✓ 已复制' : '复制'}
                  </button>
                </div>
                <pre className={styles.codeBlock}>
                  <code>{example.code}</code>
                </pre>
              </div>
            ))}
          </section>

          {/* 请求参数 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>请求参数</h3>
            <p className={styles.hint}>
              使用 <code>vars</code> 对象传递变量
            </p>
            <pre className={styles.codeBlock}>
              <code>{exampleBody}</code>
            </pre>
          </section>

          {/* 响应示例 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>响应示例</h3>
            <pre className={styles.codeBlock}>
              <code>{exampleResponse}</code>
            </pre>
          </section>

          {/* 导出按钮 */}
          <div className={styles.actions}>
            <button className={styles.exportButton} onClick={handleExportMarkdown}>
              导出 Markdown 文档
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
