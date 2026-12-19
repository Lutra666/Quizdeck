import { api } from '@/api';
import { shareBankPackageFile } from '@/lib/shareFile';

export function safeShareFilename(name: string): string {
  const clean = String(name || '题库')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return `${clean || '题库'}.quizbank.json`;
}

/** 一键分享题库：向主机请求单题库分享包，再调起系统分享或下载文件 */
export async function shareBankToFile(bank: { id: string; name: string }): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const pkg = await api.shareBank(bank.id);
  return shareBankPackageFile(safeShareFilename(bank.name), JSON.stringify(pkg, null, 2));
}
