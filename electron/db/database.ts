import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';

let db: Database.Database | null = null;
let projectsDir: string = '';

// 执行记录数据库缓存（按日期）
const executionDatabases = new Map<string, Database.Database>();

/**
 * 获取主数据库文件路径（versions 表）
 */
function getDatabasePath(): string {
  return path.join(projectsDir, 'versions.db');
}

/**
 * 获取执行记录数据库文件路径（按日期）
 * @param dateStr 日期字符串，格式 YYYY-MM-DD
 */
function getExecutionDatabasePath(dateStr: string): string {
  return path.join(projectsDir, '.db', `execution-${dateStr}.db`);
}

/**
 * 获取当前日期字符串（YYYY-MM-DD）
 */
function getCurrentDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 初始化主数据库表结构（versions 表）
 */
function initializeMainTables(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      project_name TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL,
      compiled_path TEXT,
      snapshot_path TEXT NOT NULL,
      input_schema_meta TEXT,
      output_schema_meta TEXT,
      UNIQUE(project_id, version_number)
    );

    CREATE INDEX IF NOT EXISTS idx_versions_project_id
      ON versions(project_id);

    CREATE INDEX IF NOT EXISTS idx_versions_project_version
      ON versions(project_id, version_number DESC);
    
    -- 对于按时间查询所有版本的场景
    CREATE INDEX IF NOT EXISTS idx_versions_published_at
      ON versions(published_at DESC);
  `);
}

/**
 * 初始化执行记录数据库表结构（api_execution_records 表）
 */
function initializeExecutionTables(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS api_execution_records (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      project_name TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      started_at TEXT NOT NULL,
      finished_at TEXT,
      duration_ms INTEGER,
      input_params TEXT,
      output_result TEXT,
      error_message TEXT,
      log_file_path TEXT,
      caller_ip TEXT,
      log_tail TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_exec_records_version
      ON api_execution_records(version_id);
    
    CREATE INDEX IF NOT EXISTS idx_exec_records_status
      ON api_execution_records(status);
    
    CREATE INDEX IF NOT EXISTS idx_exec_records_started
      ON api_execution_records(started_at DESC);
    
    CREATE INDEX IF NOT EXISTS idx_exec_records_project
      ON api_execution_records(project_id);
  `);
}

/**
 * 初始化数据库连接
 * @param dir 项目存储根目录
 * @returns 是否是首次创建数据库
 */
export function initDatabase(dir: string): boolean {
  if (db) {
    return false; // 已经初始化
  }

  projectsDir = dir;
  const dbPath = getDatabasePath();
  const isFirstTime = !fs.existsSync(dbPath);

  try {
    db = new Database(dbPath);
    
    // 性能优化配置
    db.pragma('journal_mode = WAL');           // Write-Ahead Logging 模式
    db.pragma('foreign_keys = ON');            // 启用外键约束
    db.pragma('synchronous = NORMAL');         // 平衡性能和安全性
    db.pragma('cache_size = -64000');          // 64MB 缓存（负数表示 KB）
    db.pragma('temp_store = MEMORY');          // 临时表存储在内存
    db.pragma('mmap_size = 268435456');        // 256MB 内存映射（加速大文件读取）
    db.pragma('page_size = 4096');             // 4KB 页面大小
    db.pragma('wal_autocheckpoint = 1000');    // 每 1000 页自动检查点

    // 初始化主数据库表结构
    initializeMainTables(db);

    // 确保执行记录数据库目录存在
    const dbDir = path.join(projectsDir, '.db');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    console.log(`Main database initialized at: ${dbPath} (first time: ${isFirstTime})`);
    
    return isFirstTime;
  } catch (error) {
    console.error('Failed to initialize database:', error);
    throw error;
  }
}

/**
 * 获取指定日期的执行记录数据库
 * @param dateStr 日期字符串，格式 YYYY-MM-DD，默认为当前日期
 * @param autoCreate 如果文件不存在是否自动创建，默认为 true
 * @returns 数据库实例，如果文件不存在且 autoCreate 为 false 则返回 null
 */
export function getExecutionDatabase(dateStr?: string, autoCreate: boolean = true): Database.Database | null {
  if (!projectsDir) {
    throw new Error('Database not initialized. Call initDatabase first.');
  }

  const targetDate = dateStr || getCurrentDateString();
  
  // 检查缓存
  if (executionDatabases.has(targetDate)) {
    return executionDatabases.get(targetDate)!;
  }

  const dbPath = getExecutionDatabasePath(targetDate);
  const isFirstTime = !fs.existsSync(dbPath);

  // 如果文件不存在且不自动创建，返回 null
  if (!autoCreate && isFirstTime) {
    return null;
  }

  try {
    const execDb = new Database(dbPath);
    
    // 性能优化配置
    execDb.pragma('journal_mode = WAL');
    execDb.pragma('foreign_keys = ON');
    execDb.pragma('synchronous = NORMAL');
    execDb.pragma('cache_size = -64000');
    execDb.pragma('temp_store = MEMORY');
    execDb.pragma('mmap_size = 268435456');
    execDb.pragma('page_size = 4096');
    execDb.pragma('wal_autocheckpoint = 1000');

    // 初始化执行记录表结构
    initializeExecutionTables(execDb);

    // 缓存数据库实例
    executionDatabases.set(targetDate, execDb);

    console.log(`Execution database initialized at: ${dbPath} (first time: ${isFirstTime})`);
    
    return execDb;
  } catch (error) {
    console.error(`Failed to initialize execution database for date ${targetDate}:`, error);
    throw error;
  }
}

/**
 * 获取所有执行记录数据库的日期列表
 * @returns 日期字符串数组，格式 YYYY-MM-DD
 */
export function getExecutionDatabaseDates(): string[] {
  if (!projectsDir) {
    throw new Error('Database not initialized. Call initDatabase first.');
  }

  const dbDir = path.join(projectsDir, '.db');
  
  if (!fs.existsSync(dbDir)) {
    return [];
  }

  const files = fs.readdirSync(dbDir);
  const dates: string[] = [];

  for (const file of files) {
    const match = file.match(/^execution-(\d{4}-\d{2}-\d{2})\.db$/);
    if (match) {
      dates.push(match[1]);
    }
  }

  // 按日期降序排序
  return dates.sort((a, b) => b.localeCompare(a));
}

/**
 * 关闭指定日期的执行记录数据库
 * @param dateStr 日期字符串，格式 YYYY-MM-DD
 */
export function closeExecutionDatabase(dateStr: string): void {
  if (executionDatabases.has(dateStr)) {
    const execDb = executionDatabases.get(dateStr)!;
    try {
      execDb.pragma('wal_checkpoint(TRUNCATE)');
      execDb.close();
      console.log(`Execution database for date ${dateStr} closed`);
    } catch (error) {
      console.error(`Error closing execution database for date ${dateStr}:`, error);
    } finally {
      executionDatabases.delete(dateStr);
    }
  }
}

/**
 * 获取数据库实例
 * 注意：调用前必须先调用 initDatabase
 */
export function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase first.');
  }
  return db;
}

/**
 * 关闭数据库连接（优雅关闭，执行 WAL 检查点）
 */
export function closeDatabase(): void {
  // 关闭所有执行记录数据库
  for (const dateStr of executionDatabases.keys()) {
    closeExecutionDatabase(dateStr);
  }

  // 关闭主数据库
  if (db) {
    try {
      // WAL 模式下执行检查点，确保所有数据写入主数据库文件
      db.pragma('wal_checkpoint(TRUNCATE)');
      
      // 关闭连接
      db.close();
      console.log('Main database connection closed with checkpoint');
    } catch (error) {
      console.error('Error closing main database:', error);
    } finally {
      db = null;
    }
  }
}

/**
 * 检查数据库是否已初始化
 */
export function isDatabaseInitialized(): boolean {
  return db !== null;
}

/**
 * 获取项目存储根目录
 */
export function getProjectsDirectory(): string {
  if (!projectsDir) {
    throw new Error('Database not initialized');
  }
  return projectsDir;
}

/**
 * 从文件系统迁移已有版本到数据库
 * 在首次初始化数据库时调用
 * 使用批量插入优化性能
 */
export async function migrateFromFiles(projectsDir: string): Promise<void> {
  if (!db) {
    throw new Error('Database not initialized');
  }

  console.log('Starting migration from files to database...');
  
  // 准备批量插入语句
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO versions (
      id, project_id, project_name, version_number, description,
      published_at, compiled_path, snapshot_path,
      input_schema_meta, output_schema_meta
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  // 使用事务批量插入
  const insertMany = db.transaction((versions: any[]) => {
    for (const version of versions) {
      insertStmt.run(
        version.id,
        version.projectId,
        version.projectName,
        version.versionNumber,
        version.description,
        version.publishedAt,
        version.compiledPath,
        version.snapshotPath,
        JSON.stringify(version.inputSchemaMeta),
        JSON.stringify(version.outputSchemaMeta)
      );
    }
  });
  
  try {
    // 读取所有项目文件夹
    const entries = await fsPromises.readdir(projectsDir, { withFileTypes: true });
    
    let totalMigrated = 0;
    
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/^\d+$/.test(entry.name)) continue; // 只处理项目ID目录
      
      const projectId = entry.name;
      const versionsPath = path.join(projectsDir, projectId, 'versions');
      
      // 检查 versions 目录是否存在
      try {
        await fsPromises.access(versionsPath);
      } catch {
        continue; // 没有 versions 目录，跳过
      }
      
      // 收集该项目的所有版本数据
      const versionsToInsert: any[] = [];
      
      // 读取项目元数据
      let projectName = 'Unknown Project';
      try {
        const projectMetaPath = path.join(projectsDir, projectId, 'project.json');
        const projectMetaContent = await fsPromises.readFile(projectMetaPath, 'utf-8');
        const projectMeta = JSON.parse(projectMetaContent);
        projectName = projectMeta.name;
      } catch (error) {
        console.warn(`Failed to read project metadata for ${projectId}:`, error);
      }
      
      // 扫描版本文件
      const versionFiles = await fsPromises.readdir(versionsPath);
      const jsonFiles = versionFiles.filter(f => f.startsWith(`wf-${projectId}-v`) && f.endsWith('.json'));
      
      for (const file of jsonFiles) {
        try {
          const versionFilePath = path.join(versionsPath, file);
          const content = await fsPromises.readFile(versionFilePath, 'utf-8');
          const versionData = JSON.parse(content);
          
          // 提取线程变量元数据（从旧格式迁移到新格式）
          const startNode = versionData.snapshot?.nodes?.find((n: any) => n.data?.nodeType === 'event-start');
          
          const inputSchemaMeta = (startNode?.data?.threadVariables || []).map((tv: any) => ({
            name: tv.name,
            type: tv.type,
            defaultValue: tv.defaultValue,
            description: tv.description,
          }));
          
          const outputSchemaMeta = (startNode?.data?.threadOutVars || []).map((tv: any) => ({
            name: tv.name,
            type: tv.type,
            defaultValue: tv.defaultValue,
            description: tv.description,
          }));
          
          // 检查编译后的 JS 文件是否存在
          const jsFileName = file.replace('.json', '.js');
          const jsFilePath = path.join(versionsPath, jsFileName);
          let compiledPath: string | null = null;
          
          try {
            await fsPromises.access(jsFilePath);
            compiledPath = jsFilePath;
          } catch {
            // JS 文件不存在
          }
          
          versionsToInsert.push({
            id: versionData.id,
            projectId: versionData.projectId,
            projectName: projectName,
            versionNumber: versionData.versionNumber,
            description: versionData.description || '',
            publishedAt: versionData.publishedAt,
            compiledPath: compiledPath,
            snapshotPath: versionFilePath,
            inputSchemaMeta: inputSchemaMeta,
            outputSchemaMeta: outputSchemaMeta,
          });
        } catch (error) {
          console.warn(`Failed to process version file ${file}:`, error);
        }
      }
      
      // 批量插入该项目的所有版本
      if (versionsToInsert.length > 0) {
        try {
          insertMany(versionsToInsert);
          totalMigrated += versionsToInsert.length;
        } catch (error) {
          console.error(`Failed to batch insert versions for project ${projectId}:`, error);
        }
      }
    }
    
    console.log(`Migration completed. Total versions migrated: ${totalMigrated}`);
  } catch (error) {
    console.error('Migration failed:', error);
    throw error;
  }
}
