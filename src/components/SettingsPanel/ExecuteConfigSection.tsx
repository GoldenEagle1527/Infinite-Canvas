import { useState, useEffect } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import { useTabStore } from '@/store/useTabStore';
import type { ExecuteConfig } from '@/types';
import styles from './ExecuteConfigSection.module.css';

interface ExecuteConfigSectionProps {
  nodeId: string;
  config?: ExecuteConfig;
}

interface ProjectWithVersions {
  project: {
    id: string;
    name: string;
    description: string;
    path: string;
  };
  versions: Array<{
    id: string;
    projectId: string;
    versionNumber: number;
    description: string;
    publishedAt: string;
    snapshot: {
      nodes: any[];
      edges: any[];
      environmentVariables: any[];
    };
  }>;
}

export default function ExecuteConfigSection({ nodeId, config }: ExecuteConfigSectionProps) {
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);
  const activeTabId = useTabStore((s) => s.activeTabId);
  const tabs = useTabStore((s) => s.tabs);
  const currentTab = tabs.find((t) => t.id === activeTabId);
  const currentProjectId = currentTab?.type === 'project' ? currentTab.projectId : undefined;
  
  const [projectsWithVersions, setProjectsWithVersions] = useState<ProjectWithVersions[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 加载所有有版本的项目
  useEffect(() => {
    const loadProjects = async () => {
      try {
        setLoading(true);
        setError(null);
        
        if (!window.electronAPI?.listProjectsWithVersionsFast) {
          throw new Error('版本查询 API 不可用');
        }

        const allProjects = await window.electronAPI.listProjectsWithVersionsFast();
        
        // 排除当前项目（防止循环引用）
        const filtered = allProjects.filter(p => p.project.id !== currentProjectId);
        
        setProjectsWithVersions(filtered as any);
      } catch (err) {
        console.error('加载项目列表失败:', err);
        setError(err instanceof Error ? err.message : '加载失败');
      } finally {
        setLoading(false);
      }
    };

    loadProjects();
  }, [currentProjectId]);

  // 处理项目选择
  const handleProjectChange = async (projectId: string) => {
    const selectedProject = projectsWithVersions.find(p => p.project.id === projectId);
    if (!selectedProject || selectedProject.versions.length === 0) return;

    // 默认选择最新版本
    const latestVersion = selectedProject.versions.reduce((latest, current) =>
      current.versionNumber > latest.versionNumber ? current : latest
    );

    await handleVersionChange(selectedProject.project, latestVersion);
  };

  // 处理版本选择
  const handleVersionChange = async (
    project: ProjectWithVersions['project'],
    version: ProjectWithVersions['versions'][0]
  ) => {
    try {
      // 获取编译产物路径（直接从数据库缓存获取）
      const compiledPath = (version as any).compiledPath;

      if (!compiledPath) {
        throw new Error('找不到编译产物，请重新发布该版本');
      }

      // 更新 executeConfig
      const newConfig: ExecuteConfig = {
        targetProjectId: project.id,
        targetProjectName: project.name,
        targetVersionId: version.id,
        targetVersionNumber: version.versionNumber,
        compiledFilePath: compiledPath,
      };

      updateNodeData(nodeId, {
        executeConfig: newConfig,
      });
    } catch (err) {
      console.error('配置执行节点失败:', err);
      setError(err instanceof Error ? err.message : '配置失败');
    }
  };

  // 获取当前选中的项目
  const selectedProject = config?.targetProjectId
    ? projectsWithVersions.find(p => p.project.id === config.targetProjectId)
    : null;

  if (loading) {
    return (
      <div className={styles.section}>
        <div className={styles.sectionTitle}>执行配置</div>
        <div className={styles.loading}>加载中...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.section}>
        <div className={styles.sectionTitle}>执行配置</div>
        <div className={styles.error}>{error}</div>
      </div>
    );
  }

  if (projectsWithVersions.length === 0) {
    return (
      <div className={styles.section}>
        <div className={styles.sectionTitle}>执行配置</div>
        <div className={styles.empty}>暂无可用的已发布画布</div>
      </div>
    );
  }

  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>执行配置</div>

      {/* 画布选择 */}
      <div className={styles.field}>
        <label className={styles.label}>目标画布</label>
        <select
          className={styles.select}
          value={config?.targetProjectId || ''}
          onChange={(e) => handleProjectChange(e.target.value)}
        >
          <option value="">请选择画布</option>
          {projectsWithVersions.map((p) => (
            <option key={p.project.id} value={p.project.id}>
              {p.project.name} ({p.versions.length} 个版本)
            </option>
          ))}
        </select>
      </div>

      {/* 版本选择 */}
      {selectedProject && (
        <div className={styles.field}>
          <label className={styles.label}>版本</label>
          <select
            className={styles.select}
            value={config?.targetVersionId || ''}
            onChange={(e) => {
              const version = selectedProject.versions.find(v => v.id === e.target.value);
              if (version) {
                handleVersionChange(selectedProject.project, version);
              }
            }}
          >
            <option value="">请选择版本</option>
            {selectedProject.versions
              .sort((a, b) => b.versionNumber - a.versionNumber)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.versionNumber} - {v.description} ({new Date(v.publishedAt).toLocaleString()})
                </option>
              ))}
          </select>
        </div>
      )}

      {/* 配置完成提示 */}
      {config && (
        <div className={styles.hint}>
          ✓ 已配置：{config.targetProjectName} v{config.targetVersionNumber}
        </div>
      )}
    </div>
  );
}
