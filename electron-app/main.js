const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fssync = require('fs');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 780,
    minHeight: 600,
    title: 'Sortierplatz',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

async function chooseDirectoryFallback() {
  const documents = app.getPath('documents');
  const fallback = path.join(documents, 'Sortierplatz');
  await fs.mkdir(fallback, { recursive: true });
  return fallback;
}

ipcMain.handle('folder:choose', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Zielordner auswählen',
    buttonLabel: 'Ordner verwenden',
    properties: ['openDirectory', 'createDirectory']
  });

  if (result.canceled) {
    const fallback = await chooseDirectoryFallback();
    return { canceled: true, fallback, reason: 'Abgebrochen – neuer Ordner wurde erstellt' };
  }

  return { canceled: false, selected: result.filePaths[0] };
});

async function listFolders(rootPath) {
  const folders = [{ path: rootPath, name: path.basename(rootPath), relative: '' }];

  async function scan(directory, relative = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      const childRelative = relative ? `${relative}${path.sep}${name}` : name;
      folders.push({
        path: path.join(directory, name),
        name,
        relative: childRelative
      });
      await scan(path.join(directory, name), childRelative);
    }
  }

  await scan(rootPath);
  return folders;
}

ipcMain.handle('folders:list', async (_event, rootPath) => {
  if (!rootPath) return [];
  return listFolders(rootPath);
});

ipcMain.handle('folders:create', async (_event, parentPath, name) => {
  const safeName = name.replace(/[<>:"/\\|?*]/g, '_').trim();
  if (!safeName) throw new Error('Bitte einen gültigen Ordnernamen eingeben.');
  const target = path.join(parentPath, safeName);
  await fs.mkdir(target, { recursive: false });
  return target;
});

function makeUniqueDestination(directory, filename) {
  const extension = path.extname(filename);
  const base = path.basename(filename, extension);
  let candidate = path.join(directory, filename);
  let index = 1;

  while (fssync.existsSync(candidate)) {
    candidate = path.join(directory, `${base} (${index})${extension}`);
    index += 1;
  }
  return candidate;
}

ipcMain.handle('files:save', async (_event, { sourcePaths, destination, relativePaths }) => {
  await fs.mkdir(destination, { recursive: true });
  const saved = [];
  const failures = [];

  for (let index = 0; index < sourcePaths.length; index += 1) {
    try {
      const source = sourcePaths[index];
      let relative = relativePaths[index] || path.basename(source);
      relative = relative.replace(/^[/\\]+/, '').replace(/^\.\.(?:[/\\]|$)/g, '');

      const targetDirectory = path.join(destination, path.dirname(relative));
      await fs.mkdir(targetDirectory, { recursive: true });

      const target = makeUniqueDestination(targetDirectory, path.basename(relative));
      await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      saved.push(target);
    } catch (error) {
      failures.push({ source: sourcePaths[index], error: error.message });
    }
  }

  return { saved, failures };
});

ipcMain.handle('files:move', async (_event, { sourcePaths, destination }) => {
  await fs.mkdir(destination, { recursive: true });
  const moved = [];
  const failures = [];

  for (const source of sourcePaths) {
    try {
      const target = makeUniqueDestination(destination, path.basename(source));
      await fs.rename(source, target);
      moved.push(target);
    } catch (error) {
      failures.push({ source, error: error.message });
    }
  }
  return { moved, failures };
});

ipcMain.handle('files:open-folder', async (_event, target) => {
  await shell.openPath(target);
});
