import { getDatabase } from './database';

/**
 * 版本记录接口（数据库存储格式）
 */
export interface VersionRecord {
  id: string;
  project_id: string;
  project_name: string;
  version_number: number;
  description: string;
  published_at: string;
  compiled_path: string | null;
  snapshot_path: string;
  input_schema_meta: string | null;
  output_schema_meta: string | null;
}

/**
 * IO 字段元数据
 */
export interface IOFieldMeta {
  name: string;
  type: string;
  description?: string;
  defaultValue?: string;
  required?: boolean;
}

/**
 * 数据库操作结果
 */
export interface DbResult<T = void> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * 插入新版本记录
 * 注意：使用参数化查询防止 SQL 注入
 */
export function insertVersion(data: {
  id: string;
  projectId: string;
  projectName: string;
  versionNumber: number;
  description: string;
  publishedAt: string;
  compiledPath: string | null;
  snapshotPath: string;
  inputSchemaMeta: IOFieldMeta[];
  outputSchemaMeta: IOFieldMeta[];
}): DbResult {
  try {
    const db = getDatabase();
    
    const stmt = db.prepare(`
      INSERT INTO versions (
        id, project_id, project_name, version_number, description,
        published_at, compiled_path, snapshot_path,
        input_schema_meta, output_schema_meta
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.projectId,
      data.projectName,
      data.versionNumber,
      data.description,
      data.publishedAt,
      data.compiledPath,
      data.snapshotPath,
      JSON.stringify(data.inputSchemaMeta),
      JSON.stringify(data.outputSchemaMeta)
    );
    
    return { success: true };
  } catch (error: any) {
    // 处理不同类型的错误
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return {
        success: false,
        error: `Version ${data.versionNumber} already exists for project ${data.projectId}`
      };
    }
    
    console.error('Failed to insert version:', error);
    return {
      success: false,
      error: 'Failed to insert version into database'
    };
  }
}

/**
 * 原子性创建版本（获取版本号+插入数据库在同一事务中）
 * 解决并发安全问题：防止多个请求获取到相同的版本号
 */
export function createVersionAtomic(data: {
  projectId: string;
  projectName: string;
  description: string;
  publishedAt: string;
  compiledPath: string | null;
  snapshotPath: string;
  inputSchemaMeta: IOFieldMeta[];
  outputSchemaMeta: IOFieldMeta[];
}): DbResult<{ versionId: string; versionNumber: number }> {
  try {
    const db = getDatabase();
    
    // 使用事务保证原子性
    const transaction = db.transaction(() => {
      // 1. 获取下一个版本号
      const result = db.prepare(`
        SELECT COALESCE(MAX(version_number), 0) + 1 as next_version
        FROM versions
        WHERE project_id = ?
      `).get(data.projectId) as { next_version: number };
      
      const versionNumber = result.next_version;
      const versionId = `wf-${data.projectId}-v${versionNumber}`;
      
      // 2. 立即插入，确保版本号不会被其他请求使用
      db.prepare(`
        INSERT INTO versions (
          id, project_id, project_name, version_number, description,
          published_at, compiled_path, snapshot_path,
          input_schema_meta, output_schema_meta
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        versionId,
        data.projectId,
        data.projectName,
        versionNumber,
        data.description,
        data.publishedAt,
        data.compiledPath,
        data.snapshotPath,
        JSON.stringify(data.inputSchemaMeta),
        JSON.stringify(data.outputSchemaMeta)
      );
      
      return { versionId, versionNumber };
    });
    
    const result = transaction();
    return { success: true, data: result };
  } catch (error: any) {
    console.error('Failed to create version atomically:', error);
    return {
      success: false,
      error: 'Failed to create version'
    };
  }
}

/**
 * 查询指定项目的所有版本（按版本号降序）
 * 注意：使用参数化查询防止 SQL 注入
 */
export function listVersionsByProject(projectId: string): VersionRecord[] {
  const db = getDatabase();
  
  // 使用 ? 占位符，由 better-sqlite3 自动转义
  const stmt = db.prepare(`
    SELECT * FROM versions
    WHERE project_id = ?
    ORDER BY version_number DESC
  `);

  return stmt.all(projectId) as VersionRecord[];
}

/**
 * 查询所有有版本的项目及其版本列表
 * 返回格式：{ project: { id, name }, versions: [...] }
 */
export function listAllProjectsWithVersions(): Array<{
  project: { id: string; name: string };
  versions: Array<{
    id: string;
    versionNumber: number;
    description: string;
    publishedAt: string;
    compiledPath: string | null;
    inputSchemaMeta: IOFieldMeta[];
    outputSchemaMeta: IOFieldMeta[];
  }>;
}> {
  const db = getDatabase();
  
  // 查询所有版本记录
  const stmt = db.prepare(`
    SELECT * FROM versions
    ORDER BY project_id, version_number DESC
  `);

  const allRecords = stmt.all() as VersionRecord[];

  // 按 project_id 分组
  const projectMap = new Map<string, {
    project: { id: string; name: string };
    versions: Array<any>;
  }>();

  for (const record of allRecords) {
    if (!projectMap.has(record.project_id)) {
      projectMap.set(record.project_id, {
        project: {
          id: record.project_id,
          name: record.project_name,
        },
        versions: [],
      });
    }

    const entry = projectMap.get(record.project_id)!;
    entry.versions.push({
      id: record.id,
      versionNumber: record.version_number,
      description: record.description,
      publishedAt: record.published_at,
      compiledPath: record.compiled_path,
      inputSchemaMeta: record.input_schema_meta ? JSON.parse(record.input_schema_meta) : [],
      outputSchemaMeta: record.output_schema_meta ? JSON.parse(record.output_schema_meta) : [],
    });
  }

  return Array.from(projectMap.values());
}

/**
 * 查询单个版本记录
 */
export function getVersion(versionId: string): VersionRecord | null {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    SELECT * FROM versions WHERE id = ?
  `);

  return (stmt.get(versionId) as VersionRecord) || null;
}

/**
 * 删除版本记录
 */
export function deleteVersion(versionId: string): boolean {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    DELETE FROM versions WHERE id = ?
  `);

  const result = stmt.run(versionId);
  return result.changes > 0;
}

/**
 * 获取指定版本的编译产物路径
 */
export function getCompiledPath(versionId: string): string | null {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    SELECT compiled_path FROM versions WHERE id = ?
  `);

  const result = stmt.get(versionId) as { compiled_path: string | null } | undefined;
  return result?.compiled_path || null;
}

/**
 * 查询项目的下一个版本号
 * 注意：此函数仅用于查询，不保证并发安全
 * 如需并发安全，请使用 createVersionAtomic()
 */
export function getNextVersionNumber(projectId: string): number {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    SELECT MAX(version_number) as max_version
    FROM versions
    WHERE project_id = ?
  `);

  const result = stmt.get(projectId) as { max_version: number | null } | undefined;
  const maxVersion = result?.max_version || 0;
  
  return maxVersion + 1;
}

/**
 * 更新项目名称（项目重命名时同步更新所有版本记录）
 */
export function updateProjectName(projectId: string, newName: string): void {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    UPDATE versions
    SET project_name = ?
    WHERE project_id = ?
  `);

  stmt.run(newName, projectId);
}

/**
 * 删除项目的所有版本记录
 */
export function deleteProjectVersions(projectId: string): number {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    DELETE FROM versions WHERE project_id = ?
  `);

  const result = stmt.run(projectId);
  return result.changes;
}

/**
 * 检查版本是否存在
 */
export function versionExists(versionId: string): boolean {
  const db = getDatabase();
  
  const stmt = db.prepare(`
    SELECT COUNT(*) as count FROM versions WHERE id = ?
  `);

  const result = stmt.get(versionId) as { count: number };
  return result.count > 0;
}
