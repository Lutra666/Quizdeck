import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncSystemBars } from '../src/lib/systemBars';

function setWindow(w: unknown) {
  (globalThis as { window?: unknown }).window = w;
}

describe('状态栏图标样式同步（SystemBars）', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('浏览器/桌面端为空操作；原生壳按主题传入 LIGHT / DARK', async () => {
    await expect(syncSystemBars('light')).resolves.toBeUndefined();
    const injected = vi.fn(async () => undefined);
    setWindow({ Capacitor: { isNativePlatform: () => true }, __quizdeckBridge: { systemBars: injected } });
    await syncSystemBars('light');
    await syncSystemBars('dark');
    expect(injected).toHaveBeenNthCalledWith(1, 'LIGHT');
    expect(injected).toHaveBeenNthCalledWith(2, 'DARK');
  });

  it('旧壳无 SystemBars 插件或插件异常时静默跳过', async () => {
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } });
    await expect(syncSystemBars('dark')).resolves.toBeUndefined();

    const boom = vi.fn(async () => {
      throw new Error('unavailable');
    });
    setWindow({ Capacitor: { isNativePlatform: () => true }, __quizdeckBridge: { systemBars: boom } });
    await expect(syncSystemBars('light')).resolves.toBeUndefined();
    expect(boom).toHaveBeenCalledWith('LIGHT');
  });
});
