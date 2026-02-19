/**
 * Dashboard IPC 处理器
 *
 * 处理前端仪表盘组件与后端执行记录系统之间的 IPC 通信。
 *
 * IPC Channels:
 * - dashboard:get-running     - 获取所有运行中的记录
 * - dashboard:get-history     - 分页查询历史记录
 * - dashboard:get-record      - 获取单条记录详情
 * - dashboard:get-log-tail    - 读取日志文件尾部
 * - dashboard:get-full-log    - 读取完整日志文件
 * - dashboard:cancel-execution - 终止运行中的任务
 * - dashboard:get-stats       - 获取统计数据
 * - dashboard:get-modules     - 获取模块列表
 * - dashboard:get-dates      - 获取可用的日期列表
 */

import { ipcMain } from 'electron';
import {
  getRunningRecords,
  getRunningRecord,
  cancelRecord,
  readLogTail,
  readFullLog,
} from '../api/executionRecordStore';
import {
  listRecords,
  getRecord,
  getStats,
} from '../db/executionRepository';
import { listAllProjectsWithVersions } from '../db/versionRepository';
import { getExecutionDatabaseDates } from '../db/database';

/**
 * 注册 Dashboard 相关的 IPC 处理器
 */
export function registerDashboardHandlers(): void {
  // dashboard:get-running - 获取所有运行中的记录
  ipcMain.handle('dashboard:get-running', async () => {
    try {
      const runningRecords = getRunningRecords();
      return runningRecords;
    } catch (error) {
      console.error('dashboard:get-running error:', error);
      return [];
    }
  });

  // dashboard:get-history - 分页查询历史记录
  ipcMain.handle('dashboard:get-history', async (_event, params: {
    versionId?: string;
    projectId?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }) => {
    try {
      const result = listRecords(params);
      return result;
    } catch (error) {
      console.error('dashboard:get-history error:', error);
      return { records: [], total: 0 };
    }
  });

  // dashboard:get-record - 获取单条记录详情
  ipcMain.handle('dashboard:get-record', async (_event, id: string) => {
    try {
      // 先查运行中记录
      const runningRecord = getRunningRecord(id);
      if (runningRecord) {
        return runningRecord;
      }
      
      // 否则查数据库
      const dbRecord = getRecord(id);
      return dbRecord;
    } catch (error) {
      console.error('dashboard:get-record error:', error);
      return null;
    }
  });

  // dashboard:get-log-tail - 读取日志文件尾部
  ipcMain.handle('dashboard:get-log-tail', async (_event, params: {
    id: string;
    bytes?: number;
  }) => {
    try {
      const { id, bytes } = params;
      
      // 先查运行中记录
      const runningRecord = getRunningRecord(id);
      if (runningRecord) {
        return runningRecord.logTail;
      }
      
      // 否则从数据库获取 log_file_path
      const dbRecord = getRecord(id);
      if (dbRecord && dbRecord.log_file_path) {
        const logContent = await readLogTail(dbRecord.log_file_path, bytes);
        return logContent;
      }
      
      return '';
    } catch (error) {
      console.error('dashboard:get-log-tail error:', error);
      return '';
    }
  });

  // dashboard:get-full-log - 读取完整日志文件
  ipcMain.handle('dashboard:get-full-log', async (_event, params: { id: string }) => {
    try {
      const { id } = params;
      
      // 先查运行中记录的 logFilePath
      const runningRecord = getRunningRecord(id);
      if (runningRecord && runningRecord.logFilePath) {
        const logContent = await readFullLog(runningRecord.logFilePath);
        return logContent;
      }
      
      // 否则从数据库获取 log_file_path
      const dbRecord = getRecord(id);
      if (dbRecord && dbRecord.log_file_path) {
        const logContent = await readFullLog(dbRecord.log_file_path);
        return logContent;
      }
      
      return '';
    } catch (error) {
      console.error('dashboard:get-full-log error:', error);
      return '';
    }
  });

  // dashboard:cancel-execution - 终止运行中的任务
  ipcMain.handle('dashboard:cancel-execution', async (_event, id: string) => {
    try {
      const success = cancelRecord(id);
      return { success };
    } catch (error) {
      console.error('dashboard:cancel-execution error:', error);
      return { success: false };
    }
  });

  // dashboard:get-stats - 获取统计数据
  ipcMain.handle('dashboard:get-stats', async () => {
    try {
      // 从数据库获取历史统计
      const dbStats = getStats();
      
      // 从内存获取运行中统计
      const runningRecords = getRunningRecords();
      const runningCount = runningRecords.length;
      
      // 按版本统计运行中数量
      const runningByVersion = new Map<string, number>();
      for (const record of runningRecords) {
        const count = runningByVersion.get(record.versionId) || 0;
        runningByVersion.set(record.versionId, count + 1);
      }
      
      // 合并统计数据
      const byVersion = dbStats.byVersion.map(v => ({
        ...v,
        running: runningByVersion.get(v.versionId) || 0,
      }));
      
      return {
        total: dbStats.total + runningCount,
        running: runningCount,
        completed: dbStats.completed,
        error: dbStats.error,
        cancelled: dbStats.cancelled,
        byVersion,
      };
    } catch (error) {
      console.error('dashboard:get-stats error:', error);
      return {
        total: 0,
        running: 0,
        completed: 0,
        error: 0,
        cancelled: 0,
        byVersion: [],
      };
    }
  });

  // dashboard:get-modules - 获取模块列表
  ipcMain.handle('dashboard:get-modules', async () => {
    try {
      const projectsWithVersions = listAllProjectsWithVersions();
      
      // 转换为简化格式
      const modules: Array<{
        versionId: string;
        projectId: string;
        projectName: string;
        versionNumber: number;
      }> = [];
      
      for (const item of projectsWithVersions) {
        for (const version of item.versions) {
          modules.push({
            versionId: version.id,
            projectId: item.project.id,
            projectName: item.project.name,
            versionNumber: version.versionNumber,
          });
        }
      }
      
      return modules;
    } catch (error) {
      console.error('dashboard:get-modules error:', error);
      return [];
    }
  });

  // dashboard:get-dates - 获取可用的日期列表
  ipcMain.handle('dashboard:get-dates', async () => {
    try {
      const dates = getExecutionDatabaseDates();
      return dates;
    } catch (error) {
      console.error('dashboard:get-dates error:', error);
      return [];
    }
  });
}
