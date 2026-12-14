import { registerPlugin } from '@capacitor/core';
import { getApiBase, getToken } from '../api';
import { isNativeApp } from './platform';
import { compareVersions, getShellVersion } from './liveUpdate';

/** 原生 ApkUpdater 插件（android/app/src/main/java/com/quizdeck/app/ApkUpdaterPlugin.java） */
export interface ApkUpdaterBridge {
  download(options: { url: string; fileName: string; sha256?: string }): Promise<{ path: string; size?: number; sha256?: string }>;
  install(options: { path: string }): Promise<{ started: boolean; needPermission?: boolean }>;
}

const NativeApkUpdater = registerPlugin('ApkUpdater') as unknown as ApkUpdaterBridge;

export interface ApkInfo {
  available: boolean;
  version: string;
  size?: number;
  sha256?: string;
  filename?: string;
}

export type ApkUpdateStatus = 'unsupported' | 'up-to-date' | 'available' | 'unavailable' | 'error';

export interface ApkUpdateCheck {
  status: ApkUpdateStatus;
  version?: string;
  shellVersion?: string;
  size?: number;
  sha256?: string;
  filename?: string;
  message?: string;
}

export interface PendingApkUpdate {
  version: string;
  path: string;
  size?: number;
  downloadedAt: number;
}

const PENDING_KEY = 'quizdeck_apk_update_v1';

interface BridgeWindow {
  __quizdeckBridge?: {
    apkUpdater?: ApkUpdaterBridge;
  };
}

export function isApkUpdaterAvailable(): boolean {
  if (!isNativeApp()) return false;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.apkUpdater;
    if (injected && typeof injected.download === 'function') return true;
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    return !!(cap && typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('ApkUpdater'));
  } catch {
    return false;
  }
}

function getUpdaterBridge(): ApkUpdaterBridge | null {
  if (!isApkUpdaterAvailable()) return null;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.apkUpdater;
    if (injected) return injected;
  } catch {
    /* ignore */
  }
  return NativeApkUpdater;
}

export function loadPendingApk(): PendingApkUpdate | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingApkUpdate;
    if (!p || typeof p.path !== 'string' || !p.path || typeof p.version !== 'string' || !p.version) return null;
    return p;
  } catch {
    return null;
  }
}

export function savePendingApk(p: PendingApkUpdate): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function clearPendingApk(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

export function pendingApkSizeMb(size?: number): string {
  if (!size || size <= 0) return '';
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * 检查电脑主机是否提供比当前 App 壳更新的安装包：
 * 主机 /api/app/apk/info 返回主机同版本内置 APK 的 { available, version, size, sha256, filename }。
 */
export async function checkApkUpdate(): Promise<ApkUpdateCheck> {
  const bridge = getUpdaterBridge();
  if (!bridge) return { status: 'unsupported' };
  const base = getApiBase();
  const token = getToken();
  if (!base || !token) return { status: 'unsupported' };
  const shellVersion = await getShellVersion();
  let info: ApkInfo;
  try {
    const res = await fetch(`${base}/api/app/apk/info`, { headers: token ? { 'X-Device-Token': token } : {} });
    if (!res.ok) return { status: 'error', message: `主机返回 ${res.status}`, shellVersion };
    info = (await res.json()) as ApkInfo;
  } catch (e) {
    return { status: 'error', message: (e as Error)?.message || '无法连接电脑主机', shellVersion };
  }
  if (!info?.available) {
    return { status: 'unavailable', version: info?.version, shellVersion, message: '电脑主机未内置安装包' };
  }
  if (shellVersion && compareVersions(info.version, shellVersion) <= 0) {
    // 已是最新：清理旧版本残留的已下载安装包记录
    const pending = loadPendingApk();
    if (pending && compareVersions(pending.version, shellVersion) <= 0) clearPendingApk();
    return { status: 'up-to-date', version: info.version, shellVersion };
  }
  return {
    status: 'available',
    version: info.version,
    shellVersion,
    size: info.size,
    sha256: info.sha256,
    filename: info.filename,
  };
}

/** 从电脑主机下载新版 APK（原生插件后台下载并校验 SHA-256） */
export async function downloadApkUpdate(info: { version: string; filename?: string; sha256?: string }): Promise<{ ok: boolean; pending?: PendingApkUpdate; message?: string }> {
  const bridge = getUpdaterBridge();
  if (!bridge) return { ok: false, message: '当前 App 版本不支持应用内更新，请手动安装新版 APK' };
  const base = getApiBase();
  const token = getToken();
  if (!base || !token) return { ok: false, message: '未连接电脑主机' };
  const fileName = info.filename || `QuizDeck-Android-v${info.version}.apk`;
  try {
    const res = await bridge.download({
      url: `${base}/api/app/apk?token=${encodeURIComponent(token)}`,
      fileName,
      sha256: info.sha256,
    });
    const pending: PendingApkUpdate = { version: info.version, path: res.path, size: res.size, downloadedAt: Date.now() };
    savePendingApk(pending);
    return { ok: true, pending };
  } catch (e) {
    return { ok: false, message: (e as Error)?.message || '下载安装包失败' };
  }
}

/** 调起系统安装界面；首次安装未知来源应用会先跳到系统授权页（needPermission=true） */
export async function installApkUpdate(pending?: PendingApkUpdate | null): Promise<{ ok: boolean; needPermission?: boolean; message?: string }> {
  const bridge = getUpdaterBridge();
  if (!bridge) return { ok: false, message: '当前 App 版本不支持应用内更新，请手动安装新版 APK' };
  const p = pending || loadPendingApk();
  if (!p?.path) return { ok: false, message: '没有已下载的安装包' };
  try {
    const res = await bridge.install({ path: p.path });
    if (res?.needPermission) return { ok: true, needPermission: true };
    return { ok: true, needPermission: false };
  } catch (e) {
    // 安装包可能已被系统清理（缓存失效）：清除记录，下次重新下载
    clearPendingApk();
    return { ok: false, message: (e as Error)?.message || '无法启动安装' };
  }
}
