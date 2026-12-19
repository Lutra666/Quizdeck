import type { Bank, Question } from './types';

export const BANK_SHARE_APP = 'quizdeck-bank' as const;
export const BANK_SHARE_VERSION = 1;

/** 单题库分享包：只包含题库名称、出处与题目（不含做题记录/收藏/设备等隐私数据） */
export interface BankSharePackage {
  app: typeof BANK_SHARE_APP;
  version: number;
  exportedAt: number;
  bank: {
    name: string;
    source?: string;
    questions: Question[];
  };
}

export function buildBankSharePackage(
  bank: Pick<Bank, 'name' | 'source' | 'questions'>,
  now: number = Date.now()
): BankSharePackage {
  return {
    app: BANK_SHARE_APP,
    version: BANK_SHARE_VERSION,
    exportedAt: now,
    bank: {
      name: String(bank.name || '分享题库').trim() || '分享题库',
      source: bank.source ? String(bank.source) : undefined,
      questions: (bank.questions || []).map((q) => ({
        id: String(q.id),
        type: q.type,
        stem: String(q.stem ?? ''),
        options: Array.isArray(q.options) ? q.options.slice() : [],
        answer: Array.isArray(q.answer) ? q.answer.slice() : q.answer,
        explanation: String(q.explanation ?? ''),
        tag: String(q.tag ?? ''),
      })),
    },
  };
}

export type ParseShareResult =
  | { ok: true; name: string; source?: string; questions: unknown[] }
  | { ok: false; error: string };

/** 校验并解析题库分享文件内容 */
export function parseBankSharePackage(raw: unknown): ParseShareResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '分享文件格式无效' };
  const r = raw as { app?: unknown; version?: unknown; bank?: unknown };
  if (r.app !== BANK_SHARE_APP) {
    return { ok: false, error: '不是 QuizDeck 题库分享文件（缺少 quizdeck-bank 标识）' };
  }
  if (typeof r.version === 'number' && r.version > BANK_SHARE_VERSION) {
    return { ok: false, error: '分享文件版本过高，请先升级 QuizDeck 后再导入' };
  }
  const b = r.bank as { name?: unknown; source?: unknown; questions?: unknown } | null;
  if (!b || typeof b !== 'object' || !Array.isArray(b.questions)) {
    return { ok: false, error: '分享文件缺少题库内容' };
  }
  const questions = b.questions.filter((q) => q && typeof q === 'object');
  if (!questions.length) return { ok: false, error: '分享文件中没有题目' };
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 80) : '分享题库';
  const source = typeof b.source === 'string' && b.source.trim() ? b.source.trim().slice(0, 200) : undefined;
  return { ok: true, name, source, questions };
}

/** 导入重名时自动生成不冲突的题库名：原名 → 原名（导入）→ 原名（导入 2）… */
export function uniqueBankName(base: string, existing: Iterable<string>): string {
  const names = new Set(existing);
  const clean = String(base || '').trim() || '分享题库';
  if (!names.has(clean)) return clean;
  for (let i = 1; i < 1000; i++) {
    const cand = i === 1 ? `${clean}（导入）` : `${clean}（导入 ${i}）`;
    if (!names.has(cand)) return cand;
  }
  return `${clean}（导入 ${Date.now()}）`;
}
