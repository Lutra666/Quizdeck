import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureLocalNetworkPermission, isLocalNetworkPluginAvailable } from '../src/lib/localNetwork';

function setWindow(w: unknown) {
  (globalThis as { window?: unknown }).window = w;
}

describe('本地网络权限（Android 17 ACCESS_LOCAL_NETWORK）', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('浏览器/旧壳不可用；带 LocalNetwork 插件或注入可用', () => {
    expect(isLocalNetworkPluginAvailable()).toBe(false);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } });
    expect(isLocalNetworkPluginAvailable()).toBe(false);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n: string) => n === 'LocalNetwork' } });
    expect(isLocalNetworkPluginAvailable()).toBe(true);
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { localNetwork: { check: async () => ({ granted: true }), request: async () => ({ granted: true }) } },
    });
    expect(isLocalNetworkPluginAvailable()).toBe(true);
  });

  it('无插件（浏览器/桌面/旧壳）直接视为已授权', async () => {
    expect(await ensureLocalNetworkPermission()).toBe(true);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } });
    expect(await ensureLocalNetworkPermission()).toBe(true);
  });

  it('已授权不再弹框；未授权时按需申请并返回结果', async () => {
    const request = vi.fn(async () => ({ granted: true }));
    const check = vi.fn(async () => ({ granted: true }));
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { localNetwork: { check, request } },
    });
    expect(await ensureLocalNetworkPermission({ request: true })).toBe(true);
    expect(request).not.toHaveBeenCalled();

    const request2 = vi.fn(async () => ({ granted: true }));
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { localNetwork: { check: async () => ({ granted: false }), request: request2 } },
    });
    expect(await ensureLocalNetworkPermission({ request: true })).toBe(true);
    expect(request2).toHaveBeenCalledTimes(1);

    // request:false 只检查不弹框（用于连接中心静默检测）
    const request3 = vi.fn(async () => ({ granted: true }));
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { localNetwork: { check: async () => ({ granted: false }), request: request3 } },
    });
    expect(await ensureLocalNetworkPermission({ request: false })).toBe(false);
    expect(request3).not.toHaveBeenCalled();
  });

  it('用户拒绝授权返回 false；插件异常不阻塞使用', async () => {
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        localNetwork: {
          check: async () => ({ granted: false }),
          request: async () => ({ granted: false }),
        },
      },
    });
    expect(await ensureLocalNetworkPermission({ request: true })).toBe(false);

    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        localNetwork: {
          check: async () => {
            throw new Error('not implemented');
          },
          request: async () => ({ granted: true }),
        },
      },
    });
    expect(await ensureLocalNetworkPermission()).toBe(true);
  });
});
