import { ipcMain, dialog } from 'electron';
import * as fs from 'fs/promises';

export function registerFileHandlers() {
  // 保存流程文件
  ipcMain.handle('save-flow', async (_event, data: string) => {
    const { filePath } = await dialog.showSaveDialog({
      title: '保存流程',
      defaultPath: 'untitled.icflow',
      filters: [{ name: 'Infinite Canvas Flow', extensions: ['icflow'] }],
    });
    if (filePath) {
      await fs.writeFile(filePath, data, 'utf-8');
      return filePath;
    }
    return null;
  });

  // 加载流程文件
  ipcMain.handle('load-flow', async () => {
    const { filePaths } = await dialog.showOpenDialog({
      title: '打开流程',
      filters: [{ name: 'Infinite Canvas Flow', extensions: ['icflow'] }],
      properties: ['openFile'],
    });
    if (filePaths.length > 0) {
      const content = await fs.readFile(filePaths[0], 'utf-8');
      return content;
    }
    return null;
  });
}
