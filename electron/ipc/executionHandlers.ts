/**
 * IPC 执行调度器
 * 
 * 管理 worker_threads 生命周期，建立渲染进程 ↔ 主进程 ↔ worker_threads 的通信链路。
 * 
 * 新架构变化：
 * - 移除编译步骤（JS 文件即最终产物）
 * - execution:start - 直接执行 JS 代码（创建 Worker 运行 runner.ts）
 * - execution:stop - 停止所有活跃的 Worker
 * - execution:message - 转发 Worker 消息到渲染进程
 * 
 * 注意：保留旧的 execution:compile-and-run 等 API 以兼容其他功能（如版本发布、API 服务等）
 */

import { ipcMain, BrowserWindow } from 'electron';
import { Worker } from 'worker_threads';
import path from 'path';
import { getProjectsDirectory } from '../db/database';

// 活跃 Worker 的 Map：threadId -> Worker
const activeWorkers = new Map<string, Worker>();

/**
 * 注册执行相关的 IPC 处理器
 */
export function registerExecutionHandlers(mainWindow: BrowserWindow) {
  // execution:start - 启动执行（新 API，不需要编译）
  ipcMain.handle('execution:start', async (_event, payload: any) => {
    try {
      const { jsCode, threadId, inputParams } = payload;
      
      if (!jsCode || typeof jsCode !== 'string') {
        throw new Error('Invalid payload: jsCode is required');
      }
      
      if (!threadId || typeof threadId !== 'string') {
        throw new Error('Invalid payload: threadId is required');
      }
      
      // 创建 Worker 运行 runner.ts
      const workerPath = path.join(__dirname, '../worker/runner.js');
      
      const worker = new Worker(workerPath, {
        env: {
          ...process.env,
          PROJECTS_DIR: getProjectsDirectory(),
        },
      });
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
      
      worker.on('error', (error: Error) => {
        console.error(`Worker ${threadId} error:`, error);
        mainWindow.webContents.send('execution:message', {
          type: 'error',
          threadId,
          message: error.message,
        });
        worker.terminate();
        activeWorkers.delete(threadId);
      });
      
      worker.on('exit', (code: number) => {
        if (code !== 0) {
          console.error(`Worker ${threadId} exited with code ${code}`);
        }
        activeWorkers.delete(threadId);
      });
      
      // 发送启动消息到 Worker（包含 jsCode、threadId 和 inputParams）
      worker.postMessage({
        type: 'start',
        jsCode,
        threadId,
        inputParams: inputParams || {},
      });
      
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
      }
      
      // 等待一小段时间让 Worker 处理停止信号，然后强制终止
      setTimeout(() => {
        for (const [threadId, worker] of activeWorkers.entries()) {
          worker.terminate();
          activeWorkers.delete(threadId);
        }
      }, 100);
      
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
