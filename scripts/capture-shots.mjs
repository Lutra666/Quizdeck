// 用 Electron 离屏窗口为 README 截取真实界面截图（多主题）
// 运行： electron scripts/capture-shots.mjs （需先启动 dev-server 于 127.0.0.1:47800）
import { app, BrowserWindow } from 'electron';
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
  await sleep(550);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('saved', name);
}

async function loadWithRetry(win, url) {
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
  await sleep(1400);
}

async function applyUi(win, ui) {
  await win.webContents.executeJavaScript(
    `localStorage.setItem('quizdeck_ui_v1', JSON.stringify(${JSON.stringify(ui)})); location.reload();`
  );
  await sleep(1900);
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
    // 1. 桌面：各主题刷题页
    const palettes = ['qingkong', 'klein', 'obsidian', 'sky', 'mars', 'electric', 'cyan', 'burgundy', 'paper'];
    const w1 = await makeWindow('shot-themes', 1440, 920);
    await loadWithRetry(w1, BASE + '/');
    for (const p of palettes) {
      for (const m of ['light', 'dark']) {
        await applyUi(w1, { palette: p, mode: m, fontScale: 1 });
        await capture(w1, `theme-${p}-${m}.png`);
      }
    }

    // 2. 桌面：宣纸墨韵下各页面
    await applyUi(w1, { palette: 'qingkong', mode: 'light', fontScale: 1 });
    await clickByText(w1, 'aside button', '统计');
    await sleep(600);
    await capture(w1, 'desktop-stats.png');
    await clickByText(w1, 'aside button', '题库');
    await sleep(500);
    await capture(w1, 'desktop-banks.png');
    await clickByText(w1, 'main button', '导入文档');
    await sleep(500);
    await capture(w1, 'desktop-import.png');
    await clickByText(w1, 'aside button', '设置');
    // 等待局域网信息加载完成，并多截一帧确保隐藏窗口完成重绘
    for (let i = 0; i < 20; i++) {
      const ready = await w1.webContents.executeJavaScript(
        `!!document.querySelector('main') && document.querySelector('main').innerText.includes('局域网访问地址')`
      );
      if (ready) break;
      await sleep(300);
    }
    await sleep(500);
    await w1.webContents.capturePage();
    await capture(w1, 'desktop-settings-themes.png');
    w1.destroy();
    await sleep(700);

    // 3. 手机端（局域网远程客户端）
    const net = await fetch(BASE + '/api/network').then((r) => r.json());
    const lan = (net.urls.find((u) => u.recommended) || net.urls[0]).url;
    const w3 = await makeWindow(
      'shot-mobile-' + Date.now(),
      390,
      844,
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    );
    await loadWithRetry(w3, `${lan}?pair=${net.pairingCode}`);
    await sleep(800);
    await applyUi(w3, { palette: 'qingkong', mode: 'light', fontScale: 1 });
    await capture(w3, 'mobile-practice.png');
    await clickByText(w3, 'main button', '答题卡');
    await sleep(500);
    await capture(w3, 'mobile-answersheet.png');
    // 移动端连接中心（已保存设备 + 一键连接）：清掉本机 token 后重新打开首页
    await w3.webContents.executeJavaScript(`(() => { localStorage.removeItem('quizdeck_token_v1'); location.reload(); return true; })()`);
    await sleep(3200);
    await capture(w3, 'mobile-connect-center.png');
    w3.destroy();

    console.log('ALL SHOTS DONE');
  } catch (e) {
    console.error('capture failed', e);
  } finally {
    app.exit(0);
  }
});
