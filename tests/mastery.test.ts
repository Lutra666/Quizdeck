import { describe, it, expect } from 'vitest';
import { masteryOf, applyAnswer, pickSmartReview, localDateKey } from '../shared/mastery';
import type { Question, QuestionRecord } from '../shared/types';

const rec = (p: Partial<QuestionRecord>): QuestionRecord => ({
  attempts: 1,
  correct: 0,
  wrongCount: 0,
  streak: 0,
  lastCorrect: false,
  lastAnswer: null,
  lastAt: 0,
  ...p,
});

describe('masteryOf', () => {
  it('四态判定', () => {
    expect(masteryOf(undefined)).toBe('new');
    expect(masteryOf(rec({ attempts: 0 }))).toBe('new');
    expect(masteryOf(rec({ lastCorrect: false }))).toBe('weak');
    expect(masteryOf(rec({ lastCorrect: true, streak: 1 }))).toBe('learning');
    expect(masteryOf(rec({ lastCorrect: true, streak: 2 }))).toBe('mastered');
    expect(masteryOf(rec({ lastCorrect: true, streak: 5 }))).toBe('mastered');
  });
});

describe('applyAnswer', () => {
  it('连对推进掌握度，答错清零并计错', () => {
    let r = applyAnswer(undefined, true, 1, 100);
    expect(r).toMatchObject({ attempts: 1, correct: 1, wrongCount: 0, streak: 1, lastCorrect: true, lastAnswer: 1, lastAt: 100 });
    expect(masteryOf(r)).toBe('learning');
    r = applyAnswer(r, true, 1, 200);
    expect(r.streak).toBe(2);
    expect(masteryOf(r)).toBe('mastered');
    r = applyAnswer(r, false, 0, 300);
    expect(r).toMatchObject({ attempts: 3, correct: 2, wrongCount: 1, streak: 0, lastCorrect: false, lastAnswer: 0 });
    expect(masteryOf(r)).toBe('weak');
    r = applyAnswer(r, true, 1, 400);
    expect(r).toMatchObject({ attempts: 4, correct: 3, streak: 1, lastCorrect: true });
    expect(masteryOf(r)).toBe('learning');
  });
});

describe('pickSmartReview', () => {
  const qs: Question[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
    id,
    type: 'single',
    stem: id,
    options: ['x', 'y'],
    answer: 0,
    explanation: '',
    tag: i < 3 ? 'T1' : 'T2',
  }));
  const records: Record<string, QuestionRecord> = {
    a: rec({ attempts: 3, correct: 3, streak: 3, lastCorrect: true, lastAt: 100 }),
    b: rec({ attempts: 2, correct: 0, wrongCount: 2, lastCorrect: false, lastAt: 500 }),
    d: rec({ attempts: 4, correct: 1, wrongCount: 3, lastCorrect: false, lastAt: 900 }),
    e: rec({ attempts: 1, correct: 1, streak: 1, lastCorrect: true, lastAt: 300 }),
  };
  it('优先级：薄弱(wrongCount↓) → 新题 → 学习中 → 已掌握', () => {
    const out = pickSmartReview(qs, records, 'ALL', 4).map((q) => q.id);
    expect(out).toEqual(['d', 'b', 'c', 'f']);
  });
  it('按 tag 过滤', () => {
    const out = pickSmartReview(qs, records, 'T1', 20).map((q) => q.id);
    expect(out).toEqual(['b', 'c', 'a']);
  });
  it('遵循 size 上限', () => {
    expect(pickSmartReview(qs, records, 'ALL', 2).map((q) => q.id)).toEqual(['d', 'b']);
    expect(pickSmartReview([], records, 'ALL')).toEqual([]);
  });
});

describe('localDateKey', () => {
  it('输出 YYYY-MM-DD', () => {
    expect(localDateKey(new Date(2026, 11, 14, 9, 30).getTime())).toBe('2026-12-14');
  });
});
