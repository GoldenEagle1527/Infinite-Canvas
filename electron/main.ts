import { app, BrowserWindow, nativeTheme, Menu } from 'electron';
import path from 'path';
import { registerFileHandlers } from './ipc/fileHandlers';
import { registerThemeHandlers } from './ipc/themeHandlers';
import { registerProjectHandlers } from './ipc/projectHandlers';
import { registerExecutionHandlers } from './ipc/executionHandlers';
import { ViteDevServer } from './utils/viteServer';

const isDev = !app.isPackaged;
const viteServer = new ViteDevServer();

async function createWindow() {
  const isMac = process.platform === 'darwin';

  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    ...(!isMac ? { autoHideMenuBar: true } : {}),
    ...(isMac ? { titleBarStyle: 'hiddenInset' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 隐藏菜单栏
  Menu.setApplicationMenu(null);

  // 注册 IPC 处理器
  registerFileHandlers();
  registerThemeHandlers(mainWindow);
  registerProjectHandlers();
  registerExecutionHandlers(mainWindow);

  // 加载页面
  if (isDev) {
    try {
      // 检测 Vite 开发服务器实际使用的端口
      console.log('正在检测 Vite 开发服务器端口...');
      const vitePort = await viteServer.start();
      console.log(`检测到 Vite 开发服务器运行在端口: ${vitePort}`);
      
      mainWindow.loadURL(`http://localhost:${vitePort}`);
      // mainWindow.webContents.openDevTools();
    } catch (error) {
      console.error('无法检测 Vite 开发服务器端口:', error);
      console.log('尝试使用默认端口 5173...');
      mainWindow.loadURL('http://localhost:5173');
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  // 页面加载完成后发送初始主题
  mainWindow.webContents.on('did-finish-load', () => {
    const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    mainWindow.webContents.send('theme-changed', theme);
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
