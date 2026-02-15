import { useState, useMemo } from 'react';
import ProjectCard from './ProjectCard';
import styles from './ProjectSidebar.module.css';
import type { ProjectMetadata } from '@/types/project';

interface ProjectSidebarProps {
  projects: ProjectMetadata[];
  selectedProjectId: string | null;
  onProjectSelect: (projectId: string) => void;
  onProjectDelete: (projectId: string) => void;
}

export default function ProjectSidebar({
  projects,
  selectedProjectId,
  onProjectSelect,
  onProjectDelete,
}: ProjectSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredProjects = useMemo(() => {
    if (!searchQuery.trim()) return projects;
    
    const query = searchQuery.toLowerCase();
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.description.toLowerCase().includes(query)
    );
  }, [projects, searchQuery]);

  return (
    <div className={styles.sidebar}>
      <div className={styles.header}>
        <h2 className={styles.title}>历史项目</h2>
        <div className={styles.count}>{projects.length}</div>
      </div>

      <div className={styles.search}>
        <input
          type="text"
          placeholder="搜索项目..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className={styles.searchInput}
        />
      </div>

      <div className={styles.list}>
        {filteredProjects.length === 0 ? (
          <div className={styles.empty}>
            {searchQuery ? '未找到匹配的项目' : '还没有项目，创建一个吧！'}
          </div>
        ) : (
          filteredProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              isSelected={project.id === selectedProjectId}
              onClick={() => onProjectSelect(project.id)}
              onDelete={() => onProjectDelete(project.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}
