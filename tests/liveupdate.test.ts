import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkLiveUpdate,
  compareVersions,
  isShellCompatible,
  markAppReady,
  runLiveUpdate,
} from '../src/lib/liveUpdate';
import type { BundleManifest, LiveUpdateBridge, LiveUpdateResult } from '../src/lib/liveUpdate';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

interface FakeBridge extends LiveUpdateBridge {
  calls: string[];
  deleted: string[];
  downloaded: { url: string; bundleId: string; checksum: string }[];
  next: string | null;
}

function makeBridge(over: Partial<FakeBridge> = {}): FakeBridge {
  const calls: string[] = [];
  const deleted: string[] = [];
  const downloaded: { url: string; bundleId: string; checksum: string }[] = [];
  const bridge: FakeBridge = {
    calls,
    deleted,
    downloaded,
    next: null,
    ready: vi.fn(async () => {
      calls.push('ready');
      return { currentBundleId: 'b2', previousBundleId: null, rollback: false };
    }),
    getCurrentBundle: vi.fn(async () => {
      calls.push('getCurrentBundle');
      return { bundleId: null };
    }),
    getBlockedBundles: vi.fn(async () => {
      calls.push('getBlockedBundles');
      return { bundleIds: [] as string[] };
    }),
    getDownloadedBundles: vi.fn(async () => {
      calls.push('getDownloadedBundles');
      return { bundleIds: [] as string[] };
    }),
    getVersionName: vi.fn(async () => {
      calls.push('getVersionName');
      return { versionName: '1.7.0' };
    }),
    downloadBundle: vi.fn(async (o: { url: string; bundleId: string; checksum: string }) => {
      calls.push('downloadBundle');
      downloaded.push(o);
    }),
    setNextBundle: vi.fn(async (o: { bundleId: string }) => {
      calls.push(`setNextBundle:${o.bundleId}`);
      bridge.next = o.bundleId;
    }),
    deleteBundle: vi.fn(async (o: { bundleId: string }) => {
      calls.push(`deleteBundle:${o.bundleId}`);
      deleted.push(o.bundleId);
    }),
    reload: vi.fn(async () => {
      calls.push('reload');
    }),
    ...over,
  };
  return bridge;
}

const MANIFEST: BundleManifest = {
  version: '1.7.1',
  bundleId: '1.7.1-abcdef0123',
  checksum: 'a'.repeat(64),
  size: 12345,
  minShell: '1.7.0',
};

function okFetch(manifest: BundleManifest | Record<string, unknown> = MANIFEST, status = 200): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(manifest), { status })) as unknown as typeof fetch;
}

describe('热更新版本比较', () => {
  it('compareVersions 按三段式比较', () => {
    expect(compareVersions('1.7.0', '1.7.0')).toBe(0);
    expect(compareVersions('1.7.1', '1.7.0')).toBe(1);
    expect(compareVersions('1.6.9', '1.7.0')).toBe(-1);
    expect(compareVersions('v1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.7', '1.7.0')).toBe(0);
  });

  it('isShellCompatible 判断壳版本是否满足前端包要求', () => {
    expect(isShellCompatible('1.7.0', '1.7.0')).toBe(true);
    expect(isShellCompatible('1.8.0', '1.7.0')).toBe(true);
    expect(isShellCompatible('1.6.0', '1.7.0')).toBe(false);
    expect(isShellCompatible('1.6.0', '')).toBe(true);
  });
});

describe('runLiveUpdate：APK 从主机同步前端包', () => {
  it('当前 bundle 已是最新 → up-to-date，不下载不刷新', async () => {
    const bridge = makeBridge({ getCurrentBundle: vi.fn(async () => ({ bundleId: MANIFEST.bundleId })) });
    const r = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 'tok', fetchFn: okFetch() });
    expect(r.status).toBe('up-to-date');
    expect(r.version).toBe('1.7.1');
    expect(bridge.downloadBundle).not.toHaveBeenCalled();
    expect(bridge.reload).not.toHaveBeenCalled();
  });

  it('发现新包：按 sha256 下载 → 设为 next → reload', async () => {
    const bridge = makeBridge();
    const seen: LiveUpdateResult[] = [];
    const r = await runLiveUpdate({
      bridge,
      base: 'http://10.0.0.2:47800',
      token: 'tok en',
      fetchFn: okFetch(),
      onUpdated: (x) => seen.push(x),
    });
    expect(r.status).toBe('updated');
    expect(bridge.downloadBundle).toHaveBeenCalledWith({
      url: 'http://10.0.0.2:47800/api/app/bundle.zip?token=tok%20en',
      bundleId: MANIFEST.bundleId,
      checksum: MANIFEST.checksum,
    });
    expect(bridge.next).toBe(MANIFEST.bundleId);
    expect(bridge.calls.slice(-2)).toEqual([`setNextBundle:${MANIFEST.bundleId}`, 'reload']);
    expect(seen).toHaveLength(1);
    expect(seen[0].status).toBe('updated');
  });

  it('已被下载过的新包不重复下载，仍切换并刷新', async () => {
    const bridge = makeBridge({ getDownloadedBundles: vi.fn(async () => ({ bundleIds: [MANIFEST.bundleId] })) });
    const r = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 't', fetchFn: okFetch() });
    expect(r.status).toBe('updated');
    expect(bridge.downloadBundle).not.toHaveBeenCalled();
    expect(bridge.reload).toHaveBeenCalled();
  });

  it('下载报 BUNDLE_ALREADY_EXISTS 时继续应用', async () => {
    const bridge = makeBridge({
      downloadBundle: vi.fn(async () => {
        const e = new Error('bundle already exists') as Error & { code?: string };
        e.code = 'BUNDLE_ALREADY_EXISTS';
        throw e;
      }),
    });
    const r = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 't', fetchFn: okFetch() });
    expect(r.status).toBe('updated');
    expect(bridge.reload).toHaveBeenCalled();
  });

  it('曾被回滚拉黑的包跳过（blocked）', async () => {
    const bridge = makeBridge({ getBlockedBundles: vi.fn(async () => ({ bundleIds: [MANIFEST.bundleId] })) });
    const r = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 't', fetchFn: okFetch() });
    expect(r.status).toBe('blocked');
    expect(bridge.downloadBundle).not.toHaveBeenCalled();
    expect(bridge.reload).not.toHaveBeenCalled();
  });

  it('壳版本低于 minShell → need-shell，不应用', async () => {
    const bridge = makeBridge({ getVersionName: vi.fn(async () => ({ versionName: '1.6.0' })) });
    const r = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 't', fetchFn: okFetch() });
    expect(r.status).toBe('need-shell');
    expect(r.shellVersion).toBe('1.6.0');
    expect(bridge.downloadBundle).not.toHaveBeenCalled();
  });

  it('主机接口不可用或未提供 bundle → error', async () => {
    const bridge = makeBridge();
    const r1 = await runLiveUpdate({
      bridge,
      base: 'http://10.0.0.2:47800',
      token: 't',
      fetchFn: okFetch({ message: '主机未找到前端构建产物' }, 503),
    });
    expect(r1.status).toBe('error');
    expect(r1.message).toContain('前端构建产物');
    const r2 = await runLiveUpdate({ bridge, base: 'http://10.0.0.2:47800', token: 't', fetchFn: okFetch({}) });
    expect(r2.status).toBe('error');
  });
});

describe('checkLiveUpdate / markAppReady 原生壳入口', () => {
  beforeEach(() => {
    mem.clear();
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
    vi.unstubAllGlobals();
  });

  function setupWindow(bridge: LiveUpdateBridge) {
    (globalThis as { window?: unknown }).window = {
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { liveUpdate: bridge },
    };
  }

  it('非原生环境（浏览器/桌面端）直接返回 unsupported', async () => {
    const r = await checkLiveUpdate();
    expect(r.status).toBe('unsupported');
  });

  it('原生环境未连接主机（无 base/token）返回 unsupported', async () => {
    setupWindow(makeBridge());
    const r = await checkLiveUpdate();
    expect(r.status).toBe('unsupported');
  });

  it('原生环境端到端：按主机清单下载并切换，失败返回 error', async () => {
    mem.set('quizdeck_api_base_v1', 'http://10.0.0.2:47800');
    mem.set('quizdeck_token_v1', 'devtoken');
    const bridge = makeBridge();
    setupWindow(bridge);
    vi.stubGlobal('fetch', okFetch());
    const r = await checkLiveUpdate({ manual: true });
    expect(r.status).toBe('updated');
    expect(bridge.reload).toHaveBeenCalled();
    expect(bridge.downloaded[0].url).toBe('http://10.0.0.2:47800/api/app/bundle.zip?token=devtoken');

    const badBridge = makeBridge({
      downloadBundle: vi.fn(async () => {
        throw new Error('checksum mismatch');
      }),
    });
    setupWindow(badBridge);
    const r2 = await checkLiveUpdate();
    expect(r2.status).toBe('error');
    expect(r2.message).toContain('checksum');
    expect(badBridge.reload).not.toHaveBeenCalled();
  });

  it('markAppReady：通知 ready 并清理旧包（保留当前包）', async () => {
    const bridge = makeBridge({
      ready: vi.fn(async () => ({ currentBundleId: 'b2', previousBundleId: 'b1', rollback: false })),
      getDownloadedBundles: vi.fn(async () => ({ bundleIds: ['b1', 'b2', 'b3'] })),
    });
    setupWindow(bridge);
    await markAppReady();
    expect(bridge.deleted.sort()).toEqual(['b1', 'b3']);
    expect(bridge.deleted).not.toContain('b2');
  });
});
