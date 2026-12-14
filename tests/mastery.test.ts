import { describe, it, expect } from 'vitest';
import {
  masteryOf,
  applyAnswer,
  localDateKey,
  normalizeRecord,
  isDue,
  countDue,
  pickReviewSession,
  pickSmartReview,
  nextReviewLabel,
  totalAttempts,
  REVIEW_INTERVALS,
  MAX_STAGE,
  MASTERED_STAGE,
  REVIEW_SESSION_MAX,
} from '../shared/mastery';
import type { Question, QuestionRecord } from '../shared/types';

const baseRec = (p: Partial<QuestionRecord>): QuestionRecord => ({
  attempts: 1,
  correct: 0,
  wrongCount: 0,
  streak: 0,
  lastCorrect: false,
  lastAnswer: null,
  lastAt: 0,
  ...p,
});

const T0 = new Date(2026, 11, 1, 9, 0).getTime();
const mkQ = (id: string, tag = 'T1'): Question => ({
  id,
  type: 'single',
  stem: id,
  options: ['a', 'b'],
  answer: 0,
  explanation: '',
  tag,
});

describe('题数间隔阶梯常量', () => {
  it('4 → 10 → 20 → 35 → 55 → 80 题，stage 0 为立即到期；单轮智能复习上限 40 题', () => {
    expect(REVIEW_INTERVALS).toEqual([0, 4, 10, 20, 35, 55, 80]);
    expect(MAX_STAGE).toBe(6);
    expect(MASTERED_STAGE).toBe(4);
    expect(REVIEW_SESSION_MAX).toBe(40);
  });
});

describe('totalAttempts（累计答题序号）', () => {
  it('等于所有题目 attempts 之和', () => {
    expect(totalAttempts(undefined)).toBe(0);
    expect(totalAttempts({})).toBe(0);
    expect(totalAttempts({ a: baseRec({ attempts: 3 }), b: baseRec({ attempts: 2 }) })).toBe(5);
  });
});

describe('normalizeRecord（旧记录兼容）', () => {
  it('未做过返回 null', () => {
    expect(normalizeRecord(undefined)).toBeNull();
    expect(normalizeRecord(baseRec({ attempts: 0 }))).toBeNull();
  });
  it('旧记录缺 stage/dueSeq 时补齐：不因旧 streak 授予高阶间隔，缺 dueSeq 视为到期待复核', () => {
    const wrong = normalizeRecord(baseRec({ lastCorrect: false, lastAt: 500 }))!;
    expect(wrong.stage).toBe(0);
    expect(wrong.dueSeq).toBe(0);
    const right = normalizeRecord(baseRec({ lastCorrect: true, streak: 2, lastAt: 1000 }))!;
    expect(right.stage).toBe(1);
    expect(right.dueSeq).toBe(0);
  });
  it('已有 stage/dueSeq 的原样保留', () => {
    const r = normalizeRecord(baseRec({ lastCorrect: true, streak: 3, stage: 3, dueSeq: 42 }))!;
    expect(r.stage).toBe(3);
    expect(r.dueSeq).toBe(42);
  });
});

describe('masteryOf（按题数间隔等级）', () => {
  it('四态判定', () => {
    expect(masteryOf(undefined)).toBe('new');
    expect(masteryOf(baseRec({ attempts: 0 }))).toBe('new');
    expect(masteryOf(baseRec({ lastCorrect: false, stage: 0, dueSeq: 0 }))).toBe('weak');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 1, dueSeq: 10 }))).toBe('learning');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 3, dueSeq: 10 }))).toBe('learning');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: MASTERED_STAGE, dueSeq: 10 }))).toBe('mastered');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 6, dueSeq: 10 }))).toBe('mastered');
  });
  it('旧版集中练习 streak=2 不再误判为已掌握', () => {
    expect(masteryOf(baseRec({ lastCorrect: true, streak: 2, lastAt: T0 }))).toBe('learning');
  });
});

describe('applyAnswer（按题数间隔调度）', () => {
  it('首次答对（seq=1）：进入 4 题间隔，dueSeq = 1 + 4 = 5', () => {
    const r = applyAnswer(undefined, true, 1, T0, 1);
    expect(r).toMatchObject({ attempts: 1, correct: 1, wrongCount: 0, streak: 1, lastCorrect: true, lastAnswer: 1, lastAt: T0, stage: 1, dueSeq: 5 });
    expect(masteryOf(r)).toBe('learning');
  });

  it('到期后答对：4 → 10 → 20 → 35 → 55 → 80 题逐级升级，封顶 80 题', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    const steps: [seqAfter: number, stage: number, gap: number][] = [
      [5, 2, 10],
      [15, 3, 20],
      [35, 4, 35],
      [70, 5, 55],
      [125, 6, 80],
      [205, 6, 80],
    ];
    for (const [seq, stage, gap] of steps) {
      r = applyAnswer(r, true, 1, T0 + seq * 1000, seq);
      expect(r.stage).toBe(stage);
      expect(r.dueSeq).toBe(seq + gap);
    }
    expect(masteryOf(r)).toBe('mastered');
    expect(r.attempts).toBe(7);
    expect(r.streak).toBe(7);
  });

  it('未到期提前答对（如刚看解析就重做）：不升级、不改 dueSeq', () => {
    const first = applyAnswer(undefined, true, 1, T0, 1); // dueSeq 5
    const early = applyAnswer(first, true, 1, T0 + 5000, 2); // seq 2 < 5
    expect(early.attempts).toBe(2);
    expect(early.streak).toBe(2);
    expect(early.stage).toBe(1);
    expect(early.dueSeq).toBe(5);
    expect(masteryOf(early)).toBe('learning');
  });

  it('答错：重置为 stage 0、dueSeq = 当前序号（立即到期）、进入薄弱/错题本', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    r = applyAnswer(r, true, 1, T0, 5);
    r = applyAnswer(r, true, 1, T0, 15);
    expect(r.stage).toBe(3);
    const w = applyAnswer(r, false, 0, T0 + 40000, 40);
    expect(w).toMatchObject({ stage: 0, lastCorrect: false, streak: 0, wrongCount: 1, dueSeq: 40 });
    expect(isDue(w, 40)).toBe(true);
    expect(isDue(w, 39)).toBe(false);
    expect(masteryOf(w)).toBe('weak');
  });

  it('答错后再次答对：从 4 题间隔重新开始爬阶梯', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    r = applyAnswer(r, false, 0, T0 + 20000, 20);
    const again = applyAnswer(r, true, 1, T0 + 41000, 41);
    expect(again.stage).toBe(1);
    expect(again.dueSeq).toBe(41 + 4);
    expect(masteryOf(again)).toBe('learning');
  });

  it('旧记录继续作答时按新规则正常升级（dueSeq 缺省视为已到期）', () => {
    const legacy = baseRec({ attempts: 1, correct: 1, streak: 2, lastCorrect: true, lastAt: T0 });
    const r = applyAnswer(legacy, true, 1, T0 + 2000, 2);
    expect(r.stage).toBe(2);
    expect(r.dueSeq).toBe(2 + 10);
  });
});

describe('isDue / countDue', () => {
  it('按答题序号判断到期，并可按分类统计', () => {
    expect(isDue(undefined, 10)).toBe(false);
    expect(isDue(baseRec({ lastCorrect: false, stage: 0, dueSeq: 9 }), 10)).toBe(true);
    expect(isDue(baseRec({ lastCorrect: true, stage: 1, dueSeq: 11 }), 10)).toBe(false);
    const qs = [mkQ('a', 'T1'), mkQ('b', 'T1'), mkQ('c', 'T2')];
    const recs: Record<string, QuestionRecord> = {
      a: baseRec({ lastCorrect: true, stage: 1, dueSeq: 5 }),
      b: baseRec({ lastCorrect: true, stage: 1, dueSeq: 15 }),
    };
    expect(countDue(qs, recs, 10)).toBe(1);
    expect(countDue(qs, recs, 10, 'T1')).toBe(1);
    expect(countDue(qs, recs, 10, 'T2')).toBe(0);
    expect(countDue(qs, recs, 15)).toBe(2);
  });
});

describe('pickReviewSession（到期优先 + 新题补足）', () => {
  const seqNow = 100;
  const qs = [mkQ('q1'), mkQ('q2'), mkQ('q3'), mkQ('q4'), mkQ('q5'), mkQ('q6', 'T2')];
  const recs: Record<string, QuestionRecord> = {
    // q1：已掌握且超期 15 题（dueSeq 85）
    q1: baseRec({ lastCorrect: true, stage: 4, dueSeq: 85, lastAt: 1 }),
    // q2：薄弱，超期 1 题（dueSeq 99），错 1 次
    q2: baseRec({ lastCorrect: false, stage: 0, dueSeq: 99, wrongCount: 1, lastAt: 2 }),
    // q4：薄弱，超期 25 题（dueSeq 75），错 3 次
    q4: baseRec({ lastCorrect: false, stage: 0, dueSeq: 75, wrongCount: 3, lastAt: 3 }),
    // q5：学习中，未到期（再答 5 题后，dueSeq 105）
    q5: baseRec({ lastCorrect: true, stage: 2, dueSeq: 105, lastAt: 4 }),
    // q3、q6 未做（新题）
  };

  it('排序：薄弱优先（超期多者在前）→ 其他到期题 → 新题补足，未到期的排除', () => {
    const r = pickReviewSession(qs, recs, 'ALL', 4, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['q4', 'q2', 'q1', 'q3']);
    expect(r.dueCount).toBe(3);
    expect(r.newCount).toBe(1);
  });

  it('题量上限内剩余名额用新题补足；无新题时不凑数', () => {
    const r = pickReviewSession(qs, recs, 'ALL', 20, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['q4', 'q2', 'q1', 'q3', 'q6']);
    expect(r.dueCount).toBe(3);
    expect(r.newCount).toBe(2);
  });

  it('按分类过滤', () => {
    const r = pickReviewSession(qs, recs, 'T2', 20, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['q6']);
    expect(r.dueCount).toBe(0);
    expect(r.newCount).toBe(1);
  });

  it('到期题复习答对后升级间隔（4→5 档，间隔 55 题），下一次抽题不再出现', () => {
    const updated = { ...recs, q1: applyAnswer(recs.q1, true, 1, 1, seqNow) };
    expect(updated.q1.stage).toBe(5);
    expect(updated.q1.dueSeq).toBe(seqNow + 55);
    const r = pickReviewSession(qs, updated, 'ALL', 20, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['q4', 'q2', 'q3', 'q6']);
    expect(r.dueCount).toBe(2);
  });

  it('全部已掌握且未到期、无新题时返回空', () => {
    const only = [mkQ('m1')];
    const r = pickReviewSession(only, { m1: baseRec({ lastCorrect: true, stage: 4, dueSeq: seqNow + 20 }) }, 'ALL', 20, seqNow);
    expect(r.questions).toEqual([]);
    expect(r.dueCount).toBe(0);
  });

  it('pickSmartReview 兼容包装返回题目列表', () => {
    expect(pickSmartReview(qs, recs, 'ALL', 4, seqNow).map((q) => q.id)).toEqual(['q4', 'q2', 'q1', 'q3']);
  });
});

describe('nextReviewLabel（按题数）', () => {
  it('各种到期距离的可读描述', () => {
    expect(nextReviewLabel(undefined, 10)).toBe('');
    expect(nextReviewLabel(baseRec({ attempts: 1, stage: 0, dueSeq: 10 }), 10)).toBe('现在（已排入待复习）');
    expect(nextReviewLabel(baseRec({ attempts: 1, stage: 1, dueSeq: 10 }), 8)).toBe('再答 2 题后');
    expect(nextReviewLabel(baseRec({ attempts: 1, stage: 1, dueSeq: 15 }), 1)).toBe('再答 14 题后');
  });
});

describe('localDateKey', () => {
  it('输出 YYYY-MM-DD', () => {
    expect(localDateKey(new Date(2026, 11, 14, 9, 30).getTime())).toBe('2026-12-14');
  });
});
