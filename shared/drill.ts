import type { Question } from './types';

/** 错题速记：答错后进入穿插队列，连续答对 3 次才回到正常复习 */
export const DRILL_TARGET_STREAK = 3;

export interface LiveItem {
  key: string;
  q: Question;
  kind: 'normal' | 'drill';
}

export interface DrillMeta {
  q: Question;
  /** 速记模式下连续答对次数（答错清零） */
  streak: number;
  done: boolean;
}

/**
 * 为速记题寻找插入位置：在当前题之后至少隔一道题（优先隔一道普通题），
 * 且避免与已有速记题相邻，让错题「穿插」在正常题目之间。
 */
export function findDrillInsertPos(items: LiveItem[], afterIndex: number): number {
  let p = afterIndex + 2;
  while (p < items.length) {
    const prevIsDrill = p - 1 >= 0 && items[p - 1].kind === 'drill';
    const curIsDrill = items[p].kind === 'drill';
    if (!prevIsDrill && !curIsDrill) break;
    p++;
  }
  return Math.min(p, items.length);
}

/** 为所有未完成的速记题补插尚未排队的下一次出现（每个错题同时最多只有一个待答速记位） */
export function scheduleMissingDrills(
  items: LiveItem[],
  slotAnswers: Record<string, unknown>,
  meta: Record<string, DrillMeta>,
  fromIndex: number,
  nextKey: () => string
): LiveItem[] {
  let arr = items;
  for (const id of Object.keys(meta)) {
    const m = meta[id];
    if (!m || m.done) continue;
    const hasFuture = arr.some((it, idx) => idx > fromIndex && it.kind === 'drill' && it.q.id === id && !slotAnswers[it.key]);
    if (hasFuture) continue;
    const pos = findDrillInsertPos(arr, fromIndex);
    const item: LiveItem = { key: nextKey(), q: m.q, kind: 'drill' };
    arr = [...arr.slice(0, pos), item, ...arr.slice(pos)];
  }
  return arr;
}

/** 记录一次速记位作答：答对连续次数 +1（达 3 次完成并回归正常复习），答错清零 */
export function applyDrillAnswer(meta: DrillMeta | undefined, q: Question, correct: boolean, target: number = DRILL_TARGET_STREAK): DrillMeta {
  const cur = meta ?? { q, streak: 0, done: false };
  const streak = correct ? cur.streak + 1 : 0;
  return { q, streak, done: streak >= target };
}

/** 普通题目答错：进入/重置错题速记队列（连续答对次数清零） */
export function registerNormalWrong(meta: Record<string, DrillMeta>, q: Question): Record<string, DrillMeta> {
  return { ...meta, [q.id]: { q, streak: 0, done: false } };
}
