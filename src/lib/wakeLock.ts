import { useEffect, useRef } from 'react';

interface WakeLockSentinelLike {
  release?: () => Promise<void>;
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

function getWakeLock(): WakeLockLike | null {
  try {
    const nav = navigator as unknown as { wakeLock?: WakeLockLike };
    return nav.wakeLock && typeof nav.wakeLock.request === 'function' ? nav.wakeLock : null;
  } catch {
    return null;
  }
}

/**
 * 刷题 / 考试期间保持屏幕常亮（Screen Wake Lock API）。
 * 不支持的环境（桌面浏览器、旧 WebView）静默跳过；页面隐藏时释放、回到前台自动重新申请。
 */
export function useWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const release = () => {
      const s = sentinelRef.current;
      sentinelRef.current = null;
      if (s && typeof s.release === 'function') void Promise.resolve(s.release()).catch(() => {});
    };
    const acquire = async () => {
      const wl = getWakeLock();
      if (!wl || document.visibilityState !== 'visible' || sentinelRef.current) return;
      try {
        const s = await wl.request('screen');
        if (cancelled || document.visibilityState !== 'visible') {
          if (typeof s.release === 'function') void Promise.resolve(s.release()).catch(() => {});
          return;
        }
        sentinelRef.current = s;
      } catch {
        /* 电量策略 / 不支持 / 需要用户手势等：静默忽略 */
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
      else release();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      release();
    };
  }, [active]);
}
