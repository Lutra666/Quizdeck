import type { Question, QuestionRecord, Mastery } from './types';
import { REVIEW_SIZE } from './constants';

export function masteryOf(rec?: QuestionRecord | null): Mastery {
  if (!rec || !rec.attempts) return 'new';
  if (rec.lastCorrect === false) return 'weak';
  if (rec.streak >= 2) return 'mastered';
  return 'learning';
}

export function applyAnswer(rec: QuestionRecord | undefined, correct: boolean, lastAnswer: unknown, at: number): QuestionRecord {
  const base: QuestionRecord = rec
    ? { ...rec }
    : { attempts: 0, correct: 0, wrongCount: 0, streak: 0, lastCorrect: false, lastAnswer: null, lastAt: 0 };
  base.attempts += 1;
  if (correct) {
    base.correct += 1;
    base.streak += 1;
  } else {
    base.wrongCount += 1;
    base.streak = 0;
  }
  base.lastCorrect = correct;
  base.lastAnswer = lastAnswer;
  base.lastAt = at;
  return base;
}

export function localDateKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function pickSmartReview(
  questions: Question[],
  records: Record<string, QuestionRecord>,
  tag: string,
  size: number = REVIEW_SIZE
): Question[] {
  const pool = tag && tag !== 'ALL' ? questions.filter((q) => q.tag === tag) : questions.slice();
  const rank = (m: Mastery) => (m === 'weak' ? 0 : m === 'new' ? 1 : m === 'learning' ? 2 : 3);
  const decorated = pool.map((q, idx) => {
    const rec = records[q.id];
    return { q, idx, m: masteryOf(rec), rec };
  });
  decorated.sort((a, b) => {
    const r = rank(a.m) - rank(b.m);
    if (r !== 0) return r;
    if (a.m === 'weak') {
      const w = (b.rec?.wrongCount ?? 0) - (a.rec?.wrongCount ?? 0);
      if (w !== 0) return w;
      return (a.rec?.lastAt ?? 0) - (b.rec?.lastAt ?? 0);
    }
    if (a.m === 'new') return a.idx - b.idx;
    return (a.rec?.lastAt ?? 0) - (b.rec?.lastAt ?? 0);
  });
  return decorated.slice(0, Math.max(1, size)).map((d) => d.q);
}
