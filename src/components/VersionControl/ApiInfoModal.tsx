import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import type { WorkflowVersion } from "@/types";
import styles from "./ApiInfoModal.module.css";

/**
 * 获取本机内网 IP 地址（通过 Electron IPC 从主进程获取 os.networkInterfaces）
 */
function useLocalIP(): string {
  const [ip, setIp] = useState<string>("localhost");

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

interface IOSchema {
  name: string;
  type: string;
  description?: string;
  defaultValue?: string;
  required?: boolean;
}

interface Props {
  /** 版本基本信息 */
  version: WorkflowVersion & {
    inputSchema?: IOSchema[];
    outputSchema?: IOSchema[];
  };
  apiPort: number;
  projectName: string;
  onClose: () => void;
}

type ProtocolTab = "http" | "websocket";

export default function ApiInfoModal({
  version,
  apiPort,
  projectName,
  onClose,
}: Props) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [protocol, setProtocol] = useState<ProtocolTab>("http");

  const localIP = useLocalIP();
  const apiUrl = `http://${localIP}:${apiPort}/api/workflows/${version.id}/run`;
  const wsUrl = `ws://${localIP}:${apiPort}/ws`;

  // 从版本的 schema 生成示例请求体
  const inputSchema = version.inputSchema || [];
  const exampleInput: Record<string, any> = {};

  inputSchema.forEach((field) => {
    if (field.defaultValue) {
      try {
        exampleInput[field.name] = JSON.parse(field.defaultValue);
      } catch {
        exampleInput[field.name] = field.defaultValue;
      }
    } else {
      // 根据类型生成示例值
      switch (field.type) {
        case "string":
          exampleInput[field.name] = "示例文本";
          break;
        case "number":
          exampleInput[field.name] = 123;
          break;
        case "boolean":
          exampleInput[field.name] = true;
          break;
        case "array":
          exampleInput[field.name] = [];
          break;
        case "object":
          exampleInput[field.name] = {};
          break;
      }
    }
  });

  const exampleBody = JSON.stringify(exampleInput, null, 2);

  // 从版本的 outputSchema 生成示例响应
  const outputSchema = version.outputSchema || [];
  const exampleOutput: Record<string, any> = {};

  outputSchema.forEach((field) => {
    if (field.defaultValue) {
      try {
        exampleOutput[field.name] = JSON.parse(field.defaultValue);
      } catch {
        exampleOutput[field.name] = field.defaultValue;
      }
    } else {
      switch (field.type) {
        case "string":
          exampleOutput[field.name] = "示例结果";
          break;
        case "number":
          exampleOutput[field.name] = 456;
          break;
        case "boolean":
          exampleOutput[field.name] = true;
          break;
        case "array":
          exampleOutput[field.name] = [];
          break;
        case "object":
          exampleOutput[field.name] = {};
          break;
      }
    }
  });

  // ========== HTTP 示例 ==========

  const httpExampleResponse = JSON.stringify(
    {
      success: true,
      executionId: "exec-xxx-xxx",
      result: {
        output: exampleOutput,
      },
      executionTime: 123,
    },
    null,
    2,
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
    json=${exampleBody
      .replace(/: true/g, ": True")
      .replace(/: false/g, ": False")
      .replace(/: null/g, ": None")}
)
print(response.json())`;

  const httpCodeExamples = [
    { label: "curl", code: curlExample, language: "bash" },
    { label: "JavaScript (fetch)", code: fetchExample, language: "javascript" },
    { label: "Python (requests)", code: pythonExample, language: "python" },
  ];

  // ========== WebSocket 示例 ==========

  const wsMessagePayload = JSON.stringify(
    {
      action: "run-workflow",
      versionId: version.id,
      input: exampleInput,
      requestId: "my-request-1",
    },
    null,
    2,
  );

  const wsExampleResponse = JSON.stringify(
    {
      type: "response",
      requestId: "my-request-1",
      data: {
        success: true,
        executionId: "exec-xxx-xxx",
        result: {
          output: exampleOutput,
        },
        executionTime: 123,
      },
    },
    null,
    2,
  );

  const wsEventExample = JSON.stringify(
    {
      type: "execution:completed",
      data: {
        executionId: "exec-xxx-xxx",
        status: "completed",
        result: { output: exampleOutput },
      },
    },
    null,
    2,
  );

  // JavaScript WebSocket 示例
  const jsFetchWsExample = `const ws = new WebSocket("${wsUrl}");

ws.onopen = () => {
  ws.send(JSON.stringify(${wsMessagePayload}));
};

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.type === "response" && msg.requestId === "my-request-1") {
    console.log("执行结果:", msg.data);
    ws.close(); // 单次调用可关闭；高并发场景保持连接复用
  }
  // 也可监听实时事件推送
  if (msg.type === "execution:completed") {
    console.log("执行完成事件:", msg.data);
  }
};`;

  // Python WebSocket 示例
  const pythonWsExample = `import asyncio
import json
import websockets

async def run_workflow():
    async with websockets.connect("${wsUrl}") as ws:
        await ws.send(json.dumps(${wsMessagePayload
          .replace(/: true/g, ": True")
          .replace(/: false/g, ": False")
          .replace(/: null/g, ": None")}))

        async for message in ws:
            msg = json.loads(message)
            if msg["type"] == "response":
                print("执行结果:", msg["data"])
                break  # 单次调用可退出；高并发场景保持循环

asyncio.run(run_workflow())`;

  // Node.js WebSocket 示例（使用 ws 库，适合服务端高并发）
  const nodeWsExample = `import WebSocket from "ws";

const ws = new WebSocket("${wsUrl}");

ws.on("open", () => {
  // 高并发场景：复用同一连接发送多个请求
  ws.send(JSON.stringify(${wsMessagePayload}));
});

ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === "response") {
    console.log("执行结果:", msg.data);
    // 高并发场景：不关闭连接，继续发送下一个请求
  }
  if (msg.type === "execution:completed") {
    console.log("执行完成事件:", msg.data);
  }
});`;

  const wsCodeExamples = [
    {
      label: "JavaScript (WebSocket)",
      code: jsFetchWsExample,
      language: "javascript",
    },
    {
      label: "Node.js (ws 库)",
      code: nodeWsExample,
      language: "javascript",
    },
    {
      label: "Python (websockets)",
      code: pythonWsExample,
      language: "python",
    },
  ];

  // 根据当前协议选择示例
  const codeExamples =
    protocol === "http" ? httpCodeExamples : wsCodeExamples;
  const exampleResponse =
    protocol === "http" ? httpExampleResponse : wsExampleResponse;

  const handleCopy = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  // 生成 Markdown 内容
  const generateMarkdown = () => {
    let md = `# ${projectName} API V${version.versionNumber} 调用说明\n\n`;

    // ===== HTTP 部分 =====
    md += `## HTTP 调用方式（简单调用）\n\n`;
    md += `### 请求信息\n\n`;
    md += `- **Method**: POST\n`;
    md += `- **URL**: ${apiUrl}\n`;
    md += `- **Content-Type**: application/json\n\n`;

    if (inputSchema.length > 0) {
      md += `### 输入参数\n\n`;
      md += `| 名称 | 类型 | 必填 | 默认值 | 说明 |\n`;
      md += `|------|------|------|--------|------|\n`;
      inputSchema.forEach((field) => {
        md += `| ${field.name} | ${field.type} | ${field.required ? "✓" : "-"} | ${field.defaultValue || "-"} | ${field.description || "-"} |\n`;
      });
      md += `\n`;
    }

    if (outputSchema.length > 0) {
      md += `### 输出说明\n\n`;
      md += `| 名称 | 类型 | 默认值 | 说明 |\n`;
      md += `|------|------|--------|------|\n`;
      outputSchema.forEach((field) => {
        md += `| ${field.name} | ${field.type} | ${field.defaultValue || '""'} | ${field.description || "-"} |\n`;
      });
      md += `\n`;
    }

    md += `### 调用示例\n\n`;
    httpCodeExamples.forEach((example) => {
      md += `#### ${example.label}\n\n`;
      md += "```" + example.language + "\n" + example.code + "\n```\n\n";
    });

    md += `### 响应示例\n\n`;
    md += "```json\n" + httpExampleResponse + "\n```\n\n";

    // ===== WebSocket 部分 =====
    md += `---\n\n`;
    md += `## WebSocket 调用方式（⚡ 高并发推荐）\n\n`;
    md += `> **推荐场景**：高频调用、批量执行、需要实时状态推送的场景。\n`;
    md += `> WebSocket 长连接复用，避免每次请求都建立/关闭连接的开销，高并发场景下显著降低服务器压力。\n\n`;

    md += `### 连接信息\n\n`;
    md += `- **协议**: WebSocket\n`;
    md += `- **URL**: ${wsUrl}\n`;
    md += `- **消息格式**: JSON\n\n`;

    md += `### 请求消息格式\n\n`;
    md += "```json\n" + wsMessagePayload + "\n```\n\n";

    md += `### 响应消息格式\n\n`;
    md += `**执行结果响应：**\n\n`;
    md += "```json\n" + wsExampleResponse + "\n```\n\n";
    md += `**实时事件推送：**\n\n`;
    md += "```json\n" + wsEventExample + "\n```\n\n";

    md += `### 调用示例\n\n`;
    wsCodeExamples.forEach((example) => {
      md += `#### ${example.label}\n\n`;
      md += "```" + example.language + "\n" + example.code + "\n```\n\n";
    });

    return md;
  };

  // 下载 Markdown 文件
  const handleDownload = () => {
    const mdContent = generateMarkdown();
    const fileName = `${projectName}APIV${version.versionNumber}调用说明.md`;

    try {
      const blob = new Blob([mdContent], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("下载失败:", err);
      alert("下载失败，请重试");
    }
  };

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.icon}>🚀</span>
            <h2 className={styles.title}>API 调用说明</h2>
          </div>
          <div className={styles.headerActions}>
            <button
              className={styles.downloadButton}
              onClick={handleDownload}
              title="下载为 Markdown 文件"
            >
              📥
            </button>
            <button className={styles.closeButton} onClick={onClose}>
              ×
            </button>
          </div>
        </div>

        {/* 协议切换标签 - 固定在 header 下方，不随内容滚动 */}
        <div className={styles.protocolTabs}>
          <button
            className={`${styles.protocolTab} ${protocol === "http" ? styles.protocolTabActive : ""}`}
            onClick={() => setProtocol("http")}
          >
            HTTP
            <span
              className={`${styles.protocolBadge} ${styles.protocolBadgeSimple}`}
            >
              简单调用
            </span>
          </button>
          <button
            className={`${styles.protocolTab} ${protocol === "websocket" ? styles.protocolTabActiveWs : ""}`}
            onClick={() => setProtocol("websocket")}
          >
            WebSocket
            <span
              className={`${styles.protocolBadge} ${styles.protocolBadgeRecommend}`}
            >
              ⚡ 高并发推荐
            </span>
          </button>
        </div>

        <div className={styles.content}>
          {/* 请求信息 */}
          <section className={styles.requestInfo}>
            <h3 className={styles.sectionTitle}>
              {protocol === "http" ? "请求信息" : "连接信息"}
            </h3>

            <div className={styles.requestRow}>
              <span className={styles.requestLabel}>
                {protocol === "http" ? "Method" : "协议"}
              </span>
              {protocol === "http" ? (
                <span className={styles.methodBadge}>POST</span>
              ) : (
                <span className={styles.methodBadgeWs}>WebSocket</span>
              )}
            </div>

            <div className={styles.requestRow}>
              <span className={styles.requestLabel}>URL</span>
              <div className={styles.urlBox}>
                <code className={styles.urlText}>
                  {protocol === "http" ? apiUrl : wsUrl}
                </code>
                <button
                  className={styles.copyIconButton}
                  onClick={() =>
                    handleCopy(protocol === "http" ? apiUrl : wsUrl, -1)
                  }
                  title={copiedIndex === -1 ? "已复制" : "复制"}
                >
                  {copiedIndex === -1 ? "✓" : "📋"}
                </button>
              </div>
            </div>

            <div className={styles.requestRow}>
              <span className={styles.requestLabel}>
                {protocol === "http" ? "Content-Type" : "消息格式"}
              </span>
              <code className={styles.contentType}>application/json</code>
            </div>
          </section>

          {/* 输入参数 */}
          {inputSchema.length > 0 && (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>输入参数</h3>
              <p className={styles.schemaSubtitle}>
                线程全局变量 (threadVars)
              </p>
              <div className={styles.schemaTable}>
                <table>
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>类型</th>
                      <th>必填</th>
                      <th>默认值</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inputSchema.map((field, idx) => (
                      <tr key={idx}>
                        <td>
                          <code>{field.name}</code>
                        </td>
                        <td>
                          <code>{field.type}</code>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {field.required ? "✓" : "-"}
                        </td>
                        <td>
                          <code>{field.defaultValue || "-"}</code>
                        </td>
                        <td>{field.description || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 输出说明 */}
          {outputSchema.length > 0 && (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>输出说明</h3>
              <p className={styles.schemaSubtitle}>输出全局变量 (outVars)</p>
              <div className={styles.schemaTable}>
                <table>
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>类型</th>
                      <th>默认值</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outputSchema.map((field, idx) => (
                      <tr key={idx}>
                        <td>
                          <code>{field.name}</code>
                        </td>
                        <td>
                          <code>{field.type}</code>
                        </td>
                        <td>
                          <code>{field.defaultValue || '""'}</code>
                        </td>
                        <td>{field.description || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* WebSocket 消息格式说明（仅 WebSocket 标签下显示） */}
          {protocol === "websocket" && (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>请求消息格式</h3>
              <pre className={styles.codeBlock}>
                <code>{wsMessagePayload}</code>
              </pre>
            </section>
          )}

          {/* 调用格式 */}
          <section className={styles.section}>
            <h3 className={styles.sectionTitle}>调用示例</h3>

            {/* 示例调用标签页 */}
            <div className={styles.examplesContainer}>
              {codeExamples.map((example, index) => (
                <div key={index} className={styles.exampleBlock}>
                  <div className={styles.exampleHeader}>
                    <span className={styles.exampleLabel}>{example.label}</span>
                    <button
                      className={styles.copyButton}
                      onClick={() => handleCopy(example.code, index)}
                      title={copiedIndex === index ? "已复制" : "复制"}
                    >
                      {copiedIndex === index ? "已复制" : "复制"}
                    </button>
                  </div>
                  <pre className={styles.codeBlock}>
                    <code>{example.code}</code>
                  </pre>
                </div>
              ))}
            </div>

            {/* 响应示例 */}
            <div className={styles.responseSection}>
              <div className={styles.responseTabs}>
                <div className={styles.responseTab}>
                  {protocol === "http" ? "响应示例" : "响应消息示例"}
                </div>
              </div>
              <pre className={styles.responseCode}>
                <code>{exampleResponse}</code>
              </pre>
            </div>

            {/* WebSocket 事件推送示例（仅 WebSocket 标签下显示） */}
            {protocol === "websocket" && (
              <div className={styles.responseSection}>
                <div className={styles.responseTabs}>
                  <div className={styles.responseTab}>实时事件推送示例</div>
                </div>
                <pre className={styles.responseCode}>
                  <code>{wsEventExample}</code>
                </pre>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
