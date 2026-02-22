import { useState, useEffect } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import { useTabStore } from '@/store/useTabStore';
import type { ExecuteConfig, InputMapping, OutputMapping } from '@/types';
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
    jsFileContent?: string; // 版本快照的 JS 文件内容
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
      // 修复：兼容 compiledPath 和 compiled_path 两种字段名
      const compiledPath = (version as any).compiledPath || (version as any).compiled_path;

      if (!compiledPath) {
        throw new Error('找不到编译产物，请重新发布该版本');
      }

      // 从版本元数据获取 input/output schema
      const inputSchemaMeta = (version as any).inputSchemaMeta || [];
      const outputSchemaMeta = (version as any).outputSchemaMeta || [];
      
      // 初始化入参映射（每个子工作流 input 字段一个条目）
      const defaultInputMapping: InputMapping[] = inputSchemaMeta.map((field: any) => ({
        targetField: field.name,
        sourceType: 'literal' as const,
        sourceValue: field.defaultValue || '',
      }));
      
      // 初始化出参映射（每个子工作流 output 字段一个条目）
      const defaultOutputMapping: OutputMapping[] = outputSchemaMeta.map((field: any) => ({
        sourceField: field.name,
        targetType: 'vars' as const,
        targetName: field.name,
      }));
      
      const newConfig: ExecuteConfig = {
        targetProjectId: project.id,
        targetProjectName: project.name,
        targetVersionId: version.id,
        targetVersionNumber: version.versionNumber,
        compiledFilePath: compiledPath || '',
        inputMapping: defaultInputMapping,
        outputMapping: defaultOutputMapping,
        targetInputSchema: inputSchemaMeta,
        targetOutputSchema: outputSchemaMeta,
      };

      updateNodeData(nodeId, {
        executeConfig: newConfig,
      });
    } catch (err) {
      console.error('配置执行节点失败:', err);
      setError(err instanceof Error ? err.message : '配置失败');
    }
  };

  // 处理入参映射变更
  const handleInputMappingChange = (index: number, field: string, value: string) => {
    if (!config?.inputMapping) return;
    const newMapping = [...config.inputMapping];
    newMapping[index] = { ...newMapping[index], [field]: value };
    updateNodeData(nodeId, {
      executeConfig: { ...config, inputMapping: newMapping },
    });
  };

  // 处理出参映射变更
  const handleOutputMappingChange = (index: number, field: string, value: string) => {
    if (!config?.outputMapping) return;
    const newMapping = [...config.outputMapping];
    newMapping[index] = { ...newMapping[index], [field]: value };
    updateNodeData(nodeId, {
      executeConfig: { ...config, outputMapping: newMapping },
    });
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
          {/* 如果配置的项目不在可用列表中，添加一个占位选项 */}
          {config?.targetProjectId &&
           !projectsWithVersions.some(p => p.project.id === config.targetProjectId) && (
            <option key={config.targetProjectId} value={config.targetProjectId}>
              {config.targetProjectName} (不可用)
            </option>
          )}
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
            {/* 如果配置的版本不在可用列表中，添加一个占位选项 */}
            {config?.targetVersionId &&
             !selectedProject.versions.some(v => v.id === config.targetVersionId) && (
              <option key={config.targetVersionId} value={config.targetVersionId}>
                v{config.targetVersionNumber} (不可用)
              </option>
            )}
          </select>
        </div>
      )}
      
      {/* 如果项目不可用但有配置，显示警告 */}
      {config?.targetProjectId &&
       !projectsWithVersions.some(p => p.project.id === config.targetProjectId) && (
        <div className={styles.field}>
          <div className={styles.error}>
            ⚠️ 配置的画布 "{config.targetProjectName}" 不可用（可能已被删除或未发布版本）
          </div>
        </div>
      )}

      {/* 入参映射 */}
      {config?.targetInputSchema && config.targetInputSchema.length > 0 && (
        <div className={styles.field}>
          <label className={styles.label}>入参映射</label>
          <div className={styles.mappingTable}>
            <div className={styles.mappingHeader}>
              <span>子工作流 Input</span>
              <span>来源</span>
              <span>值</span>
            </div>
            {config.targetInputSchema.map((field: any, idx: number) => {
              const mapping = config.inputMapping?.[idx] || {
                targetField: field.name,
                sourceType: 'literal',
                sourceValue: '',
              };
              return (
                <div key={field.name} className={styles.mappingRow}>
                  <span className={styles.mappingFieldName} title={field.description}>
                    {field.name}
                    {field.required && <span className={styles.required}>*</span>}
                  </span>
                  <select
                    className={styles.mappingSelect}
                    value={mapping.sourceType}
                    onChange={(e) => handleInputMappingChange(idx, 'sourceType', e.target.value)}
                  >
                    <option value="literal">字面量</option>
                    <option value="input">input</option>
                    <option value="vars">vars</option>
                  </select>
                  <input
                    className={styles.mappingInput}
                    value={mapping.sourceValue}
                    placeholder={mapping.sourceType === 'literal' ? '值' : '字段名'}
                    onChange={(e) => handleInputMappingChange(idx, 'sourceValue', e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 出参映射 */}
      {config?.targetOutputSchema && config.targetOutputSchema.length > 0 && (
        <div className={styles.field}>
          <label className={styles.label}>出参映射</label>
          <div className={styles.mappingTable}>
            <div className={styles.mappingHeader}>
              <span>子工作流 Output</span>
              <span>目标</span>
              <span>变量名</span>
            </div>
            {config.targetOutputSchema.map((field: any, idx: number) => {
              const mapping = config.outputMapping?.[idx] || {
                sourceField: field.name,
                targetType: 'vars',
                targetName: field.name,
              };
              return (
                <div key={field.name} className={styles.mappingRow}>
                  <span className={styles.mappingFieldName} title={field.description}>
                    {field.name}
                  </span>
                  <select
                    className={styles.mappingSelect}
                    value={mapping.targetType}
                    onChange={(e) => handleOutputMappingChange(idx, 'targetType', e.target.value)}
                  >
                    <option value="vars">vars</option>
                    <option value="output">output</option>
                  </select>
                  <input
                    className={styles.mappingInput}
                    value={mapping.targetName}
                    placeholder="变量名"
                    onChange={(e) => handleOutputMappingChange(idx, 'targetName', e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 配置完成提示 */}
      {config && config.compiledFilePath && (
        <div className={styles.hint}>
          ✓ 已配置：{config.targetProjectName} v{config.targetVersionNumber}
        </div>
      )}
    </div>
  );
}
