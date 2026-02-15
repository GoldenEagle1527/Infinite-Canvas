import { ipcMain, nativeTheme, BrowserWindow } from 'electron';

export function registerThemeHandlers(mainWindow: BrowserWindow) {
  // 获取当前系统主题
  ipcMain.handle('get-system-theme', () => {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  });

  // 监听系统主题变化并通知渲染进程
  nativeTheme.on('updated', () => {
    const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    mainWindow.webContents.send('theme-changed', theme);
  });
}
