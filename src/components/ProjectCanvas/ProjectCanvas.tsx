import { useEffect } from 'react';
import { ReactFlowProvider } from 'reactflow';
import { ProjectStoreProvider, useProjectStores } from '@/store/ProjectStoreContext';
import { useKeyboard } from '@/hooks/useKeyboard';
import { useAutoSave } from '@/hooks/useAutoSave';
import Canvas from '@/components/Canvas/Canvas';
import SettingsPanel from '@/components/SettingsPanel/SettingsPanel';
import IOPanel from '@/components/IOPanel/IOPanel';
import VarsCapsuleBar from '@/components/VarsCapsuleBar/VarsCapsuleBar';
import FloatingMenu from '@/components/FloatingMenu/FloatingMenu';
import styles from './ProjectCanvas.module.css';

interface ProjectCanvasProps {
  projectId: string;
}

export default function ProjectCanvas({ projectId }: ProjectCanvasProps) {
  return (
    <ProjectStoreProvider projectId={projectId}>
      <ProjectCanvasInner projectId={projectId} />
    </ProjectStoreProvider>
  );
}

/**
 * 内部组件，在 ProjectStoreProvider 内部，可以使用项目级 hooks
 */
function ProjectCanvasInner({ projectId }: { projectId: string }) {
  const { flowStore, historyStore } = useProjectStores();
  
  // 加载项目数据
  useEffect(() => {
    const loadProjectData = async () => {
      console.log('[ProjectCanvas] 开始加载项目:', projectId);
      
      if (!window.electronAPI?.openProject) {
        console.error('[ProjectCanvas] electronAPI.openProject 不可用');
        return;
      }
      
      try {
        console.log('[ProjectCanvas] 调用 openProject...');
        const jsContent = await window.electronAPI.openProject(projectId);
        console.log('[ProjectCanvas] openProject 返回:', jsContent ? `${jsContent.length} 字符` : 'null');
        
        if (jsContent) {
          console.log('[ProjectCanvas] 调用 loadFromJsFile...');
          // 使用 loadFromJsFile 加载 JS 文件内容
          flowStore.getState().loadFromJsFile(jsContent);
          historyStore.getState().clearHistory();
          console.log('[ProjectCanvas] 加载完成');
        } else {
          console.warn('[ProjectCanvas] jsContent 为空');
        }
      } catch (error) {
        console.error('[ProjectCanvas] 加载项目数据失败:', error);
      }
    };
    
    void loadProjectData();
  }, [projectId, flowStore, historyStore]);
  
  // 这些 hooks 现在会从 ProjectStoreContext 获取 store
  useKeyboard();
  useAutoSave(projectId); // 传递 projectId 确保保存到正确的项目
  
  return (
    <ReactFlowProvider>
      <div className={styles.projectCanvas}>
        <IOPanel />
        <div className={styles.canvasArea}>
          <div className={styles.canvasContent}>
            <VarsCapsuleBar />
            <Canvas />
            <FloatingMenu />
          </div>
        </div>
        <SettingsPanel />
      </div>
    </ReactFlowProvider>
  );
}
