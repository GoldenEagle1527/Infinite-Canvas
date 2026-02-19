import { create } from 'zustand';

export interface Tab {
  id: string;           // 'home' 或 项目ID
  type: 'home' | 'project' | 'dashboard';
  title: string;        // 显示名称
  projectId?: string;   // type='project' 时为项目ID
}

interface TabStore {
  tabs: Tab[];
  activeTabId: string;
  
  /** 打开项目标签页。如果该项目已有标签页则激活它，否则新建 */
  openProjectTab: (projectId: string, title: string) => void;
  
  /** 打开仪表盘标签页。单例模式，如已存在则激活 */
  openDashboardTab: () => void;
  
  /** 关闭标签页。不允许关闭 home 标签。关闭后自动激活相邻标签 */
  closeTab: (tabId: string) => void;
  
  /** 激活指定标签页 */
  setActiveTab: (tabId: string) => void;
  
  /** 更新标签页标题 */
  updateTabTitle: (tabId: string, title: string) => void;
}

export const useTabStore = create<TabStore>((set, get) => ({
  tabs: [{ id: 'home', type: 'home', title: '主页' }],
  activeTabId: 'home',
  
  openProjectTab: (projectId, title) => {
    const { tabs } = get();
    // 检查是否已存在该项目的标签页
    const existingTab = tabs.find(t => t.type === 'project' && t.projectId === projectId);
    if (existingTab) {
      // 已存在，直接激活
      set({ activeTabId: existingTab.id });
      return;
    }
    // 新建标签页
    const newTab: Tab = {
      id: `project-${projectId}`,
      type: 'project',
      title,
      projectId,
    };
    set({ tabs: [...tabs, newTab], activeTabId: newTab.id });
  },
  
  openDashboardTab: () => {
    const { tabs } = get();
    // 检查是否已存在仪表盘标签页
    const existingTab = tabs.find(t => t.type === 'dashboard');
    if (existingTab) {
      // 已存在，直接激活
      set({ activeTabId: existingTab.id });
      return;
    }
    // 新建仪表盘标签页
    const newTab: Tab = {
      id: 'dashboard',
      type: 'dashboard',
      title: '仪表盘',
    };
    set({ tabs: [...tabs, newTab], activeTabId: newTab.id });
  },
  
  closeTab: (tabId) => {
    if (tabId === 'home') return; // 不允许关闭主页
    const { tabs, activeTabId } = get();
    const tabIndex = tabs.findIndex(t => t.id === tabId);
    if (tabIndex === -1) return;
    
    const newTabs = tabs.filter(t => t.id !== tabId);
    
    // 如果关闭的是当前活跃标签，激活相邻标签
    let newActiveTabId = activeTabId;
    if (activeTabId === tabId) {
      // 优先激活右边的，否则激活左边的
      if (tabIndex < newTabs.length) {
        newActiveTabId = newTabs[tabIndex].id;
      } else {
        newActiveTabId = newTabs[newTabs.length - 1].id;
      }
    }
    
    set({ tabs: newTabs, activeTabId: newActiveTabId });
  },
  
  setActiveTab: (tabId) => {
    set({ activeTabId: tabId });
  },
  
  updateTabTitle: (tabId, title) => {
    set(state => ({
      tabs: state.tabs.map(tab => 
        tab.id === tabId ? { ...tab, title } : tab
      ),
    }));
  },
}));
