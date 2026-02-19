import { useEffect, useState, useCallback, useMemo } from "react";
import { useProjectStore } from "@/store/useProjectStore";
import { useTabStore } from "@/store/useTabStore";
import TopNavBar from "./TopNavBar";
import FilterBar from "./FilterBar";
import CreateProjectCard from "./CreateProjectCard";
import CreateProjectDialog from "./CreateProjectDialog";
import ProjectCard from "./ProjectCard";
import SettingsDialog from "./SettingsDialog";
import styles from "./StartScreen.module.css";
import type { AppSettings } from "@/types/project";

export default function StartScreen() {
  const [showSettings, setShowSettings] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const {
    projects,
    settings,
    isLoading,
    error,
    loadProjects,
    createProject,
    openProject,
    deleteProject,
    updateSettings,
    updateProjectMetadata,
    clearError,
  } = useProjectStore();

  // 加载项目列表
  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // 错误提示
  useEffect(() => {
    if (error) {
      console.error("StartScreen error:", error);
      clearError();
    }
  }, [error, clearError]);

  // 收集所有标签
  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    projects.forEach((p) => {
      p.tags?.forEach((t) => tagSet.add(t));
    });
    return Array.from(tagSet).sort();
  }, [projects]);

  // 双重过滤（搜索 + 标签）
  const filteredProjects = useMemo(() => {
    let result = projects;

    // 搜索过滤
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          p.description.toLowerCase().includes(query),
      );
    }

    // 标签过滤（交集：项目必须包含所有选中标签）
    if (selectedTags.length > 0) {
      result = result.filter((p) =>
        selectedTags.every((tag) => p.tags?.includes(tag)),
      );
    }

    return result;
  }, [projects, searchQuery, selectedTags]);

  const handleCreateProject = useCallback(
    async (name: string, description: string) => {
      const metadata = await createProject({ name, description });
      if (metadata) {
        const success = await openProject(metadata.id);
        if (success) {
          setShowCreateDialog(false);
          useTabStore.getState().openProjectTab(metadata.id, name);
        }
      }
    },
    [createProject, openProject],
  );

  const handleProjectSelect = useCallback(
    async (projectId: string) => {
      setSelectedProjectId(projectId);
      const success = await openProject(projectId);
      if (success) {
        const project = projects.find((p) => p.id === projectId);
        useTabStore
          .getState()
          .openProjectTab(projectId, project?.name || "未命名项目");
      }
    },
    [openProject, projects],
  );

  const handleProjectDelete = useCallback(
    async (projectId: string) => {
      await deleteProject(projectId);
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
      }
      useTabStore.getState().closeTab(`project-${projectId}`);
    },
    [deleteProject, selectedProjectId],
  );

  const handleUpdateTags = useCallback(
    async (projectId: string, tags: string[]) => {
      await updateProjectMetadata(projectId, { tags });
    },
    [updateProjectMetadata],
  );

  const handleSaveSettings = useCallback(
    async (updates: Partial<AppSettings>) => {
      const success = await updateSettings(updates);
      if (success) {
        await loadProjects();
      }
    },
    [updateSettings, loadProjects],
  );

  if (isLoading && projects.length === 0) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
        <p>加载中...</p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <TopNavBar onOpenSettings={() => setShowSettings(true)} />
      <FilterBar
        projectCount={filteredProjects.length}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        allTags={allTags}
        selectedTags={selectedTags}
        onSelectedTagsChange={setSelectedTags}
      />
      <div className={styles.gridContainer}>
        <div className={styles.grid}>
          <CreateProjectCard onClick={() => setShowCreateDialog(true)} />
          {filteredProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              isSelected={project.id === selectedProjectId}
              onClick={() => handleProjectSelect(project.id)}
              onDelete={() => handleProjectDelete(project.id)}
              onUpdateTags={(tags) => handleUpdateTags(project.id, tags)}
            />
          ))}
        </div>
      </div>
      {showCreateDialog && (
        <CreateProjectDialog
          onCreateProject={handleCreateProject}
          onClose={() => setShowCreateDialog(false)}
          isCreating={isLoading}
        />
      )}
      {showSettings && settings && (
        <SettingsDialog
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}
    </div>
  );
}
