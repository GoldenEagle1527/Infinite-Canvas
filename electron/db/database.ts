import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';

let db: Database.Database | null = null;

/**
 * 获取数据库文件路径
 */
function getDatabasePath(projectsDir: string): string {
  return path.join(projectsDir, 'versions.db');
}

/**
 * 初始化数据库：创建表结构
 */
function initializeTables(database: Database.Database): void {
  // 创建版本索引表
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
      thread_vars_meta TEXT,
      thread_out_vars_meta TEXT,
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
 * 初始化数据库连接
 * @param projectsDir 项目存储根目录
 * @returns 是否是首次创建数据库
 */
export function initDatabase(projectsDir: string): boolean {
  if (db) {
    return false; // 已经初始化
  }

  const dbPath = getDatabasePath(projectsDir);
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

    // 初始化表结构
    initializeTables(db);

    console.log(`Database initialized at: ${dbPath} (first time: ${isFirstTime})`);
    
    return isFirstTime;
  } catch (error) {
    console.error('Failed to initialize database:', error);
    throw error;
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
  if (db) {
    try {
      // WAL 模式下执行检查点，确保所有数据写入主数据库文件
      db.pragma('wal_checkpoint(TRUNCATE)');
      
      // 关闭连接
      db.close();
      console.log('Database connection closed with checkpoint');
    } catch (error) {
      console.error('Error closing database:', error);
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
      thread_vars_meta, thread_out_vars_meta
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
        JSON.stringify(version.threadVarsMeta),
        JSON.stringify(version.threadOutVarsMeta)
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
          
          // 提取线程变量元数据
          const startNode = versionData.snapshot?.nodes?.find((n: any) => n.data?.nodeType === 'event-start');
          
          const threadVarsMeta = (startNode?.data?.threadVariables || []).map((tv: any) => ({
            name: tv.name,
            type: tv.type,
            defaultValue: tv.defaultValue,
            description: tv.description,
          }));
          
          const threadOutVarsMeta = (startNode?.data?.threadOutVars || []).map((tv: any) => ({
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
            threadVarsMeta: threadVarsMeta,
            threadOutVarsMeta: threadOutVarsMeta,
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
