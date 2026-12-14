import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkApkUpdate,
  clearPendingApk,
  downloadApkUpdate,
  installApkUpdate,
  isApkUpdaterAvailable,
  loadPendingApk,
  savePendingApk,
} from '../src/lib/apkUpdate';
import type { ApkUpdaterBridge } from '../src/lib/apkUpdate';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

interface SetupOpts {
  shellVersion?: string;
  apkUpdater?: ApkUpdaterBridge;
  pluginAvailable?: boolean;
  withLiveUpdate?: boolean;
}

function setupNative(opts: SetupOpts = {}) {
  const { shellVersion = '1.8.0', apkUpdater, pluginAvailable = false, withLiveUpdate = true } = opts;
  const bridge: Record<string, unknown> = {};
  if (withLiveUpdate) {
    bridge.liveUpdate = {
      ready: async () => ({ currentBundleId: null }),
      getCurrentBundle: async () => ({ bundleId: null }),
      getBlockedBundles: async () => ({ bundleIds: [] }),
      getDownloadedBundles: async () => ({ bundleIds: [] }),
      getVersionName: async () => ({ versionName: shellVersion }),
      downloadBundle: async () => undefined,
      setNextBundle: async () => undefined,
      deleteBundle: async () => undefined,
      reload: async () => undefined,
    };
  }
  if (apkUpdater) bridge.apkUpdater = apkUpdater;
  (globalThis as { window?: unknown }).window = {
    Capacitor: {
      isNativePlatform: () => true,
      isPluginAvailable: (name: string) => pluginAvailable && name === 'ApkUpdater',
    },
    __quizdeckBridge: bridge,
  };
}

function fakeUpdater(over: Partial<ApkUpdaterBridge> = {}): ApkUpdaterBridge & {
  downloaded: { url: string; fileName: string; sha256?: string }[];
  installed: string[];
} {
  const downloaded: { url: string; fileName: string; sha256?: string }[] = [];
  const installed: string[] = [];
  return {
    downloaded,
    installed,
    download: vi.fn(async (o: { url: string; fileName: string; sha256?: string }) => {
      downloaded.push(o);
      return { path: `C:\\cache\\updates\\${o.fileName}`, size: 16449235, sha256: 'f'.repeat(64) };
    }),
    install: vi.fn(async (o: { path: string }) => {
      installed.push(o.path);
      return { started: true, needPermission: false };
    }),
    ...over,
  };
}

function infoFetch(info: Record<string, unknown>, status = 200): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(info), { status })) as unknown as typeof fetch;
}

const INFO = {
  available: true,
  version: '1.9.0',
  size: 16449235,
  sha256: 'a'.repeat(64),
  filename: 'QuizDeck-Android-v1.9.0.apk',
};

describe('APK 自更新：能力检测与待安装记录', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
    vi.unstubAllGlobals();
  });
  beforeEach(() => mem.clear());

  it('浏览器/桌面端与旧壳（无 ApkUpdater 插件）不可用', () => {
    expect(isApkUpdaterAvailable()).toBe(false);
    setupNative({ pluginAvailable: false });
    expect(isApkUpdaterAvailable()).toBe(false);
    setupNative({ pluginAvailable: true });
    expect(isApkUpdaterAvailable()).toBe(true);
    setupNative({ apkUpdater: fakeUpdater() });
    expect(isApkUpdaterAvailable()).toBe(true);
  });

  it('待安装记录读写与损坏数据容错', () => {
    expect(loadPendingApk()).toBeNull();
    savePendingApk({ version: '1.9.0', path: 'C:\\x\\a.apk', size: 10, downloadedAt: 1 });
    expect(loadPendingApk()).toMatchObject({ version: '1.9.0', path: 'C:\\x\\a.apk' });
    clearPendingApk();
    expect(loadPendingApk()).toBeNull();
    mem.set('quizdeck_apk_update_v1', '{bad');
    expect(loadPendingApk()).toBeNull();
    mem.set('quizdeck_apk_update_v1', JSON.stringify({ version: '1.9.0' }));
    expect(loadPendingApk()).toBeNull();
  });
});

describe('APK 自更新：检查 / 下载 / 安装', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    mem.clear();
    mem.set('quizdeck_api_base_v1', 'http://10.0.0.2:47800');
    mem.set('quizdeck_token_v1', 'tok en');
  });

  it('无插件或未连接主机 → unsupported', async () => {
    expect((await checkApkUpdate()).status).toBe('unsupported');
    setupNative({}); // 无 apkUpdater
    expect((await checkApkUpdate()).status).toBe('unsupported');
    setupNative({ apkUpdater: fakeUpdater() });
    mem.delete('quizdeck_token_v1');
    expect((await checkApkUpdate()).status).toBe('unsupported');
  });

  it('主机版本更新 → available；同版本/更旧 → up-to-date', async () => {
    setupNative({ shellVersion: '1.8.0', apkUpdater: fakeUpdater() });
    vi.stubGlobal('fetch', infoFetch(INFO));
    const r = await checkApkUpdate();
    expect(r).toEqual({
      status: 'available',
      version: '1.9.0',
      shellVersion: '1.8.0',
      size: INFO.size,
      sha256: INFO.sha256,
      filename: INFO.filename,
    });

    setupNative({ shellVersion: '1.9.0', apkUpdater: fakeUpdater() });
    vi.stubGlobal('fetch', infoFetch(INFO));
    const r2 = await checkApkUpdate();
    expect(r2.status).toBe('up-to-date');
    expect(r2.version).toBe('1.9.0');
    expect(r2.shellVersion).toBe('1.9.0');

    // 主机旧于 App（降级不处理）
    setupNative({ shellVersion: '1.10.0', apkUpdater: fakeUpdater() });
    vi.stubGlobal('fetch', infoFetch(INFO));
    expect((await checkApkUpdate()).status).toBe('up-to-date');
  });

  it('已是最新时清理旧版本遗留的待安装记录', async () => {
    savePendingApk({ version: '1.9.0', path: 'C:\\x\\old.apk', downloadedAt: 1 });
    setupNative({ shellVersion: '1.9.0', apkUpdater: fakeUpdater() });
    vi.stubGlobal('fetch', infoFetch(INFO));
    expect((await checkApkUpdate()).status).toBe('up-to-date');
    expect(loadPendingApk()).toBeNull();

    // 待安装版本比当前壳新时不清理
    savePendingApk({ version: '2.0.0', path: 'C:\\x\\new.apk', downloadedAt: 1 });
    expect((await checkApkUpdate()).status).toBe('up-to-date');
    expect(loadPendingApk()?.version).toBe('2.0.0');
  });

  it('主机未内置安装包 / 接口异常', async () => {
    setupNative({ shellVersion: '1.8.0', apkUpdater: fakeUpdater() });
    vi.stubGlobal('fetch', infoFetch({ available: false, version: '1.9.0' }));
    expect((await checkApkUpdate()).status).toBe('unavailable');

    vi.stubGlobal('fetch', infoFetch({ message: 'boom' }, 500));
    const r = await checkApkUpdate();
    expect(r.status).toBe('error');
    expect(r.message).toContain('500');

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('network down'))) as unknown as typeof fetch);
    const r2 = await checkApkUpdate();
    expect(r2.status).toBe('error');
    expect(r2.message).toContain('network down');
  });

  it('下载：走带 token 的主机 APK 地址并校验 sha256，成功后记住待安装', async () => {
    const up = fakeUpdater();
    setupNative({ apkUpdater: up });
    const d = await downloadApkUpdate({ version: '1.9.0', filename: INFO.filename, sha256: INFO.sha256 });
    expect(d.ok).toBe(true);
    expect(up.downloaded[0]).toEqual({
      url: 'http://10.0.0.2:47800/api/app/apk?token=tok%20en',
      fileName: 'QuizDeck-Android-v1.9.0.apk',
      sha256: INFO.sha256,
    });
    expect(d.pending?.version).toBe('1.9.0');
    expect(loadPendingApk()).toMatchObject({ version: '1.9.0', path: d.pending?.path });

    // 下载失败（校验失败等）不记录待安装
    const bad = fakeUpdater({
      download: vi.fn(async () => {
        throw new Error('下载安装包失败：安装包校验失败（SHA-256 不一致）');
      }),
    });
    setupNative({ apkUpdater: bad });
    const d2 = await downloadApkUpdate({ version: '2.0.0' });
    expect(d2.ok).toBe(false);
    expect(d2.message).toContain('SHA-256');
  });

  it('安装：首次未授权 → needPermission；已授权 → 启动安装；失败清理待安装记录', async () => {
    const installMock = vi.fn(async () => ({ started: false, needPermission: true }));
    const up = fakeUpdater({ install: installMock });
    setupNative({ apkUpdater: up });
    savePendingApk({ version: '1.9.0', path: 'C:\\cache\\a.apk', downloadedAt: 1 });
    const r1 = await installApkUpdate();
    expect(r1).toEqual({ ok: true, needPermission: true });
    expect(installMock).toHaveBeenCalledWith({ path: 'C:\\cache\\a.apk' });
    expect(loadPendingApk()).not.toBeNull();

    const up2 = fakeUpdater();
    setupNative({ apkUpdater: up2 });
    const r2 = await installApkUpdate();
    expect(r2).toEqual({ ok: true, needPermission: false });

    const up3 = fakeUpdater({
      install: vi.fn(async () => {
        throw new Error('安装包不存在，请重新下载');
      }),
    });
    setupNative({ apkUpdater: up3 });
    const r3 = await installApkUpdate();
    expect(r3.ok).toBe(false);
    expect(r3.message).toContain('安装包不存在');
    expect(loadPendingApk()).toBeNull();
  });
});
