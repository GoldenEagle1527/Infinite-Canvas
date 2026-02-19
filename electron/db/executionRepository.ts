/**
 * API 执行记录数据访问层
 *
 * 本模块负责 api_execution_records 表的所有数据库操作。
 * 提供执行记录的增删改查、统计分析和数据清理功能。
 *
 * 设计要点：
 * - 使用参数化查询防止 SQL 注入
 * - 所有 SQL 使用 db.prepare() 预编译，提高性能
 * - JSON 字段（input_params、output_result）自动序列化/反序列化
 * - 支持分页查询和多条件筛选
 * - 按日期分文件存储执行记录（一天一个数据库文件）
 */

import { getExecutionDatabase, getExecutionDatabaseDates } from './database';
import Database from 'better-sqlite3';
import * as path from 'path';

/**
 * 从 started_at 时间戳提取日期字符串
 * @param startedAt ISO 时间字符串
 */
function extractDateString(startedAt: string): string {
  return startedAt.split('T')[0];
}

/**
 * 获取所有执行记录数据库实例
 */
function getAllExecutionDatabases(): Database.Database[] {
  const dates = getExecutionDatabaseDates();
  return dates.map(date => getExecutionDatabase(date, false)).filter((db): db is Database.Database => db !== null);
}

/**
 * 执行记录接口（数据库存储格式）
 */
export interface ExecutionRecord {
  id: string;
  version_id: string;
  project_id: string;
  project_name: string;
  version_number: number;
  status: string;           // 'running' | 'completed' | 'error' | 'cancelled'
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  input_params: string | null;    // JSON string
  output_result: string | null;   // JSON string
  error_message: string | null;
  log_file_path: string | null;
  caller_ip: string | null;
  log_tail: string | null;        // 执行完成时保存的最后一段日志预览（最多 4KB）
}

/**
 * 插入记录参数
 */
export interface InsertExecutionParams {
  id: string;
  versionId: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  status: string;
  startedAt: string;
  inputParams: any;
  logFilePath: string;
  callerIp: string;
}

/**
 * 插入一条执行记录
 * 用于记录 API 调用的开始
 * 记录会根据 started_at 的日期存储到对应的数据库文件中
 */
export function insertRecord(data: InsertExecutionParams): void {
  const dateStr = extractDateString(data.startedAt);
  const db = getExecutionDatabase(dateStr, true);
  if (!db) return;
  
  const stmt = db.prepare(`
    INSERT INTO api_execution_records (
      id, version_id, project_id, project_name, version_number,
      status, started_at, input_params, log_file_path, caller_ip
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    data.id,
    data.versionId,
    data.projectId,
    data.projectName,
    data.versionNumber,
    data.status,
    data.startedAt,
    JSON.stringify(data.inputParams),
    data.logFilePath,
    data.callerIp
  );
}

/**
 * 标记执行记录为完成状态
 */
export function updateRecordComplete(
  id: string,
  startedAt: string,
  params: {
    finishedAt: string;
    durationMs: number;
    outputResult: any;
    logTail?: string;
  }
): void {
  const dateStr = extractDateString(startedAt);
  const db = getExecutionDatabase(dateStr, true);
  if (!db) return;
  
  const stmt = db.prepare(`
    UPDATE api_execution_records
    SET status = 'completed',
        finished_at = ?,
        duration_ms = ?,
        output_result = ?,
        log_tail = ?
    WHERE id = ?
  `);

  stmt.run(
    params.finishedAt,
    params.durationMs,
    JSON.stringify(params.outputResult),
    params.logTail ?? null,
    id
  );
}

/**
 * 标记执行记录为失败状态
 */
export function updateRecordFailed(
  id: string,
  startedAt: string,
  params: {
    finishedAt: string;
    durationMs: number;
    errorMessage: string;
    logTail?: string;
  }
): void {
  const dateStr = extractDateString(startedAt);
  const db = getExecutionDatabase(dateStr, true);
  if (!db) return;
  
  const stmt = db.prepare(`
    UPDATE api_execution_records
    SET status = 'error',
        finished_at = ?,
        duration_ms = ?,
        error_message = ?,
        log_tail = ?
    WHERE id = ?
  `);

  stmt.run(
    params.finishedAt,
    params.durationMs,
    params.errorMessage,
    params.logTail ?? null,
    id
  );
}

/**
 * 标记执行记录为取消状态
 */
export function updateRecordCancelled(
  id: string,
  startedAt: string,
  params: {
    finishedAt: string;
    durationMs: number;
    logTail?: string;
  }
): void {
  const dateStr = extractDateString(startedAt);
  const db = getExecutionDatabase(dateStr, true);
  if (!db) return;
  
  const stmt = db.prepare(`
    UPDATE api_execution_records
    SET status = 'cancelled',
        finished_at = ?,
        duration_ms = ?,
        log_tail = ?
    WHERE id = ?
  `);

  stmt.run(
    params.finishedAt,
    params.durationMs,
    params.logTail ?? null,
    id
  );
}

/**
 * 分页查询执行记录
 * 支持按版本、项目、状态、日期筛选
 * 默认按开始时间降序排序
 * 如果指定了 dateStr，则只查询该日期的数据库
 */
export function listRecords(params: {
  versionId?: string;
  projectId?: string;
  status?: string;
  dateStr?: string;  // 指定日期，格式 YYYY-MM-DD
  limit?: number;
  offset?: number;
}): {
  records: ExecutionRecord[];
  total: number;
} {
  // 如果指定了日期，只查询该日期的数据库（不自动创建）
  const allDbs = params.dateStr
    ? (() => {
        const db = getExecutionDatabase(params.dateStr, false);
        return db ? [db] : [];
      })()
    : getAllExecutionDatabases();
  
  // 构建动态 WHERE 条件
  const conditions: string[] = [];
  const values: any[] = [];
  
  if (params.versionId) {
    conditions.push('version_id = ?');
    values.push(params.versionId);
  }
  
  if (params.projectId) {
    conditions.push('project_id = ?');
    values.push(params.projectId);
  }
  
  if (params.status) {
    conditions.push('status = ?');
    values.push(params.status);
  }
  
  const whereClause = conditions.length > 0
    ? `WHERE ${conditions.join(' AND ')}`
    : '';
  
  // 查询总数（跨所有数据库）
  let total = 0;
  for (const db of allDbs) {
    const countStmt = db.prepare(`
      SELECT COUNT(*) as total
      FROM api_execution_records
      ${whereClause}
    `);
    const countResult = countStmt.get(...values) as { total: number };
    total += countResult.total;
  }
  
  // 分页查询记录（跨所有数据库）
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  
  const allRecords: ExecutionRecord[] = [];
  for (const db of allDbs) {
    const recordsStmt = db.prepare(`
      SELECT *
      FROM api_execution_records
      ${whereClause}
      ORDER BY started_at DESC
    `);
    const records = recordsStmt.all(...values) as ExecutionRecord[];
    allRecords.push(...records);
  }
  
  // 按时间降序排序并分页
  allRecords.sort((a, b) => b.started_at.localeCompare(a.started_at));
  const paginatedRecords = allRecords.slice(offset, offset + limit);
  
  return { records: paginatedRecords, total };
}

/**
 * 获取单条执行记录
 * 跨所有日期数据库查询
 */
export function getRecord(id: string): ExecutionRecord | null {
  const allDbs = getAllExecutionDatabases();
  
  for (const db of allDbs) {
    const stmt = db.prepare(`
      SELECT * FROM api_execution_records WHERE id = ?
    `);
    const record = stmt.get(id) as ExecutionRecord | undefined;
    if (record) {
      return record;
    }
  }
  
  return null;
}

/**
 * 获取统计数据
 * 包括：各状态数量统计 + 按版本分组统计
 * 跨所有日期数据库查询
 */
export function getStats(): {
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
  const allDbs = getAllExecutionDatabases();
  
  // 统计各状态数量（跨所有数据库）
  let total = 0;
  let running = 0;
  let completed = 0;
  let error = 0;
  let cancelled = 0;
  
  for (const db of allDbs) {
    const statusStmt = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
      FROM api_execution_records
    `);
    const statusResult = statusStmt.get() as {
      total: number;
      running: number;
      completed: number;
      error: number;
      cancelled: number;
    };
    total += statusResult.total;
    running += statusResult.running;
    completed += statusResult.completed;
    error += statusResult.error;
    cancelled += statusResult.cancelled;
  }
  
  // 按版本分组统计（跨所有数据库）
  const versionStats = new Map<string, {
    versionId: string;
    projectName: string;
    versionNumber: number;
    count: number;
    running: number;
  }>();
  
  for (const db of allDbs) {
    const versionStmt = db.prepare(`
      SELECT
        version_id as versionId,
        project_name as projectName,
        version_number as versionNumber,
        COUNT(*) as count,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running
      FROM api_execution_records
      GROUP BY version_id, project_name, version_number
    `);
    const results = versionStmt.all() as Array<{
      versionId: string;
      projectName: string;
      versionNumber: number;
      count: number;
      running: number;
    }>;
    
    for (const result of results) {
      const key = `${result.versionId}`;
      if (versionStats.has(key)) {
        const existing = versionStats.get(key)!;
        existing.count += result.count;
        existing.running += result.running;
      } else {
        versionStats.set(key, result);
      }
    }
  }
  
  const byVersion = Array.from(versionStats.values()).sort((a, b) => b.count - a.count);
  
  return {
    total,
    running,
    completed,
    error,
    cancelled,
    byVersion,
  };
}

/**
 * 清理过期的执行记录
 *
 * @param daysToKeep 保留最近多少天的记录
 * @returns 删除的记录数和对应的日志文件路径列表
 *
 * 注意：调用方需要负责删除返回的日志文件
 *
 * 由于按日期分文件存储，此函数会直接删除过期的数据库文件
 */
export function cleanupOldRecords(daysToKeep: number): {
  deletedCount: number;
  logPaths: string[];
  deletedDbFiles: string[];
} {
  const dates = getExecutionDatabaseDates();
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);
  
  const deletedDbFiles: string[] = [];
  const logPaths: string[] = [];
  let deletedCount = 0;
  
  for (const dateStr of dates) {
    const dbDate = new Date(dateStr);
    if (dbDate < cutoffDate) {
      // 查询要删除的记录（获取日志文件路径）
      const db = getExecutionDatabase(dateStr, false);
      if (!db) continue; // 如果数据库不存在，跳过
      const selectStmt = db.prepare(`
        SELECT log_file_path
        FROM api_execution_records
        WHERE log_file_path IS NOT NULL
      `);
      const recordsToDelete = selectStmt.all() as Array<{
        log_file_path: string;
      }>;
      
      for (const record of recordsToDelete) {
        if (record.log_file_path) {
          logPaths.push(record.log_file_path);
        }
      }
      
      // 统计删除的记录数
      const countStmt = db.prepare(`SELECT COUNT(*) as total FROM api_execution_records`);
      const countResult = countStmt.get() as { total: number };
      deletedCount += countResult.total;
      
      // 关闭数据库连接
      const dbPath = path.join(process.cwd(), '.db', `execution-${dateStr}.db`);
      deletedDbFiles.push(dbPath);
    }
  }
  
  return {
    deletedCount,
    logPaths,
    deletedDbFiles,
  };
}
