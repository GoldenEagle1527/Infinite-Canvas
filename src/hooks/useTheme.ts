import { useEffect } from 'react';
import { useThemeStore } from '@/store/useThemeStore';
import type { ThemeMode } from '@/types';

/**
 * 主题 Hook
 * - 初始化时从系统获取主题
 * - 监听 electronAPI.onThemeChanged 或 matchMedia 变化
 * - 更新 ThemeStore 和 DOM data-theme 属性
 */
export function useTheme() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const toggleMode = useThemeStore((s) => s.toggleMode);
  const initFromSystem = useThemeStore((s) => s.initFromSystem);

  useEffect(() => {
    // 初始化主题
    void initFromSystem();

    // 监听主题变化
    if (window.electronAPI?.onThemeChanged) {
      // Electron 环境：监听系统主题变化
      window.electronAPI.onThemeChanged((theme: ThemeMode) => {
        setMode(theme);
      });
    } else if (window.matchMedia) {
      // 浏览器环境：监听 prefers-color-scheme 变化
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        setMode(e.matches ? 'dark' : 'light');
      };
      mediaQuery.addEventListener('change', handler);
      return () => {
        mediaQuery.removeEventListener('change', handler);
      };
    }
  }, [initFromSystem, setMode]);

  return { mode, toggleMode };
}
