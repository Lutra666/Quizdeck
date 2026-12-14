import type { Question, QuestionRecord, Mastery } from './types';
import { REVIEW_SIZE } from './constants';

/**
 * 题数间隔阶梯（单位：题）——面向期末短期集中复习，按「累计答题序号」调度，不按自然日。
 * stage 0 = 待重学（立即回归）；stage 1..6 = 答对后隔 4 / 10 / 20 / 35 / 55 / 80 题再次到期复习。
 */
export const REVIEW_INTERVALS = [0, 4, 10, 20, 35, 55, 80];
export const MAX_STAGE = REVIEW_INTERVALS.length - 1;
/** 达到该等级视为「已掌握」（间隔 ≥ 35 题） */
export const MASTERED_STAGE = 4;
/** 单轮智能复习队列上限（初始 20 题 + 到期/错题回归重做追加，最多 40 题） */
export const REVIEW_SESSION_MAX = 40;

/** 累计答题序号：所有题目作答次数之和，每作答一次 +1 */
export function totalAttempts(records: Record<string, QuestionRecord> | undefined | null): number {
  let sum = 0;
  if (records) {
    for (const r of Object.values(records)) sum += r && typeof r.attempts === 'number' ? r.attempts : 0;
  }
  return sum;
}

export type NormalizedRecord = QuestionRecord & { stage: number; dueSeq: number };

/** 兼容旧记录：补齐 stage / dueSeq（旧版 streak 来自集中练习，不授予高阶间隔；缺 dueSeq 视为到期待复核） */
export function normalizeRecord(rec?: QuestionRecord | null): NormalizedRecord | null {
  if (!rec || !rec.attempts) return null;
  const stage =
    typeof rec.stage === 'number' && rec.stage >= 0 && rec.stage <= MAX_STAGE ? Math.floor(rec.stage) : rec.lastCorrect ? 1 : 0;
  const dueSeq = typeof rec.dueSeq === 'number' && rec.dueSeq >= 0 ? rec.dueSeq : 0;
  return { ...rec, stage, dueSeq };
}

/** 掌握度四态：新题 / 薄弱（最近答错）/ 学习中（未达掌握间隔）/ 已掌握（复习间隔 ≥ 35 题） */
export function masteryOf(rec?: QuestionRecord | null): Mastery {
  const r = normalizeRecord(rec);
  if (!r) return 'new';
  if (r.lastCorrect === false) return 'weak';
  if (r.stage >= MASTERED_STAGE) return 'mastered';
  return 'learning';
}

/**
 * 记录一次作答并按「题数间隔」调度下次复习。
 * @param seqAfter 本次作答后的累计答题序号（= 作答前的 totalAttempts + 1）
 *
 * 规则：
 * - 首次答对：进入 4 题间隔（dueSeq = seqAfter + 4）
 * - 到期后答对（seqAfter ≥ dueSeq）：升级一档（4 → 10 → 20 → 35 → 55 → 80 题，封顶 80）
 * - 未到期提前答对（如刚看解析就点「重做本题」）：不升级、不改到期序号
 * - 答错：重置为 stage 0，dueSeq = seqAfter（立即到期，进入错题本与待复习队列）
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
      };
  base.attempts += 1;
  if (correct) {
    base.correct += 1;
    base.streak += 1;
    if (!prev) {
      base.stage = 1;
      base.dueSeq = seqAfter + REVIEW_INTERVALS[1];
    } else if (seqAfter >= prev.dueSeq) {
      base.stage = Math.min(MAX_STAGE, prev.stage + 1);
      base.dueSeq = seqAfter + REVIEW_INTERVALS[base.stage];
    } else {
      base.stage = prev.stage;
      base.dueSeq = prev.dueSeq;
    }
  } else {
    base.wrongCount += 1;
    base.streak = 0;
    base.stage = 0;
    base.dueSeq = seqAfter;
  }
  base.lastCorrect = correct;
  base.lastAnswer = lastAnswer;
  base.lastAt = at;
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

/**
 * 智能复习抽题（按题数间隔的到期队列）：
 * 1) 优先选已到期的题：薄弱（最近答错）优先，其次按超期题数、错次从多到少、间隔等级从低到高；
 * 2) 到期题不足一组时，用未做过的新题按题库顺序补足；
 * 3) 未到期的题不再出现，直到答题序号推进到 dueSeq。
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
    const sa = a.rec.stage;
    const sb = b.rec.stage;
    if (sa !== sb) return sa - sb;
    return a.idx - b.idx;
  });
  const limit = Math.max(1, size);
  const pickedDue = due.slice(0, limit);
  const remaining = limit - pickedDue.length;
  const pickedNew = remaining > 0 ? fresh.slice(0, remaining) : [];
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
