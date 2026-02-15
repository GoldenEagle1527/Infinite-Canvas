import { create } from 'zustand';
import type { ThemeMode } from '@/types';

interface ThemeStore {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  initFromSystem: () => Promise<void>;
}

export const useThemeStore = create<ThemeStore>((set) => ({
  mode: 'light',

  setMode: (mode) => {
    document.documentElement.setAttribute('data-theme', mode);
    set({ mode });
  },

  toggleMode: () => {
    set((state) => {
      const newMode: ThemeMode = state.mode === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', newMode);
      return { mode: newMode };
    });
  },

  initFromSystem: async () => {
    let detectedMode: ThemeMode = 'light';

    try {
      if (window.electronAPI?.getSystemTheme) {
        // Electron 环境
        detectedMode = await window.electronAPI.getSystemTheme();
      } else if (window.matchMedia) {
        // 浏览器环境
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        detectedMode = isDark ? 'dark' : 'light';
      }
    } catch {
      // 获取失败时使用默认值 light
    }

    document.documentElement.setAttribute('data-theme', detectedMode);
    set({ mode: detectedMode });
  },
}));
