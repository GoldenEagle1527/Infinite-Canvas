/**
 * HTTP API 服务器
 * 
 * 使用 Node.js 原生 http 模块创建服务器，监听 0.0.0.0，
 * 为外部程序提供 HTTP API 接口来调用已发布的工作流版本。
 */

import http from 'http';
import { routeRequest } from './workflowRouter';

let server: http.Server | null = null;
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
 * 启动 HTTP API 服务器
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
      console.log(`[API Server] HTTP API server listening on http://0.0.0.0:${port}`);
      console.log(`[API Server] Available endpoints:`);
      console.log(`  GET  http://localhost:${port}/api/health`);
      console.log(`  GET  http://localhost:${port}/api/workflows`);
      console.log(`  GET  http://localhost:${port}/api/workflows/:versionId`);
      console.log(`  POST http://localhost:${port}/api/workflows/:versionId/run`);
      console.log(`  GET  http://localhost:${port}/api/executions`);
      console.log(`  GET  http://localhost:${port}/api/executions/:id`);
      console.log(`  POST http://localhost:${port}/api/executions/:id/cancel`);
      console.log(`  GET  http://localhost:${port}/api/executions/:id/log`);
      resolve();
    });
  });
}

/**
 * 停止 HTTP API 服务器
 */
export async function stopApiServer(): Promise<void> {
  if (!server) {
    return;
  }

  return new Promise((resolve) => {
    server!.close(() => {
      console.log('[API Server] HTTP API server stopped');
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
