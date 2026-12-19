import { downloadText } from './format';

/**
 * 分享题库文件：优先使用系统分享面板（移动端浏览器 / PWA 可把文件直接发给微信、QQ 等），
 * 不支持时回退为下载文件（桌面端浏览器）。
 */
export async function shareBankPackageFile(filename: string, content: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      const file = new File([content], filename, { type: 'application/json' });
      const nav = navigator as Navigator & { canShare?: (data?: { files?: File[] }) => boolean };
      if (typeof nav.canShare !== 'function' || nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: filename, text: 'QuizDeck 题库分享文件：在「题库 → 导入题库包」中一键导入' });
        return 'shared';
      }
    }
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
    /* 其他错误回退为下载 */
  }
  downloadText(filename, content, 'application/json;charset=utf-8');
  return 'downloaded';
}
