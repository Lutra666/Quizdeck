import { LiveUpdate } from '@capawesome/capacitor-live-update';
import { getApiBase, getToken } from '../api';
import { isNativeApp } from './platform';

/** Capawesome LiveUpdate 插件的最小接口（便于单测注入假实现） */
export interface LiveUpdateBridge {
  ready(): Promise<{ currentBundleId?: string | null; previousBundleId?: string | null; rollback?: boolean }>;
  getCurrentBundle(): Promise<{ bundleId?: string | null }>;
  getBlockedBundles(): Promise<{ bundleIds: string[] }>;
  getDownloadedBundles(): Promise<{ bundleIds: string[] }>;
  getVersionName(): Promise<{ versionName: string }>;
  downloadBundle(options: { url: string; bundleId: string; checksum: string }): Promise<void>;
  setNextBundle(options: { bundleId: string }): Promise<void>;
  deleteBundle(options: { bundleId: string }): Promise<void>;
  reload(): Promise<void>;
}

export interface BundleManifest {
  version: string;
  bundleId: string;
  checksum: string;
  size?: number;
  minShell?: string;
}

export type LiveUpdateStatus = 'unsupported' | 'up-to-date' | 'updated' | 'blocked' | 'need-shell' | 'error';

export interface LiveUpdateResult {
  status: LiveUpdateStatus;
  message?: string;
  version?: string;
  bundleId?: string;
  shellVersion?: string;
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a || '')
    .replace(/^v/i, '')
    .split('.')
    .map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '')
    .replace(/^v/i, '')
    .split('.')
    .map((x) => parseInt(x, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** 原生壳版本是否满足前端包要求的最低壳版本 */
export function isShellCompatible(shellVersion: string, minShell: string): boolean {
  if (!minShell) return true;
  return compareVersions(shellVersion, minShell) >= 0;
}

interface BridgeWindow {
  __quizdeckBridge?: { liveUpdate?: LiveUpdateBridge };
}

function getBridge(): LiveUpdateBridge | null {
  if (!isNativeApp()) return null;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.liveUpdate;
    if (injected) return injected;
  } catch {
    /* ignore */
  }
  return LiveUpdate as unknown as LiveUpdateBridge;
}

/** 当前原生壳（APK）版本名，如 1.9.0；浏览器/桌面端或失败时返回空串 */
export async function getShellVersion(): Promise<string> {
  if (!isNativeApp()) return '';
  const bridge = getBridge();
  if (!bridge) return '';
  try {
    return (await bridge.getVersionName()).versionName || '';
  } catch {
    return '';
  }
}

export interface RunLiveUpdateDeps {
  bridge: LiveUpdateBridge;
  base: string;
  token: string;
  fetchFn?: typeof fetch;
  onUpdated?: (r: LiveUpdateResult) => void;
  reloadDelayMs?: number;
}

/**
 * 从电脑主机同步最新前端包：
 * 主机 /api/app/bundle 返回 { version, bundleId, checksum(sha256 hex), minShell }；
 * 若与当前运行的 bundle 不同 → 下载 zip（校验 sha256）→ setNextBundle → reload。
 */
export async function runLiveUpdate(deps: RunLiveUpdateDeps): Promise<LiveUpdateResult> {
  const { bridge, base, token } = deps;
  const fetchFn = deps.fetchFn || fetch;
  const shellVersion = await bridge
    .getVersionName()
    .then((r) => r.versionName || '')
    .catch(() => '');

  const res = await fetchFn(`${base}/api/app/bundle`, { headers: token ? { 'X-Device-Token': token } : {} });
  if (!res.ok) {
    let msg = `主机返回 ${res.status}`;
    try {
      const d = (await res.json()) as { message?: string };
      if (d?.message) msg = d.message;
    } catch {
      /* ignore */
    }
    return { status: 'error', message: msg, shellVersion };
  }
  const manifest = (await res.json()) as BundleManifest;
  if (!manifest?.bundleId || !manifest?.checksum) {
    return { status: 'error', message: '主机返回的更新包信息无效', shellVersion };
  }

  const current = (await bridge.getCurrentBundle().catch(() => ({ bundleId: null }))).bundleId || null;
  if (current === manifest.bundleId) {
    return { status: 'up-to-date', version: manifest.version, bundleId: manifest.bundleId, shellVersion };
  }

  const blocked = (await bridge.getBlockedBundles().catch(() => ({ bundleIds: [] as string[] }))).bundleIds || [];
  if (blocked.includes(manifest.bundleId)) {
    return { status: 'blocked', version: manifest.version, bundleId: manifest.bundleId, shellVersion };
  }

  if (manifest.minShell && shellVersion && !isShellCompatible(shellVersion, manifest.minShell)) {
    return { status: 'need-shell', version: manifest.version, bundleId: manifest.bundleId, shellVersion };
  }

  const downloaded = (await bridge.getDownloadedBundles().catch(() => ({ bundleIds: [] as string[] }))).bundleIds || [];
  if (!downloaded.includes(manifest.bundleId)) {
    const url = `${base}/api/app/bundle.zip?token=${encodeURIComponent(token)}`;
    try {
      await bridge.downloadBundle({ url, bundleId: manifest.bundleId, checksum: manifest.checksum });
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const code = String(err?.code || '');
      const msg = String(err?.message || e || '');
      if (code !== 'BUNDLE_ALREADY_EXISTS' && !/already exist/i.test(msg)) throw e;
    }
  }

  await bridge.setNextBundle({ bundleId: manifest.bundleId });
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('quizdeck_live_updated_v1', manifest.version);
  } catch {
    /* ignore */
  }
  const result: LiveUpdateResult = { status: 'updated', version: manifest.version, bundleId: manifest.bundleId, shellVersion };
  deps.onUpdated?.(result);
  if (deps.reloadDelayMs && deps.reloadDelayMs > 0) {
    await new Promise((r) => setTimeout(r, deps.reloadDelayMs));
  }
  await bridge.reload();
  return result;
}

let inFlight: Promise<LiveUpdateResult> | null = null;

export interface CheckLiveUpdateOptions {
  manual?: boolean;
  onUpdated?: (r: LiveUpdateResult) => void;
}

/** APK 原生壳内检查并应用主机的前端热更新；浏览器/桌面端直接返回 unsupported */
export async function checkLiveUpdate(opts: CheckLiveUpdateOptions = {}): Promise<LiveUpdateResult> {
  if (!isNativeApp()) return { status: 'unsupported' };
  const bridge = getBridge();
  if (!bridge) return { status: 'unsupported' };
  const base = getApiBase();
  const token = getToken();
  if (!base || !token) return { status: 'unsupported' };
  if (inFlight) return inFlight;
  const run = (async (): Promise<LiveUpdateResult> => {
    try {
      return await runLiveUpdate({
        bridge,
        base,
        token,
        onUpdated: opts.onUpdated,
        reloadDelayMs: opts.manual ? 700 : 0,
      });
    } catch (e) {
      return { status: 'error', message: (e as Error)?.message || String(e) };
    }
  })();
  inFlight = run;
  try {
    return await run;
  } finally {
    inFlight = null;
  }
}

/** 启动/连接成功后静默检查热更新（失败只记日志，不影响使用） */
export async function autoCheckLiveUpdate(): Promise<void> {
  const r = await checkLiveUpdate();
  if (r.status === 'error' || r.status === 'blocked' || r.status === 'need-shell') {
    console.warn('[quizdeck] live-update skipped:', r.status, r.message || r.bundleId || '');
  }
}

/** 通知插件本次界面已正常启动（配合 readyTimeout 自动回滚坏包），并清理旧的前端包 */
export async function markAppReady(): Promise<void> {
  if (!isNativeApp()) return;
  const bridge = getBridge();
  if (!bridge) return;
  try {
    const r = await bridge.ready();
    if (r?.rollback) console.warn('[quizdeck] live-update rolled back to default bundle');
    if (r?.currentBundleId) {
      try {
        const dl = (await bridge.getDownloadedBundles()).bundleIds || [];
        for (const id of dl) {
          if (id !== r.currentBundleId) {
            await bridge.deleteBundle({ bundleId: id }).catch(() => undefined);
          }
        }
      } catch {
        /* ignore */
      }
    }
  } catch (e) {
    console.warn('[quizdeck] live-update ready() failed', e);
  }
}
