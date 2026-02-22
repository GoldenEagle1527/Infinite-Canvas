import { app, BrowserWindow, nativeTheme, Menu, ipcMain } from "electron";
import path from "path";
import os from "os";
import fs from "fs";
import { registerFileHandlers } from "./ipc/fileHandlers";
import { registerThemeHandlers } from "./ipc/themeHandlers";
import { registerProjectHandlers } from "./ipc/projectHandlers";
import { registerExecutionHandlers } from "./ipc/executionHandlers";
import { registerDashboardHandlers } from "./ipc/dashboardHandlers";
import { ViteDevServer } from "./utils/viteServer";
import { initDatabase, closeDatabase, migrateFromFiles } from "./db/database";
import { loadSettings } from "./utils/projectManager";
import { startApiServer, stopApiServer, getApiPort } from "./api/apiServer";
import {
  initExecutionRecordStore,
} from "./api/executionRecordStore";
import { cleanupOldRecords } from "./db/executionRepository";

const isDev = !app.isPackaged;
const viteServer = new ViteDevServer();

/**
 * 初始化数据库（在应用就绪后调用）
 */
async function initializeDatabaseWithMigration(): Promise<void> {
  try {
    const settings = await loadSettings();
    const projectsDir = settings.projectsDirectory;

    // 初始化数据库，返回是否是首次创建
    const isFirstTime = initDatabase(projectsDir);

    // 如果是首次创建数据库，执行文件迁移
    if (isFirstTime) {
      console.log("First time database creation, starting file migration...");
      await migrateFromFiles(projectsDir);
    }

    // 初始化执行记录存储
    initExecutionRecordStore(projectsDir);
  } catch (error) {
    console.error("Failed to initialize database:", error);
  }
}

async function createWindow() {
  const isMac = process.platform === "darwin";

  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    ...(!isMac ? { autoHideMenuBar: true } : {}),
    ...(isMac ? { titleBarStyle: "hiddenInset" } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 隐藏菜单栏
  Menu.setApplicationMenu(null);

  // 注册获取本机 IP 的 IPC handler
  ipcMain.handle("system:get-local-ip", () => {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]!) {
        // 跳过内部（loopback）和非 IPv4 地址
        if (iface.family === "IPv4" && !iface.internal) {
          return iface.address;
        }
      }
    }
    return "localhost";
  });

  // 注册 IPC 处理器
  registerFileHandlers();
  registerThemeHandlers(mainWindow);
  registerProjectHandlers();
  registerExecutionHandlers(mainWindow);
  registerDashboardHandlers();

  // 获取 API 服务器端口（供前端 WebSocket 连接使用）
  ipcMain.handle("system:get-api-port", () => {
    return getApiPort();
  });

  // 加载页面
  if (isDev) {
    try {
      // 检测 Vite 开发服务器实际使用的端口
      console.log("正在检测 Vite 开发服务器端口...");
      const vitePort = await viteServer.start();
      console.log(`检测到 Vite 开发服务器运行在端口: ${vitePort}`);

      mainWindow.loadURL(`http://localhost:${vitePort}`);
      //mainWindow.webContents.openDevTools();
    } catch (error) {
      console.error("无法检测 Vite 开发服务器端口:", error);
      console.log("尝试使用默认端口 5173...");
      mainWindow.loadURL("http://localhost:5173");
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, "../../dist/index.html"));
  }

  // 页面加载完成后发送初始主题
  mainWindow.webContents.on("did-finish-load", () => {
    const theme = nativeTheme.shouldUseDarkColors ? "dark" : "light";
    mainWindow.webContents.send("theme-changed", theme);
  });
}

app.whenReady().then(async () => {
  // 初始化数据库
  await initializeDatabaseWithMigration();

  // 启动 HTTP API 服务器
  try {
    const settings = await loadSettings();
    const apiPort = settings.apiPort || 3000;
    if (settings.apiEnabled !== false) {
      await startApiServer(apiPort);
    }
  } catch (error) {
    console.error("Failed to start API server:", error);
    // API 服务器启动失败不阻止应用启动
  }

  // 异步清理过期执行记录（不阻塞启动）
  (async () => {
    try {
      const result = cleanupOldRecords(30);
      if (result.deletedCount > 0) {
        console.log(
          `[Cleanup] Deleted ${result.deletedCount} expired execution records`,
        );
        // 清理对应的日志文件
        for (const logPath of result.logPaths) {
          try {
            if (fs.existsSync(logPath)) {
              fs.unlinkSync(logPath);
            }
          } catch {
            /* ignore */
          }
        }
        // 删除过期的数据库文件
        for (const dbPath of result.deletedDbFiles) {
          try {
            if (fs.existsSync(dbPath)) {
              fs.unlinkSync(dbPath);
              console.log(`[Cleanup] Deleted expired database file: ${dbPath}`);
            }
          } catch {
            /* ignore */
          }
        }
        // 清理空的日期目录
        const settings = await loadSettings();
        const logRoot = path.join(settings.projectsDirectory, ".api-logs");
        if (fs.existsSync(logRoot)) {
          const dirs = fs.readdirSync(logRoot, { withFileTypes: true });
          for (const dir of dirs) {
            if (dir.isDirectory()) {
              const dirPath = path.join(logRoot, dir.name);
              const files = fs.readdirSync(dirPath);
              if (files.length === 0) {
                fs.rmSync(dirPath);
              }
            }
          }
        }
      }
    } catch (error) {
      console.error("[Cleanup] Failed to cleanup old records:", error);
    }
  })();

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

/**
 * 优雅关闭：确保数据库执行检查点后关闭
 */
const gracefulShutdown = async () => {
  console.log("Performing graceful shutdown...");
  try {
    await stopApiServer();
  } catch (error) {
    console.error("Failed to stop API server:", error);
  }
  closeDatabase();
};

// 应用退出前关闭数据库连接（含 WAL 检查点）
app.on("before-quit", gracefulShutdown);

// 处理 SIGTERM 信号（通常由进程管理器发送）
process.on("SIGTERM", () => {
  gracefulShutdown();
  app.quit();
});

// 处理 SIGINT 信号（Ctrl+C）
process.on("SIGINT", () => {
  gracefulShutdown();
  app.quit();
});

// 处理未捕获的异常，防止应用崩溃时跳过数据库关闭
process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  gracefulShutdown();
  process.exit(1);
});
