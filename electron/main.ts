import { app, BrowserWindow, Tray, Menu, nativeImage, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { startServer } from './server/app';

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;
let serverHandle: { port: number; close: () => Promise<void> } | null = null;
const isSmoke = process.argv.includes('--smoke');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    const dataDir = app.getPath('userData');
    const rendererDir = path.join(__dirname, '..', 'dist', 'renderer');
    const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
    try {
      serverHandle = await startServer({
        dataDir,
        rendererDir,
        port: Number(process.env.QUIZDECK_PORT || 47800),
      });
    } catch (e) {
      dialog.showErrorBox('QuizDeck 启动失败', `本地服务启动失败：${e instanceof Error ? e.message : String(e)}`);
      app.exit(1);
      return;
    }
    console.log(`[quizdeck] server listening on http://127.0.0.1:${serverHandle.port}`);
    console.log(`[quizdeck] data dir: ${dataDir}`);
    console.log(`[quizdeck] renderer dir: ${rendererDir} exists=${fs.existsSync(path.join(rendererDir, 'index.html'))}`);

    if (isSmoke) {
      setTimeout(async () => {
        console.log('[quizdeck] smoke check: port=' + serverHandle!.port + ', window=' + (win ? 'created' : 'skipped'));
        quitting = true;
        try {
          await serverHandle!.close();
        } catch {
          /* ignore */
        }
        app.exit(0);
      }, 2000);
    }

    createWindow(iconPath, rendererDir);
    createTray(iconPath);
  });

  app.on('before-quit', () => {
    quitting = true;
    if (serverHandle) {
      try {
        serverHandle.close();
      } catch {
        /* ignore */
      }
    }
  });

  app.on('window-all-closed', () => {
    // 常驻托盘，不退出
  });

  app.on('activate', () => {
    if (win) win.show();
  });
}

function createWindow(iconPath: string, rendererDir: string) {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: 'QuizDeck · 刷题舱',
    backgroundColor: '#f4f5fb',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win?.show());
  win.loadURL(`http://127.0.0.1:${serverHandle!.port}/`);
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.hide();
      showTrayHint();
    }
  });
  win.on('closed', () => {
    win = null;
  });
  if (isSmoke) {
    win.webContents.on('did-finish-load', () => console.log('[quizdeck] smoke: renderer did-finish-load OK'));
    win.webContents.on('did-fail-load', (_e, code, desc) => console.error('[quizdeck] did-fail-load', code, desc));
  }
}

function showTrayHint() {
  if (trayHintShown || !tray) return;
  trayHintShown = true;
  try {
    tray.displayBalloon({
      title: 'QuizDeck 仍在后台运行',
      content: `手机可通过局域网访问本机（端口 ${serverHandle?.port}）。右键托盘图标可退出程序。`,
      iconType: 'info',
    });
  } catch {
    /* ignore */
  }
}

function createTray(iconPath: string) {
  try {
    let img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) return;
    img = img.resize({ width: 18, height: 18 });
    tray = new Tray(img);
    tray.setToolTip('QuizDeck 刷题舱 · 局域网服务运行中');
    const menu = Menu.buildFromTemplate([
      {
        label: '打开主界面',
        click: () => {
          win?.show();
          win?.focus();
        },
      },
      { label: `局域网服务端口：${serverHandle?.port ?? '-'}`, enabled: false },
      { type: 'separator' },
      {
        label: '退出 QuizDeck',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on('double-click', () => {
      win?.show();
      win?.focus();
    });
    tray.on('click', () => {
      if (win) {
        if (win.isVisible() && win.isFocused()) {
          /* keep */
        } else {
          win.show();
          win.focus();
        }
      }
    });
  } catch (e) {
    console.error('[quizdeck] tray init failed', e);
  }
}
