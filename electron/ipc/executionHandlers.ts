/**
 * IPC 执行调度器
 * 
 * 管理 worker_threads 生命周期，建立渲染进程 ↔ 主进程 ↔ worker_threads 的通信链路。
 * 
 * 功能：
 * - execution:compile-and-run - 编译并执行（调用编译器 + 创建 Worker 运行 runner.ts）
 * - execution:compile-only - 仅编译（用于预编译/语法检查）
 * - execution:stop - 停止所有活跃的 Worker
 * - execution:message - 转发 Worker 消息到渲染进程
 */

import { ipcMain, BrowserWindow } from 'electron';
import { Worker } from 'worker_threads';
import path from 'path';
import fs from 'fs';
import { compile } from '../compiler/compiler';

// 活跃 Worker 的 Map：threadId -> Worker
const activeWorkers = new Map<string, Worker>();

/**
 * 将编译后的 JS 代码写入磁盘文件（用于调试）
 * 保存到项目目录下的 .compiled/current.js
 */
function saveCompiledCode(
  jsCode: string,
  projectPath: string,
): void {
  try {
    const compiledDir = path.join(projectPath, '.compiled');
    
    // 确保目录存在
    if (!fs.existsSync(compiledDir)) {
      fs.mkdirSync(compiledDir, { recursive: true });
    }
    
    // 使用固定文件名 current.js
    const filePath = path.join(compiledDir, 'current.js');
    
    // 写入文件
    fs.writeFileSync(filePath, jsCode, 'utf-8');
    console.log(`[Compiler] 编译产物已保存: ${filePath}`);
  } catch (error) {
    console.error('[Compiler] 保存编译产物失败:', error);
  }
}

/**
 * 注册执行相关的 IPC 处理器
 */
export function registerExecutionHandlers(mainWindow: BrowserWindow) {
  // execution:compile-and-run - 编译并执行
  ipcMain.handle('execution:compile-and-run', async (_event, payload: any) => {
    try {
      const { threads, projectPath } = payload;
      
      if (!threads || !Array.isArray(threads)) {
        throw new Error('Invalid payload: threads array is required');
      }
      
      if (!projectPath) {
        throw new Error('projectPath is required');
      }
      
      // 为每个线程执行：编译 -> 创建 Worker -> 发送启动消息
      for (const threadConfig of threads) {
        const {
          threadId,
          startNodeId,
          startNodeName,
          nodes,
          edges,
          envVars,
          threadVars,
          threadOutVars,
        } = threadConfig;
        
        // 1. 调用编译器编译
        const compileResult = compile({
          startNodeId,
          nodes,
          edges,
          envVars: envVars || {},
          threadVars: threadVars || {},
          threadOutVars: threadOutVars || {},
        });
        
        if (!compileResult.success) {
          // 编译失败，发送编译错误消息到渲染进程
          mainWindow.webContents.send('execution:message', {
            type: 'compile-error',
            threadId,
            errors: compileResult.errors,
          });
          continue; // 跳过此线程的执行
        }
        
        // 编译成功，仅在非缓存命中时保存编译产物到磁盘（用于调试）
        if (!compileResult.fromCache) {
          saveCompiledCode(compileResult.jsCode!, projectPath);
        }
        
        // 2. 创建 Worker 运行 runner.ts
        // 注意：使用与 nodeWorker.js 相同的路径构建方式
        const workerPath = path.join(__dirname, '../worker/runner.js');
        
        const worker = new Worker(workerPath);
        activeWorkers.set(threadId, worker);
        
        // 3. 监听 Worker 消息，转发给渲染进程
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
        
        // 4. 发送启动消息到 Worker（包含 jsCode、envVars、threadVars、threadOutVars）
        worker.postMessage({
          type: 'start',
          jsCode: compileResult.jsCode,
          envVars: envVars || {},
          threadVars: threadVars || {},
          threadOutVars: threadOutVars || {},
          threadId,
          startNodeName,
        });
      }
      
      return { success: true };
    } catch (error) {
      console.error('execution:compile-and-run error:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : String(error) 
      };
    }
  });
  
  // execution:compile-only - 仅编译（用于预编译/语法检查）
  ipcMain.handle('execution:compile-only', async (_event, payload: any) => {
    try {
      const {
        startNodeId,
        nodes,
        edges,
        envVars,
        threadVars,
        threadOutVars,
      } = payload;
      
      // 调用编译器编译
      const compileResult = compile({
        startNodeId,
        nodes,
        edges,
        envVars: envVars || {},
        threadVars: threadVars || {},
        threadOutVars: threadOutVars || {},
      });
      
      // 直接返回编译结果（成功/失败+错误信息）
      return compileResult;
    } catch (error) {
      console.error('execution:compile-only error:', error);
      return {
        success: false,
        errors: [{
          nodeId: '',
          nodeName: '',
          message: error instanceof Error ? error.message : String(error),
        }],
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
  
  // execution:compile-standalone - 编译为独立可执行的 JS 文件
  ipcMain.handle('execution:compile-standalone', async (_event, payload: any) => {
    try {
      const {
        startNodeId,
        nodes,
        edges,
        envVars,
        threadVars,
        threadOutVars,
        projectPath,
      } = payload;
      
      if (!projectPath) {
        throw new Error('projectPath is required for standalone compilation');
      }
      
      // 调用编译器编译（standalone 模式）
      const compileResult = compile({
        startNodeId,
        nodes,
        edges,
        envVars: envVars || {},
        threadVars: threadVars || {},
        threadOutVars: threadOutVars || {},
        standalone: true,
      });
      
      if (!compileResult.success) {
        return {
          success: false,
          errors: compileResult.errors,
        };
      }
      
      // 保存编译产物到 .compiled/standalone.js
      try {
        const compiledDir = path.join(projectPath, '.compiled');
        
        // 确保目录存在
        if (!fs.existsSync(compiledDir)) {
          fs.mkdirSync(compiledDir, { recursive: true });
        }
        
        const filePath = path.join(compiledDir, 'standalone.js');
        
        // 写入文件
        fs.writeFileSync(filePath, compileResult.jsCode!, 'utf-8');
        
        // 设置可执行权限（Unix-like 系统）
        if (process.platform !== 'win32') {
          fs.chmodSync(filePath, 0o755);
        }
        
        console.log(`[Compiler] Standalone 编译产物已保存: ${filePath}`);
        
        return {
          success: true,
          filePath,
          contentHash: compileResult.contentHash,
        };
      } catch (saveError) {
        console.error('[Compiler] 保存 standalone 编译产物失败:', saveError);
        return {
          success: false,
          errors: [{
            nodeId: '',
            nodeName: '',
            message: `保存文件失败: ${saveError instanceof Error ? saveError.message : String(saveError)}`,
          }],
        };
      }
    } catch (error) {
      console.error('execution:compile-standalone error:', error);
      return {
        success: false,
        errors: [{
          nodeId: '',
          nodeName: '',
          message: error instanceof Error ? error.message : String(error),
        }],
      };
    }
  });
}
