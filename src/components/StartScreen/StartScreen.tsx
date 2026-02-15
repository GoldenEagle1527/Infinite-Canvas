import { useEffect, useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useAppStore } from '@/store/useAppStore';
import ProjectSidebar from './ProjectSidebar';
import NewProjectPanel from './NewProjectPanel';
import SettingsDialog from './SettingsDialog';
import styles from './StartScreen.module.css';
import type { AppSettings } from '@/types/project';

export default function StartScreen() {
  const [showSettings, setShowSettings] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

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
    clearError,
  } = useProjectStore();

  const { showCanvas } = useAppStore();

  // 加载项目列表
  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // 错误提示
  useEffect(() => {
    if (error) {
      console.error('StartScreen error:', error);
      clearError();
    }
  }, [error, clearError]);

  const handleCreateProject = useCallback(async (name: string, description: string) => {
    const metadata = await createProject({ name, description });
    if (metadata) {
      const success = await openProject(metadata.id);
      if (success) {
        showCanvas();
      }
    }
  }, [createProject, openProject, showCanvas]);

  const handleProjectSelect = useCallback(async (projectId: string) => {
    setSelectedProjectId(projectId);
    const success = await openProject(projectId);
    if (success) {
      showCanvas();
    }
  }, [openProject, showCanvas]);

  const handleProjectDelete = useCallback(async (projectId: string) => {
    await deleteProject(projectId);
    if (selectedProjectId === projectId) {
      setSelectedProjectId(null);
    }
  }, [deleteProject, selectedProjectId]);

  const handleSaveSettings = useCallback(async (updates: Partial<AppSettings>) => {
    const success = await updateSettings(updates);
    if (success) {
      await loadProjects();
    }
  }, [updateSettings, loadProjects]);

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
      <ProjectSidebar
        projects={projects}
        selectedProjectId={selectedProjectId}
        onProjectSelect={handleProjectSelect}
        onProjectDelete={handleProjectDelete}
      />
      
      <NewProjectPanel
        onCreateProject={handleCreateProject}
        onOpenSettings={() => setShowSettings(true)}
        isCreating={isLoading}
      />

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
