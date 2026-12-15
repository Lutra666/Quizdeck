import type { Question, QuestionRecord, Mastery } from './types';
import { REVIEW_SIZE } from './constants';

/**
 * 题数间隔阶梯（单位：题）——面向期末短期集中复习，按「累计答题序号」调度，不按自然日。
 * stage 0 = 待重学（立即回归）；stage 1..6 基础间隔 4 / 10 / 20 / 35 / 55 / 80 题，
 * 实际间隔还会按每题的易度系数（ease）自适应缩放。
 */
export const REVIEW_INTERVALS = [0, 4, 10, 20, 35, 55, 80];
export const MAX_STAGE = REVIEW_INTERVALS.length - 1;
/** 当前实际间隔达到该题数视为「已掌握」（与旧版间隔 ≥ 35 题一致） */
export const MASTERED_STAGE = 4;
export const MASTERED_INTERVAL = REVIEW_INTERVALS[MASTERED_STAGE];
/** 易度自适应：初始 1.0；到期答对 +0.05（难题逐步回升、熟题拉长间隔）；答错 −0.15（难题间隔缩短） */
export const EASE_DEFAULT = 1;
export const EASE_MIN = 0.75;
export const EASE_MAX = 1.25;
export const EASE_UP = 0.05;
export const EASE_DOWN = 0.15;
/** 单个实际间隔上限（题）：易度最高时 stage 6 为 80 × 1.25 = 100 */
export const MAX_INTERVAL = 100;
/** 单轮智能复习队列上限（初始 20 题 + 到期/错题回归重做追加，最多 40 题） */
export const REVIEW_SESSION_MAX = 40;

function clampEase(n: number): number {
  const clamped = Math.min(EASE_MAX, Math.max(EASE_MIN, n));
  return Math.round(clamped * 100) / 100;
}

/** 累计答题序号：所有题目作答次数之和，每作答一次 +1 */
export function totalAttempts(records: Record<string, QuestionRecord> | undefined | null): number {
  let sum = 0;
  if (records) {
    for (const r of Object.values(records)) sum += r && typeof r.attempts === 'number' ? r.attempts : 0;
  }
  return sum;
}

export type NormalizedRecord = QuestionRecord & { stage: number; dueSeq: number; ease: number; interval: number };

/** 兼容旧记录：补齐 stage / dueSeq / ease / interval（旧版 streak 来自集中练习，不授予高阶间隔；缺 dueSeq 视为到期待复核） */
export function normalizeRecord(rec?: QuestionRecord | null): NormalizedRecord | null {
  if (!rec || !rec.attempts) return null;
  const stage =
    typeof rec.stage === 'number' && rec.stage >= 0 && rec.stage <= MAX_STAGE ? Math.floor(rec.stage) : rec.lastCorrect ? 1 : 0;
  const dueSeq = typeof rec.dueSeq === 'number' && rec.dueSeq >= 0 ? rec.dueSeq : 0;
  const ease = clampEase(typeof rec.ease === 'number' && Number.isFinite(rec.ease) ? rec.ease : EASE_DEFAULT);
  const interval =
    typeof rec.interval === 'number' && Number.isFinite(rec.interval) && rec.interval >= 0
      ? Math.floor(rec.interval)
      : REVIEW_INTERVALS[stage];
  return { ...rec, stage, dueSeq, ease, interval };
}

/** 掌握度四态：新题 / 薄弱（最近答错）/ 学习中（当前实际间隔 < 35 题）/ 已掌握（当前实际间隔 ≥ 35 题） */
export function masteryOf(rec?: QuestionRecord | null): Mastery {
  const r = normalizeRecord(rec);
  if (!r) return 'new';
  if (r.lastCorrect === false) return 'weak';
  if (r.interval >= MASTERED_INTERVAL) return 'mastered';
  return 'learning';
}

/** 是否在「当前错题本」：最近答错，或手动加入（wrongMark='in'）；手动移出（'out'）后不算 */
export function isCurrentWrong(rec?: QuestionRecord | null): boolean {
  if (!rec || !rec.attempts) return false;
  if (rec.wrongMark === 'out') return false;
  if (rec.wrongMark === 'in') return true;
  return rec.lastCorrect === false;
}

/** 是否在「历史错题（已纠正）」：曾经答错过，但已不在当前错题本（答对纠正或手动移出） */
export function isHistoryWrong(rec?: QuestionRecord | null): boolean {
  if (!rec || !rec.attempts) return false;
  return rec.wrongCount > 0 && !isCurrentWrong(rec);
}

/**
 * 记录一次作答并「按题数 + 自适应易度」调度下次复习。
 * @param seqAfter 本次作答后的累计答题序号（= 作答前的 totalAttempts + 1）
 *
 * 规则：
 * - 首次答对：进入 stage 1，间隔 4 题（dueSeq = seqAfter + 4），易度保持 1.0
 * - 到期后答对（seqAfter ≥ dueSeq）：升级一档；易度 +0.05（上限 1.25）；
 *   实际间隔 = 基础阶梯[stage] × 易度（四舍五入，上限 100 题）——难题（易度低）间隔更短，熟题间隔更长
 * - 未到期提前答对（如刚看解析就点「重做本题」）：不升级、不改到期序号/间隔/易度
 * - 答错：重置为 stage 0，易度 −0.15（下限 0.75），间隔归 0，dueSeq = seqAfter（立即到期，进入错题本与待复习队列）
 */
export function applyAnswer(
  rec: QuestionRecord | undefined,
  correct: boolean,
  lastAnswer: unknown,
  at: number,
  seqAfter: number
): QuestionRecord {
  const prev = normalizeRecord(rec);
  const base: QuestionRecord = prev
    ? { ...prev }
    : {
        attempts: 0,
        correct: 0,
        wrongCount: 0,
        streak: 0,
        lastCorrect: false,
        lastAnswer: null,
        lastAt: 0,
        stage: 0,
        dueSeq: 0,
        ease: EASE_DEFAULT,
        interval: 0,
      };
  base.attempts += 1;
  if (correct) {
    base.correct += 1;
    base.streak += 1;
    if (!prev) {
      base.stage = 1;
      base.ease = EASE_DEFAULT;
      base.interval = REVIEW_INTERVALS[1];
      base.dueSeq = seqAfter + base.interval;
    } else if (seqAfter >= prev.dueSeq) {
      base.stage = Math.min(MAX_STAGE, prev.stage + 1);
      base.ease = clampEase(prev.ease + EASE_UP);
      base.interval = Math.min(MAX_INTERVAL, Math.round(REVIEW_INTERVALS[base.stage] * base.ease));
      base.dueSeq = seqAfter + base.interval;
    } else {
      base.stage = prev.stage;
      base.ease = prev.ease;
      base.interval = prev.interval;
      base.dueSeq = prev.dueSeq;
    }
  } else {
    base.wrongCount += 1;
    base.streak = 0;
    base.stage = 0;
    base.ease = clampEase((prev ? prev.ease : EASE_DEFAULT) - EASE_DOWN);
    base.interval = 0;
    base.dueSeq = seqAfter;
  }
  base.lastCorrect = correct;
  base.lastAnswer = lastAnswer;
  base.lastAt = at;
  // 新的作答覆盖此前的手动移入/移出标记，恢复按最近一次对错判定错题本归属
  delete base.wrongMark;
  return base;
}

/** 是否到期需要复习（已做过的题且到期序号已到） */
export function isDue(rec: QuestionRecord | undefined | null, seqNow: number): boolean {
  const r = normalizeRecord(rec);
  return !!r && r.dueSeq <= seqNow;
}

/** 当前待复习数量（可按分类统计） */
export function countDue(
  questions: Question[],
  records: Record<string, QuestionRecord>,
  seqNow: number,
  tag?: string
): number {
  let n = 0;
  for (const q of questions) {
    if (tag && tag !== 'ALL' && q.tag !== tag) continue;
    if (isDue(records[q.id], seqNow)) n++;
  }
  return n;
}

export function localDateKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface ReviewPick {
  questions: Question[];
  /** 本轮中到期复习题数量 */
  dueCount: number;
  /** 本轮中新题数量 */
  newCount: number;
}

/** 同分类不相邻的交错排列（保持每组内原有优先级）：到期题组、新题组各自交错，且到期题始终排在新题之前 */
function interleaveByTag<T extends { q: Question }>(items: T[]): T[] {
  if (items.length <= 2) return items;
  const remaining = items.slice();
  const out: T[] = [];
  while (remaining.length) {
    let pickIdx = 0;
    if (out.length) {
      const prevTag = out[out.length - 1].q.tag;
      const alt = remaining.findIndex((it) => it.q.tag !== prevTag);
      if (alt >= 0) pickIdx = alt;
    }
    out.push(remaining.splice(pickIdx, 1)[0]);
  }
  return out;
}

/**
 * 智能复习抽题（按题数间隔 + 自适应易度的到期队列）：
 * 1) 优先选已到期的题：薄弱（最近答错）优先，其次按超期题数、错次从多到少、易度从低到高（难题优先）、间隔等级从低到高；
 * 2) 到期题不足一组时，用未做过的新题按题库顺序补足；
 * 3) 未到期的题不再出现，直到答题序号推进到 dueSeq；
 * 4) 到期题组与新题组内分别做「同分类尽量不相邻」的交错排列，提升辨别学习效果。
 */
export function pickReviewSession(
  questions: Question[],
  records: Record<string, QuestionRecord>,
  tag: string,
  size: number = REVIEW_SIZE,
  seqNow: number = totalAttempts(records)
): ReviewPick {
  const pool = tag && tag !== 'ALL' ? questions.filter((q) => q.tag === tag) : questions.slice();
  const due: { q: Question; idx: number; rec: NormalizedRecord }[] = [];
  const fresh: { q: Question; idx: number }[] = [];
  pool.forEach((q, idx) => {
    const rec = normalizeRecord(records[q.id]);
    if (!rec) {
      fresh.push({ q, idx });
    } else if (rec.dueSeq <= seqNow) {
      due.push({ q, idx, rec });
    }
  });
  due.sort((a, b) => {
    const wa = a.rec.lastCorrect === false ? 0 : 1;
    const wb = b.rec.lastCorrect === false ? 0 : 1;
    if (wa !== wb) return wa - wb;
    const oa = seqNow - a.rec.dueSeq;
    const ob = seqNow - b.rec.dueSeq;
    if (ob !== oa) return ob - oa;
    const wc = b.rec.wrongCount - a.rec.wrongCount;
    if (wc !== 0) return wc;
    if (a.rec.ease !== b.rec.ease) return a.rec.ease - b.rec.ease;
    const sa = a.rec.stage;
    const sb = b.rec.stage;
    if (sa !== sb) return sa - sb;
    return a.idx - b.idx;
  });
  const limit = Math.max(1, size);
  const pickedDue = interleaveByTag(due.slice(0, limit));
  const remaining = limit - pickedDue.length;
  const pickedNew = remaining > 0 ? interleaveByTag(fresh.slice(0, remaining)) : [];
  return {
    questions: [...pickedDue.map((d) => d.q), ...pickedNew.map((d) => d.q)],
    dueCount: pickedDue.length,
    newCount: pickedNew.length,
  };
}

/** 兼容旧调用：只返回题目列表 */
export function pickSmartReview(
  questions: Question[],
  records: Record<string, QuestionRecord>,
  tag: string,
  size: number = REVIEW_SIZE,
  seqNow: number = totalAttempts(records)
): Question[] {
  return pickReviewSession(questions, records, tag, size, seqNow).questions;
}

/** 下次复习距离的人类可读描述（按题数） */
export function nextReviewLabel(rec: QuestionRecord | undefined | null, seqNow: number): string {
  const r = normalizeRecord(rec);
  if (!r) return '';
  const gap = r.dueSeq - seqNow;
  if (gap <= 0) return '现在（已排入待复习）';
  return `再答 ${gap} 题后`;
}
