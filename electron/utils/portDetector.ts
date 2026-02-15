import * as net from 'net';

/**
 * 检测端口是否可用
 */
export function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        resolve(false);
      } else {
        resolve(false);
      }
    });
    
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    
    server.listen(port);
  });
}

/**
 * 从 Vite 的输出中提取实际使用的端口
 * Vite 会在控制台输出实际使用的端口信息
 */
export async function detectVitePort(defaultPort: number = 5173, maxAttempts: number = 10): Promise<number> {
  // 首先检查默认端口是否可用
  const isDefaultAvailable = await isPortAvailable(defaultPort);
  if (isDefaultAvailable) {
    return defaultPort;
  }
  
  // 如果默认端口不可用，尝试查找下一个可用端口
  for (let i = 1; i < maxAttempts; i++) {
    const port = defaultPort + i;
    const isAvailable = await isPortAvailable(port);
    if (isAvailable) {
      return port;
    }
  }
  
  // 如果都不可用，返回默认端口（让 Vite 自己处理）
  return defaultPort;
}

/**
 * 等待端口可访问
 */
export function waitForPort(port: number, timeout: number = 30000): Promise<boolean> {
  return new Promise((resolve) => {
    const startTime = Date.now();
    
    const checkPort = () => {
      const socket = new net.Socket();
      
      socket.setTimeout(1000);
      
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      
      socket.once('timeout', () => {
        socket.destroy();
        retry();
      });
      
      socket.once('error', () => {
        socket.destroy();
        retry();
      });
      
      socket.connect(port, 'localhost');
    };
    
    const retry = () => {
      if (Date.now() - startTime > timeout) {
        resolve(false);
      } else {
        setTimeout(checkPort, 500);
      }
    };
    
    checkPort();
  });
}
