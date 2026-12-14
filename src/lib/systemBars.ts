import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { isNativeApp } from './platform';

interface BridgeWindow {
  __quizdeckBridge?: {
    systemBars?: (style: SystemBarsStyle) => Promise<void>;
  };
}

/**
 * 原生壳：让状态栏 / 导航栏图标颜色跟随应用主题
 * （浅色主题 → 深色图标 SystemBarsStyle.Light；深色主题 → 浅色图标 SystemBarsStyle.Dark）。
 * 浏览器 / 桌面端为空操作；旧壳无该插件时静默跳过。
 */
export async function syncSystemBars(resolvedMode: 'light' | 'dark'): Promise<void> {
  if (!isNativeApp()) return;
  const style = resolvedMode === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.systemBars;
    if (injected) {
      await injected(style);
      return;
    }
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    if (!cap || typeof cap.isPluginAvailable !== 'function' || !cap.isPluginAvailable('SystemBars')) return;
    await SystemBars.setStyle({ style });
  } catch {
    /* 忽略：不影响页面使用 */
  }
}
