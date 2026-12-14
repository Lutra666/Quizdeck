// 用 Electron 离屏窗口为 README 截取真实界面截图
// 运行： electron scripts/capture-shots.mjs （需先启动 dev-server 于 127.0.0.1:47800）
import { app, BrowserWindow, nativeTheme } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:47800';
const OUT = path.resolve('docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('window-all-closed', () => {
  /* 截图脚本中阻止“关闭全部窗口即退出” */ 
});

async function makeWindow(partition, width, height, ua) {
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    useContentSize: true,
    webPreferences: { partition, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false },
  });
  if (ua) win.webContents.setUserAgent(ua);
  return win;
}

async function capture(win, name) {
  await sleep(600);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('saved', name);
}

async function loadAndPrep(win, url, ui) {
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    try {
      await win.loadURL(url);
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      await sleep(600);
    }
  }
  if (lastErr) throw lastErr;
  await sleep(1500);
  if (ui) {
    await win.webContents.executeJavaScript(
      `localStorage.setItem('quizdeck_ui_v1', JSON.stringify(${JSON.stringify(ui)})); location.reload();`
    );
    await sleep(2000);
  }
}

async function clickByText(win, sel, text) {
  await win.webContents.executeJavaScript(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(sel)})];
    const el = els.find(e => e.textContent.includes(${JSON.stringify(text)}));
    if (el) el.click();
    return !!el;
  })()`);
  await sleep(700);
}

app.whenReady().then(async () => {
  try {
    // 1. 桌面 · 深色刷题页
    const w1 = await makeWindow('shot-d1', 1440, 920);
    await loadAndPrep(w1, BASE + '/', { theme: 'dark', fontScale: 1 });
    await capture(w1, 'desktop-practice-dark.png');

    // 2. 桌面 · 统计页
    await clickByText(w1, 'aside button', '统计');
    await sleep(600);
    await capture(w1, 'desktop-stats.png');
    w1.destroy();
    await sleep(800);

    // 3. 桌面 · 浅色刷题页
    const w2 = await makeWindow('shot-d2', 1440, 920);
    await sleep(300);
    await loadAndPrep(w2, BASE + '/', { theme: 'light', fontScale: 1 });
    await capture(w2, 'desktop-practice-light.png');

    // 4. 桌面 · 题库页 → 导入页
    await clickByText(w2, 'aside button', '题库');
    await capture(w2, 'desktop-banks.png');
    await clickByText(w2, 'main button', '导入文档');
    await sleep(500);
    await capture(w2, 'desktop-import.png');
    w2.destroy();
    await sleep(800);

    // 5. 手机端（局域网远程客户端）· 刷题页与答题卡
    const net = await fetch(BASE + '/api/network').then((r) => r.json());
    const lan = (net.urls.find((u) => u.recommended) || net.urls[0]).url;
    const w3 = await makeWindow(
      'shot-m1',
      390,
      844,
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    );
    await w3.loadURL(`${lan}?pair=${net.pairingCode}`);
    await sleep(2200);
    await w3.webContents.executeJavaScript(`localStorage.setItem('quizdeck_ui_v1', JSON.stringify({theme:'dark', fontScale:1})); location.reload();`);
    await sleep(2200);
    await capture(w3, 'mobile-practice.png');
    await clickByText(w3, 'main button', '答题卡');
    await sleep(500);
    await capture(w3, 'mobile-answersheet.png');
    w3.destroy();

    console.log('ALL SHOTS DONE');
  } catch (e) {
    console.error('capture failed', e);
  } finally {
    app.exit(0);
  }
});
