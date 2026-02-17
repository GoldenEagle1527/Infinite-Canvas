import { useEffect } from 'react';
import { ReactFlowProvider } from 'reactflow';
import { ProjectStoreProvider, useProjectStores } from '@/store/ProjectStoreContext';
import { useProjectStore } from '@/store/useProjectStore';
import { useKeyboard } from '@/hooks/useKeyboard';
import { useAutoSave } from '@/hooks/useAutoSave';
import { deserializeFlow } from '@/utils/serialization';
import Canvas from '@/components/Canvas/Canvas';
import SettingsPanel from '@/components/SettingsPanel/SettingsPanel';
import FloatingMenu from '@/components/FloatingMenu/FloatingMenu';
import styles from './ProjectCanvas.module.css';

interface ProjectCanvasProps {
  projectId: string;
}

export default function ProjectCanvas({ projectId }: ProjectCanvasProps) {
  return (
    <ProjectStoreProvider projectId={projectId}>
      <ProjectCanvasInner />
    </ProjectStoreProvider>
  );
}

/**
 * 内部组件，在 ProjectStoreProvider 内部，可以使用项目级 hooks
 */
function ProjectCanvasInner() {
  const { flowStore, historyStore, paramsCacheStore } = useProjectStores();
  
  // 加载项目数据
  useEffect(() => {
    const loadProjectData = async () => {
      const currentProject = useProjectStore.getState().currentProject;
      if (!currentProject || !window.electronAPI?.openProject) return;
      
      try {
        const projectData = await window.electronAPI.openProject(currentProject.id);
        if (projectData) {
          const doc = deserializeFlow(projectData);
          flowStore.getState().setFlow(doc.nodes, doc.edges, doc.environmentVariables);
          historyStore.getState().clearHistory();
          
          // 加载参数缓存
          if (window.electronAPI?.readParamsCache) {
            try {
              const cacheJson = await window.electronAPI.readParamsCache(currentProject.id);
              if (cacheJson) {
                paramsCacheStore.getState().loadFromJson(cacheJson);
              } else {
                paramsCacheStore.getState().clearCache();
              }
            } catch (error) {
              console.warn('Failed to load params cache:', error);
              paramsCacheStore.getState().clearCache();
            }
          }
        }
      } catch (error) {
        console.error('Failed to load project data:', error);
      }
    };
    
    void loadProjectData();
  }, []); // 只在挂载时加载一次
  
  // 这些 hooks 现在会从 ProjectStoreContext 获取 store
  useKeyboard();
  useAutoSave();
  
  return (
    <ReactFlowProvider>
      <div className={styles.projectCanvas}>
        <div className={styles.canvasArea}>
          <Canvas />
          <FloatingMenu />
        </div>
        <SettingsPanel />
      </div>
    </ReactFlowProvider>
  );
}
