/**
 * IPC 执行调度器
 * 
 * 管理 worker_threads 生命周期，建立渲染进程 ↔ 主进程 ↔ worker_threads 的通信链路。
 * 
 * 功能：
 * - execution:start - 为每个执行线程创建 Node.js Worker
 * - execution:stop - 停止所有活跃的 Worker
 * - execution:message - 转发 Worker 消息到渲染进程
 */

import { ipcMain, BrowserWindow } from 'electron';
import { Worker } from 'worker_threads';
import path from 'path';

// 活跃 Worker 的 Map：threadId -> Worker
const activeWorkers = new Map<string, Worker>();

/**
 * 注册执行相关的 IPC 处理器
 */
export function registerExecutionHandlers(mainWindow: BrowserWindow) {
  // execution:start - 启动多线程执行
  ipcMain.handle('execution:start', async (_event, payload: any) => {
    try {
      const { threads } = payload;
      
      if (!threads || !Array.isArray(threads)) {
        throw new Error('Invalid payload: threads array is required');
      }
      
      // 为每个线程创建一个 Worker
      for (const thread of threads) {
        const { threadId, startNodeId, startNodeName, nodes, edges, envVars, threadVars } = thread;
        
        // Worker 路径（编译后的路径）
        const workerPath = path.join(__dirname, '../worker/nodeWorker.js');
        
        // 创建 Worker
        const worker = new Worker(workerPath);
        
        // 保存到活跃 Worker Map
        activeWorkers.set(threadId, worker);
        
        // 监听 Worker 消息，转发给渲染进程
        worker.on('message', (msg: any) => {
          // 转发消息到渲染进程
          mainWindow.webContents.send('execution:message', msg);
          
          // 如果是 completed 或 error，清理该 Worker
          if (msg.type === 'completed' || msg.type === 'error') {
            worker.terminate();
            activeWorkers.delete(threadId);
          }
        });
        
        // 监听 Worker 错误
        worker.on('error', (error: Error) => {
          console.error(`Worker ${threadId} error:`, error);
          mainWindow.webContents.send('execution:message', {
            type: 'error',
            threadId,
            payload: { message: error.message },
          });
          worker.terminate();
          activeWorkers.delete(threadId);
        });
        
        // 监听 Worker 退出
        worker.on('exit', (code: number) => {
          if (code !== 0) {
            console.error(`Worker ${threadId} exited with code ${code}`);
          }
          activeWorkers.delete(threadId);
        });
        
        // 向 Worker 发送启动消息
        worker.postMessage({
          type: 'start',
          payload: {
            threadId,
            startNodeId,
            startNodeName,
            nodes,
            edges,
            envVars,
            threadVars,
          },
        });
      }
      
      return { success: true };
    } catch (error) {
      console.error('execution:start error:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : String(error) 
      };
    }
  });
  
  // execution:stop - 停止所有活跃的 Worker
  ipcMain.handle('execution:stop', async () => {
    try {
      // 向所有活跃 Worker 发送停止消息
      for (const [_threadId, worker] of activeWorkers.entries()) {
        worker.postMessage({ type: 'stop' });
        // 等待一小段时间让 Worker 处理停止信号
        setTimeout(() => {
          worker.terminate();
        }, 100);
      }
      
      // 清空活跃 Worker Map
      activeWorkers.clear();
      
      return { success: true };
    } catch (error) {
      console.error('execution:stop error:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : String(error) 
      };
    }
  });
}
