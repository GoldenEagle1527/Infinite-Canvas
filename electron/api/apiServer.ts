/**
 * HTTP + WebSocket API 服务器
 * 
 * 使用 Node.js 原生 http 模块创建服务器，监听 0.0.0.0，
 * 为外部程序提供 HTTP API 接口来调用已发布的工作流版本。
 * 
 * WebSocket 端点 /ws 用于向 Dashboard 推送执行状态实时更新。
 */

import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { routeRequest } from './workflowRouter';
import {
  getRunningRecords,
} from './executionRecordStore';
import {
  getStats,
} from '../db/executionRepository';

let server: http.Server | null = null;
let wss: WebSocketServer | null = null;
let currentPort: number = 3000;

/**
 * 解析请求体 JSON
 */
function parseBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      // 限制请求体大小为 10MB
      const totalSize = chunks.reduce((acc, c) => acc + c.length, 0);
      if (totalSize > 10 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw || raw.trim() === '') {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON in request body'));
      }
    });
    
    req.on('error', reject);
  });
}

/**
 * 设置 CORS 响应头
 */
function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/**
 * 获取当前统计数据快照（合并内存运行中记录和数据库历史统计）
 */
export function getCurrentStats(): {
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
} {
  const dbStats = getStats();
  const runningRecords = getRunningRecords();
  const runningCount = runningRecords.length;

  // 按版本统计运行中数量
  const runningByVersion = new Map<string, { count: number; projectName: string; versionNumber: number }>();
  for (const record of runningRecords) {
    const existing = runningByVersion.get(record.versionId);
    if (existing) {
      existing.count += 1;
    } else {
      runningByVersion.set(record.versionId, {
        count: 1,
        projectName: record.projectName,
        versionNumber: record.versionNumber,
      });
    }
  }

  // 合并统计数据
  const byVersion = dbStats.byVersion.map(v => ({
    ...v,
    running: runningByVersion.get(v.versionId)?.count || 0,
  }));

  // 添加仅在运行中但不在数据库统计中的版本
  for (const [versionId, info] of runningByVersion) {
    if (!byVersion.find(v => v.versionId === versionId)) {
      byVersion.push({
        versionId,
        projectName: info.projectName,
        versionNumber: info.versionNumber,
        count: info.count,
        running: info.count,
      });
    }
  }

  return {
    total: dbStats.total + runningCount,
    running: runningCount,
    completed: dbStats.completed,
    error: dbStats.error,
    cancelled: dbStats.cancelled,
    byVersion,
  };
}

/**
 * 向所有已连接的 WebSocket 客户端广播消息
 * 
 * @param type - 消息类型
 * @param data - 消息数据
 */
export function broadcast(type: string, data: any): void {
  if (!wss) return;

  const message = JSON.stringify({ type, data });

  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

/**
 * 广播执行状态变更，同时附带最新的 stats 快照
 * 
 * @param type - 事件类型 (execution:created, execution:completed 等)
 * @param recordData - 执行记录数据
 */
export function broadcastExecutionEvent(type: string, recordData: any): void {
  // 广播执行事件
  broadcast(type, recordData);

  // 同时广播最新的 stats 快照
  const stats = getCurrentStats();
  broadcast('stats:update', stats);
}

/**
 * 处理 WebSocket 客户端发送的请求消息
 *
 * 支持的 action：
 * - get-initial-data: 获取当前运行中的记录和统计信息
 * - run-workflow: 通过 WebSocket 执行工作流（高并发推荐）
 */
async function handleWsMessage(ws: WebSocket, raw: string): Promise<void> {
  try {
    const msg = JSON.parse(raw);

    if (msg.action === 'get-initial-data') {
      // 返回当前运行中的记录和统计信息
      const running = getRunningRecords();
      const stats = getCurrentStats();

      ws.send(JSON.stringify({
        type: 'response',
        requestId: msg.requestId || null,
        data: {
          running,
          stats,
        },
      }));
    } else if (msg.action === 'run-workflow') {
      // 通过 WebSocket 执行工作流（高并发推荐）
      // 复用 HTTP 路由的执行逻辑，长连接避免重复建立/关闭连接
      const { versionId, input, requestId } = msg;

      if (!versionId) {
        ws.send(JSON.stringify({
          type: 'response',
          requestId: requestId || null,
          data: {
            success: false,
            error: 'Missing required field: versionId',
          },
        }));
        return;
      }

      // 提取客户端 IP（WebSocket 升级时保留的远端地址）
      const callerIp = (ws as any)._socket?.remoteAddress || 'ws-client';

      // 复用 HTTP 路由的执行逻辑
      const result = await routeRequest(
        'POST',
        `/api/workflows/${encodeURIComponent(versionId)}/run`,
        input || {},
        callerIp,
      );

      ws.send(JSON.stringify({
        type: 'response',
        requestId: requestId || null,
        data: result.body,
      }));
    }
  } catch (error) {
    console.error('[WS] Failed to handle message:', error);
  }
}

/**
 * 启动 HTTP + WebSocket API 服务器
 */
export async function startApiServer(port: number = 3000): Promise<void> {
  if (server) {
    console.log('[API Server] Already running, stopping first...');
    await stopApiServer();
  }

  currentPort = port;

  return new Promise((resolve, reject) => {
    server = http.createServer(async (req, res) => {
      // 设置 CORS 头
      setCorsHeaders(res);

      // 处理 OPTIONS 预检请求
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const method = req.method || 'GET';
      const pathname = url.pathname;

      try {
        // 解析请求体
        let body = {};
        if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
          try {
            body = await parseBody(req);
          } catch (parseError) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: false,
              error: parseError instanceof Error ? parseError.message : 'Failed to parse request body',
            }));
            return;
          }
        }

        // 提取客户端 IP
        const callerIp = req.socket.remoteAddress || 'unknown';

        // 路由到对应处理器
        const result = await routeRequest(method, pathname, body, callerIp, url.searchParams);

        // 发送响应
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.body, null, 2));
      } catch (error) {
        console.error('[API Server] Unhandled error:', error);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: 'Internal server error',
        }));
      }
    });

    // 创建 WebSocket 服务器，附加到 HTTP 服务器
    wss = new WebSocketServer({ noServer: true });

    wss.on('connection', (ws) => {
      console.log('[WS] Client connected');

      ws.on('message', (raw) => {
        handleWsMessage(ws, raw.toString());
      });

      ws.on('close', () => {
        console.log('[WS] Client disconnected');
      });

      ws.on('error', (err) => {
        console.error('[WS] Client error:', err);
      });
    });

    // 处理 HTTP upgrade 请求（WebSocket 握手）
    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);

      if (url.pathname === '/ws') {
        wss!.handleUpgrade(request, socket, head, (ws) => {
          wss!.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    // ========== 设置超时时间为72小时 ==========
    // 这对于长时间运行的工作流（如大模型生成）至关重要
    server.timeout = 72 * 60 * 60 * 1000; // 72小时（259200000毫秒）
    server.requestTimeout = 72 * 60 * 60 * 1000; // 72小时
    server.headersTimeout = 72 * 60 * 60 * 1000; // 72小时
    server.keepAliveTimeout = 72 * 60 * 60 * 1000; // 72小时
    console.log('[API Server] HTTP timeout set to 72 hours for long-running workflows');

    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[API Server] Port ${port} is already in use`);
        reject(new Error(`Port ${port} is already in use. Please change the API port in settings.`));
      } else {
        console.error('[API Server] Server error:', err);
        reject(err);
      }
    });

    server.listen(port, '0.0.0.0', () => {
      console.log(`[API Server] HTTP + WebSocket server listening on http://0.0.0.0:${port}`);
      console.log(`[API Server] WebSocket endpoint: ws://0.0.0.0:${port}/ws`);
      console.log(`[API Server] Available endpoints:`);
      console.log(`  GET  http://localhost:${port}/api/health`);
      console.log(`  GET  http://localhost:${port}/api/workflows`);
      console.log(`  GET  http://localhost:${port}/api/workflows/:versionId`);
      console.log(`  POST http://localhost:${port}/api/workflows/:versionId/run`);
      console.log(`  GET  http://localhost:${port}/api/executions`);
      console.log(`  GET  http://localhost:${port}/api/executions/:id`);
      console.log(`  POST http://localhost:${port}/api/executions/:id/cancel`);
      console.log(`  GET  http://localhost:${port}/api/executions/:id/log`);
      console.log(`  WS   ws://localhost:${port}/ws`);
      console.log(`  WS Actions: get-initial-data, run-workflow`);
      resolve();
    });
  });
}

/**
 * 停止 HTTP + WebSocket API 服务器
 */
export async function stopApiServer(): Promise<void> {
  // 先关闭 WebSocket 服务器
  if (wss) {
    for (const client of wss.clients) {
      client.close(1001, 'Server shutting down');
    }
    wss.close();
    wss = null;
  }

  if (!server) {
    return;
  }

  return new Promise((resolve) => {
    server!.close(() => {
      console.log('[API Server] HTTP + WebSocket server stopped');
      server = null;
      resolve();
    });

    // 强制关闭超时：5秒
    setTimeout(() => {
      if (server) {
        server.closeAllConnections?.();
        server = null;
      }
      resolve();
    }, 5000);
  });
}

/**
 * 获取当前 API 服务器端口
 */
export function getApiPort(): number {
  return currentPort;
}

/**
 * 检查 API 服务器是否正在运行
 */
export function isApiServerRunning(): boolean {
  return server !== null && server.listening;
}
