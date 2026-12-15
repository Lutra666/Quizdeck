import { isNativeApp } from './platform';

function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    navigator.vibrate(pattern);
  } catch {
    /* 忽略：不影响作答 */
  }
}

/** 原生 App 答对轻震动（需要 Android VIBRATE 权限；浏览器 / 桌面端为空操作） */
export function hapticCorrect(): void {
  if (isNativeApp()) vibrate(12);
}

/** 原生 App 答错震动反馈（两短一长间隔） */
export function hapticWrong(): void {
  if (isNativeApp()) vibrate([18, 45, 18]);
}
