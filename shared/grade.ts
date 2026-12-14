import type { Question } from './types';

const FULLWIDTH_OFFSET = 0xfee0;

export function normalizeFill(s: string): string {
  let out = '';
  for (const ch of String(s ?? '')) {
    const code = ch.charCodeAt(0);
    if (code === 0x3000) out += ' ';
    else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - FULLWIDTH_OFFSET);
    else out += ch;
  }
  return out.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function gradeAnswer(q: Question, ans: unknown): boolean {
  if (q.answer === null || q.answer === undefined) return false;
  switch (q.type) {
    case 'single':
    case 'judge':
      return typeof ans === 'number' && ans === q.answer;
    case 'multi': {
      if (!Array.isArray(ans) || !Array.isArray(q.answer)) return false;
      const a = [...new Set(ans.map(Number))].filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
      const b = [...new Set((q.answer as number[]).map(Number))].sort((x, y) => x - y);
      return a.length === b.length && a.length > 0 && a.every((v, i) => v === b[i]);
    }
    case 'fill': {
      if (typeof ans !== 'string') return false;
      const got = normalizeFill(ans);
      if (!got) return false;
      const accepted = Array.isArray(q.answer) ? (q.answer as string[]) : [String(q.answer)];
      return accepted.some((k) => normalizeFill(k) === got);
    }
    default:
      return false;
  }
}

export function hasValidAnswer(q: Question): boolean {
  if (q.answer === null || q.answer === undefined) return false;
  if (q.type === 'single' || q.type === 'judge') {
    return typeof q.answer === 'number' && q.answer >= 0 && q.answer < q.options.length;
  }
  if (q.type === 'multi') {
    return Array.isArray(q.answer) && q.answer.length > 0 && q.answer.every((i) => typeof i === 'number' && i >= 0 && i < q.options.length);
  }
  if (q.type === 'fill') {
    return Array.isArray(q.answer) && q.answer.length > 0 && q.answer.every((s) => typeof s === 'string' && s.trim() !== '');
  }
  return false;
}

export function newId(prefix = 'q'): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID().slice(0, 8)}${Date.now().toString(36).slice(-4)}`;
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/** 题干归一化键：去掉空白与常见标点后小写，用于重复题检测 */
export function stemKey(stem: string): string {
  return String(stem ?? '')
    .replace(/[\s，。、；：？！,.;:?!"'“”‘’（）()【】[\]]/g, '')
    .toLowerCase();
}
