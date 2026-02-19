/**
 * executionRecordStore.ts
 * 
 * 运行中执行记录的内存存储和日志流式写入管理器
 * 
 * 主要功能：
 * - 管理运行中的执行记录（内存 Map）
 * - 流式写入日志到本地文件
 * - 提供取消执行的 AbortController
 * - 推送实时状态更新到渲染进程
 * - 读取历史日志文件（尾部预览/完整内容）
 * 
 * @module executionRecordStore
 */

import fs from 'fs';
import path from 'path';
import { BrowserWindow } from 'electron';
import crypto from 'crypto';
import {
  insertRecord,
  updateRecordComplete,
  updateRecordFailed,
  updateRecordCancelled,
  type InsertExecutionParams,
} from '../db/executionRepository';

/** 运行中记录的内存表示 */
interface RunningRecord {
  id: string;
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  inputParams: any;
  outputResult: any;
  errorMessage: string | null;
  logFilePath: string;
  logStream: fs.WriteStream;
  logTail: string;           // 内存中最近 4KB 用于实时预览
  callerIp: string;
  abortController: AbortController;
}

/** 对外传输用的记录格式（不含 stream 等内部对象） */
export interface RunningRecordDTO {
  id: string;
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  inputParams: any;
  outputResult: any;
  errorMessage: string | null;
  logFilePath: string;
  logTail: string;
  callerIp: string;
}

/** 创建记录的参数 */
export interface CreateRecordParams {
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  inputParams: any;
  callerIp: string;
}

// ============================================================================
// 模块级变量
// ============================================================================

const runningRecords = new Map<string, RunningRecord>();
let projectsDir: string = '';        // 项目根目录，初始化时设置
let mainWindow: BrowserWindow | null = null;  // 用于推送事件到渲染进程

const LOG_TAIL_MAX_SIZE = 4096;  // 内存中保留的日志尾部最大字节数

// ============================================================================
// 初始化方法
// ============================================================================

/**
 * 初始化 executionRecordStore，设置项目目录
 * 
 * @param dir - 项目根目录路径
 */
export function initExecutionRecordStore(dir: string): void {
  projectsDir = dir;
  // 确保日志根目录存在
  const logRoot = path.join(projectsDir, '.api-logs');
  if (!fs.existsSync(logRoot)) {
    fs.mkdirSync(logRoot, { recursive: true });
  }
}

/**
 * 设置 BrowserWindow 引用，用于推送事件
 * 
 * @param win - Electron 主窗口实例
 */
export function setDashboardWindow(win: BrowserWindow): void {
  mainWindow = win;
}

// ============================================================================
// 核心方法
// ============================================================================

/**
 * 创建新的执行记录
 * 
 * @param params - 创建记录参数
 * @returns 记录 ID
 */
export function createRecord(params: CreateRecordParams): string {
  const recordId = generateRecordId();
  const startedAt = new Date().toISOString();
  const logFilePath = getLogFilePath(recordId);

  // 确保日志文件目录存在
  const logDir = path.dirname(logFilePath);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  // 创建日志写入流
  const logStream = fs.createWriteStream(logFilePath, {
    flags: 'a',
    encoding: 'utf-8',
    highWaterMark: 16 * 1024,
  });

  // 写入日志文件头
  const logHeader = `[${startedAt}] Execution started - ${params.projectName} v${params.versionNumber}\n`;
  logStream.write(logHeader);

  // 创建 AbortController
  const abortController = new AbortController();

  // 创建运行中记录
  const record: RunningRecord = {
    id: recordId,
    versionId: params.versionId,
    projectId: params.projectId,
    projectName: params.projectName,
    versionNumber: params.versionNumber,
    status: 'running',
    startedAt,
    finishedAt: null,
    durationMs: null,
    inputParams: params.inputParams,
    outputResult: null,
    errorMessage: null,
    logFilePath,
    logStream,
    logTail: logHeader,
    callerIp: params.callerIp,
    abortController,
  };

  // 存入内存 Map
  runningRecords.set(recordId, record);

  // 写入 SQLite
  const insertParams: InsertExecutionParams = {
    id: recordId,
    versionId: params.versionId,
    projectId: params.projectId,
    projectName: params.projectName,
    versionNumber: params.versionNumber,
    status: 'running',
    startedAt,
    inputParams: params.inputParams,
    logFilePath,
    callerIp: params.callerIp,
  };
  insertRecord(insertParams);

  // 推送事件到渲染进程
  pushEvent('created', toDTO(record));

  return recordId;
}

/**
 * 追加日志内容
 * 
 * @param id - 记录 ID
 * @param text - 日志文本
 */
export function appendLog(id: string, text: string): void {
  const record = runningRecords.get(id);
  if (!record) {
    return;
  }

  // 流式写入文件
  record.logStream.write(text);

  // 更新内存中的 logTail
  record.logTail += text;
  
  // 如果超过最大大小，截取尾部
  if (Buffer.byteLength(record.logTail, 'utf-8') > LOG_TAIL_MAX_SIZE) {
    const tailBuffer = Buffer.from(record.logTail, 'utf-8');
    const slicedBuffer = tailBuffer.slice(-LOG_TAIL_MAX_SIZE);
    record.logTail = slicedBuffer.toString('utf-8');
  }

  // 推送更新事件（包含最新的 logTail）
  pushEvent('log-updated', toDTO(record));
}

/**
 * 标记记录为完成
 * 
 * @param id - 记录 ID
 * @param outputResult - 输出结果
 */
export function completeRecord(id: string, outputResult: any): void {
  const record = runningRecords.get(id);
  if (!record) {
    return;
  }

  const finishedAt = new Date().toISOString();
  const durationMs = Date.parse(finishedAt) - Date.parse(record.startedAt);

  // 写入日志尾部
  const logFooter = `\n[${finishedAt}] Execution completed (${durationMs}ms)\n`;
  record.logStream.write(logFooter);
  record.logStream.end();

  // 更新记录状态
  record.status = 'completed';
  record.finishedAt = finishedAt;
  record.durationMs = durationMs;
  record.outputResult = outputResult;

  // 更新 logTail
  record.logTail += logFooter;
  if (Buffer.byteLength(record.logTail, 'utf-8') > LOG_TAIL_MAX_SIZE) {
    const tailBuffer = Buffer.from(record.logTail, 'utf-8');
    const slicedBuffer = tailBuffer.slice(-LOG_TAIL_MAX_SIZE);
    record.logTail = slicedBuffer.toString('utf-8');
  }

  // 更新 SQLite（含 logTail 预览）
  updateRecordComplete(id, record.startedAt, {
    finishedAt,
    durationMs,
    outputResult,
    logTail: record.logTail,
  });

  // 推送事件
  pushEvent('completed', toDTO(record));

  // 从内存中移除
  runningRecords.delete(id);
}

/**
 * 标记记录为失败
 * 
 * @param id - 记录 ID
 * @param errorMessage - 错误信息
 */
export function failRecord(id: string, errorMessage: string): void {
  const record = runningRecords.get(id);
  if (!record) {
    return;
  }

  const finishedAt = new Date().toISOString();
  const durationMs = Date.parse(finishedAt) - Date.parse(record.startedAt);

  // 写入日志尾部
  const logFooter = `\n[${finishedAt}] Execution failed (${durationMs}ms)\nError: ${errorMessage}\n`;
  record.logStream.write(logFooter);
  record.logStream.end();

  // 更新记录状态
  record.status = 'error';
  record.finishedAt = finishedAt;
  record.durationMs = durationMs;
  record.errorMessage = errorMessage;

  // 更新 logTail
  record.logTail += logFooter;
  if (Buffer.byteLength(record.logTail, 'utf-8') > LOG_TAIL_MAX_SIZE) {
    const tailBuffer = Buffer.from(record.logTail, 'utf-8');
    const slicedBuffer = tailBuffer.slice(-LOG_TAIL_MAX_SIZE);
    record.logTail = slicedBuffer.toString('utf-8');
  }

  // 更新 SQLite（含 logTail 预览）
  updateRecordFailed(id, record.startedAt, {
    finishedAt,
    durationMs,
    errorMessage,
    logTail: record.logTail,
  });

  // 推送事件
  pushEvent('failed', toDTO(record));

  // 从内存中移除
  runningRecords.delete(id);
}

/**
 * 取消执行记录
 * 
 * @param id - 记录 ID
 * @returns 是否成功取消
 */
export function cancelRecord(id: string): boolean {
  const record = runningRecords.get(id);
  if (!record || record.status !== 'running') {
    return false;
  }

  const finishedAt = new Date().toISOString();
  const durationMs = Date.parse(finishedAt) - Date.parse(record.startedAt);

  // 发送终止信号
  record.abortController.abort();

  // 写入日志尾部
  const logFooter = `\n[${finishedAt}] Execution cancelled by user (${durationMs}ms)\n`;
  record.logStream.write(logFooter);
  record.logStream.end();

  // 更新记录状态
  record.status = 'cancelled';
  record.finishedAt = finishedAt;
  record.durationMs = durationMs;

  // 更新 logTail
  record.logTail += logFooter;
  if (Buffer.byteLength(record.logTail, 'utf-8') > LOG_TAIL_MAX_SIZE) {
    const tailBuffer = Buffer.from(record.logTail, 'utf-8');
    const slicedBuffer = tailBuffer.slice(-LOG_TAIL_MAX_SIZE);
    record.logTail = slicedBuffer.toString('utf-8');
  }

  // 更新 SQLite（含 logTail 预览）
  updateRecordCancelled(id, record.startedAt, {
    finishedAt,
    durationMs,
    logTail: record.logTail,
  });

  // 推送事件
  pushEvent('cancelled', toDTO(record));

  // 从内存中移除
  runningRecords.delete(id);

  return true;
}

/**
 * 获取所有运行中的记录
 * 
 * @returns 运行中记录的 DTO 数组
 */
export function getRunningRecords(): RunningRecordDTO[] {
  const result: RunningRecordDTO[] = [];
  const now = Date.now();

  for (const record of runningRecords.values()) {
    const dto = toDTO(record);
    
    // 为运行中的记录动态计算当前 durationMs
    if (record.status === 'running') {
      dto.durationMs = now - Date.parse(record.startedAt);
    }
    
    result.push(dto);
  }

  return result;
}

/**
 * 获取单条运行中记录
 * 
 * @param id - 记录 ID
 * @returns 运行中记录的 DTO，不存在则返回 null
 */
export function getRunningRecord(id: string): RunningRecordDTO | null {
  const record = runningRecords.get(id);
  if (!record) {
    return null;
  }

  const dto = toDTO(record);
  
  // 为运行中的记录动态计算当前 durationMs
  if (record.status === 'running') {
    dto.durationMs = Date.now() - Date.parse(record.startedAt);
  }

  return dto;
}

/**
 * 获取指定记录的 AbortSignal
 * 
 * @param id - 记录 ID
 * @returns AbortSignal 或 null
 */
export function getAbortSignal(id: string): AbortSignal | null {
  const record = runningRecords.get(id);
  return record ? record.abortController.signal : null;
}

/**
 * 读取日志文件尾部
 * 
 * @param logFilePath - 日志文件路径
 * @param bytes - 读取字节数，默认 4096
 * @returns 日志尾部内容
 */
export async function readLogTail(logFilePath: string, bytes: number = 4096): Promise<string> {
  try {
    // 检查文件是否存在
    if (!fs.existsSync(logFilePath)) {
      return '';
    }

    const stats = await fs.promises.stat(logFilePath);
    const fileSize = stats.size;

    // 如果文件小于指定字节数，直接读取全部
    if (fileSize <= bytes) {
      return await fs.promises.readFile(logFilePath, 'utf-8');
    }

    // 读取文件尾部
    const fileHandle = await fs.promises.open(logFilePath, 'r');
    try {
      const buffer = Buffer.alloc(bytes);
      const startPos = fileSize - bytes;
      
      await fileHandle.read(buffer, 0, bytes, startPos);
      
      return buffer.toString('utf-8');
    } finally {
      await fileHandle.close();
    }
  } catch (error) {
    console.error(`Failed to read log tail from ${logFilePath}:`, error);
    return '';
  }
}

/**
 * 读取完整日志文件
 * 
 * @param logFilePath - 日志文件路径
 * @returns 完整日志内容
 */
export async function readFullLog(logFilePath: string): Promise<string> {
  try {
    // 检查文件是否存在
    if (!fs.existsSync(logFilePath)) {
      return '';
    }

    return await fs.promises.readFile(logFilePath, 'utf-8');
  } catch (error) {
    console.error(`Failed to read full log from ${logFilePath}:`, error);
    return '';
  }
}

// ============================================================================
// 内部辅助方法
// ============================================================================

/**
 * 生成记录 ID
 * 
 * @returns UUID 字符串
 */
function generateRecordId(): string {
  return crypto.randomUUID();
}

/**
 * 生成日志文件路径
 * 
 * @param recordId - 记录 ID
 * @returns 日志文件完整路径
 */
function getLogFilePath(recordId: string): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const dateDir = `${year}-${month}-${day}`;
  
  return path.join(projectsDir, '.api-logs', dateDir, `${recordId}.log`);
}

/**
 * 推送事件到渲染进程
 * 
 * @param type - 事件类型
 * @param data - 事件数据
 */
function pushEvent(type: string, data: any): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dashboard:execution-update', { type, data });
  }
}

/**
 * 将内部记录转换为传输格式
 * 
 * @param record - 内部运行记录
 * @returns 传输用的 DTO
 */
function toDTO(record: RunningRecord): RunningRecordDTO {
  return {
    id: record.id,
    versionId: record.versionId,
    projectId: record.projectId,
    projectName: record.projectName,
    versionNumber: record.versionNumber,
    status: record.status,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    durationMs: record.durationMs,
    inputParams: record.inputParams,
    outputResult: record.outputResult,
    errorMessage: record.errorMessage,
    logFilePath: record.logFilePath,
    logTail: record.logTail,
    callerIp: record.callerIp,
  };
}
