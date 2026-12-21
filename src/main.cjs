const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { DownloadManager } = require('./download-manager.cjs');

let mainWindow;
let manager;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1160,
    height: 800,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#f5f7fb',
    title: 'AnyFile Downloads',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
}

app.whenReady().then(() => {
  manager = new DownloadManager((job) => {
    mainWindow?.webContents.send('downloads:changed', job);
  }, app.getPath('downloads'));

  ipcMain.handle('downloads:list', () => manager.list());
  ipcMain.handle('downloads:add', (_event, url, directory) => manager.add(url, directory));
  ipcMain.handle('downloads:pause', (_event, id) => manager.pause(id));
  ipcMain.handle('downloads:resume', (_event, id) => manager.resume(id));
  ipcMain.handle('downloads:cancel', (_event, id) => manager.cancel(id));
  ipcMain.handle('downloads:remove', (_event, id) => manager.remove(id));
  ipcMain.handle('downloads:choose-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory']
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle('downloads:show-file', async (_event, id) => {
    const filePath = manager.completedPath(id);
    if (!filePath) throw new Error('This download is not complete.');
    shell.showItemInFolder(filePath);
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
