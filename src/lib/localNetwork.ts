import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

/** 原生本地网络权限插件（android/app/src/main/java/com/quizdeck/app/LocalNetworkPlugin.java） */
export interface LocalNetworkBridge {
  check(): Promise<{ granted: boolean; required?: boolean }>;
  request(): Promise<{ granted: boolean; required?: boolean }>;
}

const NativeLocalNetwork = registerPlugin('LocalNetwork') as unknown as LocalNetworkBridge;

interface BridgeWindow {
  __quizdeckBridge?: {
    localNetwork?: LocalNetworkBridge;
  };
}

/** 当前壳是否带 LocalNetwork 插件（Android 17 适配；旧壳/桌面/浏览器返回 false） */
export function isLocalNetworkPluginAvailable(): boolean {
  if (!isNativeApp()) return false;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.localNetwork;
    if (injected && typeof injected.check === 'function') return true;
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    return !!(cap && typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('LocalNetwork'));
  } catch {
    return false;
  }
}

function getBridge(): LocalNetworkBridge | null {
  if (!isLocalNetworkPluginAvailable()) return null;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.localNetwork;
    if (injected) return injected;
  } catch {
    /* ignore */
  }
  return NativeLocalNetwork;
}

/**
 * 确保具备访问局域网的权限（Android 17 / API 37 起为运行时权限 ACCESS_LOCAL_NETWORK）：
 * - 低版本系统 / 浏览器 / 旧壳无插件：视为已授权，返回 true
 * - 未授权且 request=true：弹出系统授权框，返回最终是否授权
 */
export async function ensureLocalNetworkPermission(opts: { request?: boolean } = {}): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return true;
  try {
    const c = await bridge.check();
    if (c?.granted) return true;
    if (opts.request === false) return false;
    const r = await bridge.request();
    return !!r?.granted;
  } catch {
    return true;
  }
}
