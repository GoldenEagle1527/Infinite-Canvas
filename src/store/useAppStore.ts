import { create } from 'zustand';

type AppView = 'start' | 'canvas';

interface AppStore {
  /** 当前视图 */
  currentView: AppView;
  
  /** 切换到开始界面 */
  showStartScreen: () => void;
  
  /** 切换到画布界面 */
  showCanvas: () => void;
}

export const useAppStore = create<AppStore>((set) => ({
  currentView: 'start',
  
  showStartScreen: () => set({ currentView: 'start' }),
  
  showCanvas: () => set({ currentView: 'canvas' }),
}));
