import { ChildProcess } from 'child_process';

/**
 * 启动 Vite 开发服务器并获取实际使用的端口
 */
export class ViteDevServer {
  private process: ChildProcess | null = null;
  private port: number | null = null;
  
  /**
   * 启动 Vite 服务器并返回实际使用的端口
   */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      // 在开发模式下，Vite 进程由外部 npm script 启动
      // 这里我们只需要检测端口
      
      // 尝试读取 Vite 的日志来获取端口信息
      // 由于 Vite 由外部启动，我们采用轮询检测的方式
      const checkPorts = async () => {
        const basePort = 5173;
        const maxAttempts = 10;
        
        for (let i = 0; i < maxAttempts; i++) {
          const port = basePort + i;
          const isListening = await this.checkPortListening(port);
          
          if (isListening) {
            this.port = port;
            resolve(port);
            return;
          }
        }
        
        // 如果都没有监听，等待后重试
        setTimeout(checkPorts, 1000);
      };
      
      checkPorts();
      
      // 30 秒超时
      setTimeout(() => {
        if (this.port === null) {
          reject(new Error('无法检测到 Vite 开发服务器端口'));
        }
      }, 30000);
    });
  }
  
  /**
   * 检查端口是否正在监听（有服务在运行）
   */
  private checkPortListening(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const net = require('net');
      const socket = new net.Socket();
      
      socket.setTimeout(500);
      
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
      
      socket.once('error', () => {
        socket.destroy();
        resolve(false);
      });
      
      socket.connect(port, 'localhost');
    });
  }
  
  /**
   * 获取当前端口
   */
  getPort(): number | null {
    return this.port;
  }
  
  /**
   * 停止服务器
   */
  stop(): void {
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
    this.port = null;
  }
}
