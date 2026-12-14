import { app, BrowserWindow, Tray, Menu, nativeImage, dialog } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { autoUpdater } from 'electron-updater';
import path from 'node:path';
import fs from 'node:fs';
import { startServer } from './server/app';

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;
let serverHandle: { port: number; close: () => Promise<void> } | null = null;
const isSmoke = process.argv.includes('--smoke');

// 可选：用独立数据目录运行（本地测试/多实例调试），需在单实例锁之前设置
if (process.env.QUIZDECK_DATA_DIR) {
  try {
    app.setPath('userData', process.env.QUIZDECK_DATA_DIR);
  } catch {
    /* ignore */
  }
}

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
    // 随桌面端内置的安卓安装包（手机 App 内自更新从这里下载）
    const apkPath =
      process.env.QUIZDECK_APK_PATH ||
      (app.isPackaged ? path.join(process.resourcesPath, 'quizdeck-android.apk') : path.join(__dirname, '..', 'build', 'quizdeck-android.apk'));
    try {
      serverHandle = await startServer({
        dataDir,
        rendererDir,
        apkPath,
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
    console.log(`[quizdeck] android apk: ${apkPath} exists=${fs.existsSync(apkPath)}`);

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
    setupAutoUpdater();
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
    refreshTrayMenu();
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

function refreshTrayMenu() {
  if (!tray) return;
  const items: MenuItemConstructorOptions[] = [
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
      label: pendingUpdateVersion ? `重启并安装 v${pendingUpdateVersion}` : '检查更新',
      click: () => {
        if (pendingUpdateVersion) void promptInstallUpdate();
        else void checkForUpdates(true);
      },
    },
    { type: 'separator' },
    {
      label: '退出 QuizDeck',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

/* ---------- 桌面端自动更新（electron-updater，走 GitHub Releases） ---------- */

let updateState: 'idle' | 'checking' | 'downloading' | 'downloaded' = 'idle';
let manualUpdateCheck = false;
let pendingUpdateVersion = '';

function notifyTray(title: string, content: string) {
  try {
    if (tray) {
      tray.displayBalloon({ title, content, iconType: 'info' });
      return;
    }
  } catch {
    /* ignore */
  }
  try {
    void dialog.showMessageBox({ type: 'info', title, message: title, detail: content });
  } catch {
    /* ignore */
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged || isSmoke) return;
  try {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      updateState = 'checking';
    });
    autoUpdater.on('update-available', (info) => {
      updateState = 'downloading';
      console.log(`[quizdeck] update available: v${info.version}`);
      notifyTray(`发现新版本 v${info.version}`, '正在后台下载更新，下载完成后会提示重启安装。');
    });
    autoUpdater.on('update-not-available', (info) => {
      updateState = 'idle';
      console.log(`[quizdeck] update not available (current v${app.getVersion()}, latest v${info?.version || '-'})`);
      if (manualUpdateCheck) {
        manualUpdateCheck = false;
        notifyTray('已是最新版本', `当前版本 v${app.getVersion()} 已是最新${info?.version ? `（最新 v${info.version}）` : ''}。`);
      }
    });
    autoUpdater.on('download-progress', (p) => {
      updateState = 'downloading';
      if (tray) tray.setToolTip(`QuizDeck 刷题舱 · 正在下载更新 ${Math.round(p.percent)}%`);
    });
    autoUpdater.on('update-downloaded', (info) => {
      updateState = 'downloaded';
      pendingUpdateVersion = info.version;
      console.log(`[quizdeck] update downloaded: v${info.version}`);
      refreshTrayMenu();
      if (tray) tray.setToolTip(`QuizDeck 刷题舱 · 新版本 v${info.version} 已就绪（托盘菜单可重启安装）`);
      void promptInstallUpdate();
    });
    autoUpdater.on('error', (err) => {
      updateState = 'idle';
      console.error('[quizdeck] auto-updater error:', err?.message || err);
      if (manualUpdateCheck) {
        manualUpdateCheck = false;
        notifyTray('检查更新失败', '无法连接更新服务器（GitHub Releases），请检查网络后重试。');
      }
    });

    const rawDelay = Number(process.env.QUIZDECK_UPDATE_DELAY || 8000);
    const delay = Number.isFinite(rawDelay) && rawDelay >= 0 ? rawDelay : 8000;
    setTimeout(() => {
      void checkForUpdates(false);
    }, delay);
    setInterval(
      () => {
        void checkForUpdates(false);
      },
      6 * 60 * 60 * 1000
    );
  } catch (e) {
    console.error('[quizdeck] auto-updater init failed', e);
  }
}

async function promptInstallUpdate() {
  if (!pendingUpdateVersion) return;
  try {
    const opts = {
      type: 'info' as const,
      title: '发现新版本',
      message: `新版本 v${pendingUpdateVersion} 已下载完成`,
      detail: '是否立即重启并安装？选择「稍后」将在退出 QuizDeck 时自动安装（也可从托盘菜单重启安装）。',
      buttons: ['立即重启安装', '稍后'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    if (r.response === 0) installUpdateNow();
  } catch {
    /* ignore */
  }
}

function installUpdateNow() {
  quitting = true;
  try {
    void serverHandle?.close();
  } catch {
    /* ignore */
  }
  setTimeout(() => {
    try {
      autoUpdater.quitAndInstall();
    } catch (e) {
      console.error('[quizdeck] quitAndInstall failed', e);
      quitting = false;
    }
  }, 200);
}

async function checkForUpdates(manual: boolean) {
  if (!app.isPackaged) {
    if (manual) {
      void dialog.showMessageBox({ type: 'info', title: '检查更新', message: '开发模式不支持在线更新', detail: '在线更新仅在安装版中生效。' });
    }
    return;
  }
  if (updateState === 'downloaded' && pendingUpdateVersion) {
    void promptInstallUpdate();
    return;
  }
  if (updateState === 'downloading') {
    if (manual) notifyTray('正在下载更新', '新版本正在后台下载，请稍候…');
    return;
  }
  manualUpdateCheck = manual;
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    console.error('[quizdeck] checkForUpdates failed:', (e as Error)?.message || e);
    if (manual) {
      manualUpdateCheck = false;
      notifyTray('检查更新失败', '无法连接更新服务器（GitHub Releases），请检查网络后重试。');
    }
  }
}
