interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

/**
 * 是否运行在 Capacitor 原生壳（Android APK）内：
 * 此时前端随 APK 内置（本地源），API 请求指向用户在连接中心选择的电脑主机。
 * 浏览器 / Electron 桌面端返回 false，保持同源相对路径访问。
 */
export function isNativeApp(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform() === true;
  } catch {
    return false;
  }
}
