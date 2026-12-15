import { describe, it, expect } from 'vitest';
import {
  masteryOf,
  applyAnswer,
  localDateKey,
  normalizeRecord,
  isDue,
  countDue,
  isCurrentWrong,
  isHistoryWrong,
  pickReviewSession,
  pickSmartReview,
  nextReviewLabel,
  totalAttempts,
  REVIEW_INTERVALS,
  MAX_STAGE,
  MASTERED_STAGE,
  MASTERED_INTERVAL,
  REVIEW_SESSION_MAX,
  EASE_DEFAULT,
  EASE_MIN,
  EASE_MAX,
  EASE_UP,
  EASE_DOWN,
  MAX_INTERVAL,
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

describe('题数间隔阶梯与自适应易度常量', () => {
  it('基础阶梯 4 → 10 → 20 → 35 → 55 → 80 题，stage 0 为立即到期；单轮智能复习上限 40 题', () => {
    expect(REVIEW_INTERVALS).toEqual([0, 4, 10, 20, 35, 55, 80]);
    expect(MAX_STAGE).toBe(6);
    expect(MASTERED_STAGE).toBe(4);
    expect(MASTERED_INTERVAL).toBe(35);
    expect(REVIEW_SESSION_MAX).toBe(40);
  });
  it('易度范围 0.75–1.25：到期答对 +0.05，答错 −0.15，实际间隔上限 100 题', () => {
    expect(EASE_DEFAULT).toBe(1);
    expect(EASE_MIN).toBe(0.75);
    expect(EASE_MAX).toBe(1.25);
    expect(EASE_UP).toBe(0.05);
    expect(EASE_DOWN).toBe(0.15);
    expect(MAX_INTERVAL).toBe(100);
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
  it('ease / interval 缺省或非法值自动归一，合法值原样保留', () => {
    const legacy = normalizeRecord(baseRec({ lastCorrect: true, stage: 3, dueSeq: 42 }))!;
    expect(legacy.ease).toBe(EASE_DEFAULT);
    expect(legacy.interval).toBe(REVIEW_INTERVALS[3]);
    const custom = normalizeRecord(baseRec({ lastCorrect: true, stage: 4, dueSeq: 10, interval: 26, ease: 0.72 }))!;
    expect(custom.interval).toBe(26);
    expect(custom.ease).toBe(EASE_MIN);
    const high = normalizeRecord(baseRec({ lastCorrect: true, stage: 2, ease: 2.4 }))!;
    expect(high.ease).toBe(EASE_MAX);
  });
});

describe('masteryOf（按当前实际间隔判定）', () => {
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
  it('已掌握按当前实际间隔 ≥35 题判定：难题即使到 stage 4 但间隔 26 题仍属学习中', () => {
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 4, dueSeq: 10, interval: 26, ease: 0.75 }))).toBe('learning');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 4, dueSeq: 10, interval: 35, ease: 1 }))).toBe('mastered');
    expect(masteryOf(baseRec({ lastCorrect: true, stage: 5, dueSeq: 10, interval: 41, ease: 0.75 }))).toBe('mastered');
  });
});

describe('错题本归属（当前错题 / 历史错题）', () => {
  it('默认按最近一次对错判定：最近答错=当前错题；答对且曾错=已纠正历史错题', () => {
    expect(isCurrentWrong(undefined)).toBe(false);
    expect(isCurrentWrong(baseRec({ attempts: 0 }))).toBe(false);
    const wrong = baseRec({ attempts: 2, wrongCount: 2, lastCorrect: false });
    expect(isCurrentWrong(wrong)).toBe(true);
    expect(isHistoryWrong(wrong)).toBe(false);
    const fixed = baseRec({ attempts: 2, correct: 1, wrongCount: 1, lastCorrect: true });
    expect(isCurrentWrong(fixed)).toBe(false);
    expect(isHistoryWrong(fixed)).toBe(true);
    const clean = baseRec({ attempts: 1, correct: 1, wrongCount: 0, lastCorrect: true });
    expect(isHistoryWrong(clean)).toBe(false);
  });
  it('手动移出 / 移入标记改变归属', () => {
    const out = baseRec({ attempts: 1, wrongCount: 1, lastCorrect: false, wrongMark: 'out' });
    expect(isCurrentWrong(out)).toBe(false);
    expect(isHistoryWrong(out)).toBe(true);
    const markedIn = baseRec({ attempts: 2, wrongCount: 1, lastCorrect: true, wrongMark: 'in' });
    expect(isCurrentWrong(markedIn)).toBe(true);
    expect(isHistoryWrong(markedIn)).toBe(false);
  });
  it('再次作答会清除手动标记，恢复按最近一次对错判定', () => {
    const out = baseRec({ attempts: 1, wrongCount: 1, lastCorrect: false, wrongMark: 'out', stage: 0, dueSeq: 1 });
    const early = applyAnswer(out, true, 1, T0, 2); // 未到期提前答对也会清除标记
    expect(early.wrongMark).toBeUndefined();
    expect(isCurrentWrong(early)).toBe(false);
    expect(isHistoryWrong(early)).toBe(true);
    const markedIn = baseRec({ attempts: 2, wrongCount: 1, lastCorrect: true, wrongMark: 'in', stage: 2, dueSeq: 0 });
    const again = applyAnswer(markedIn, false, 0, T0, 5);
    expect(again.wrongMark).toBeUndefined();
    expect(isCurrentWrong(again)).toBe(true);
  });
});

describe('applyAnswer（按题数间隔 + 自适应易度调度）', () => {
  it('首次答对（seq=1）：进入 4 题间隔，易度 1.0，dueSeq = 1 + 4 = 5', () => {
    const r = applyAnswer(undefined, true, 1, T0, 1);
    expect(r).toMatchObject({
      attempts: 1,
      correct: 1,
      wrongCount: 0,
      streak: 1,
      lastCorrect: true,
      lastAnswer: 1,
      lastAt: T0,
      stage: 1,
      ease: 1,
      interval: 4,
      dueSeq: 5,
    });
    expect(masteryOf(r)).toBe('learning');
  });

  it('到期后答对：等级逐级升级，易度每次 +0.05，实际间隔随易度拉长（封顶 100 题）', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    const steps: [seqAfter: number, stage: number, ease: number, gap: number][] = [
      [5, 2, 1.05, 11], // round(10 × 1.05)
      [16, 3, 1.1, 22], // round(20 × 1.10)
      [38, 4, 1.15, 40], // round(35 × 1.15)
      [78, 5, 1.2, 66], // round(55 × 1.20)
      [144, 6, 1.25, 100], // round(80 × 1.25) = 100
      [244, 6, 1.25, 100], // 等级与易度封顶
    ];
    for (const [seq, stage, ease, gap] of steps) {
      r = applyAnswer(r, true, 1, T0 + seq * 1000, seq);
      expect(r.stage).toBe(stage);
      expect(r.ease).toBe(ease);
      expect(r.interval).toBe(gap);
      expect(r.dueSeq).toBe(seq + gap);
    }
    expect(masteryOf(r)).toBe('mastered');
    expect(r.attempts).toBe(7);
    expect(r.streak).toBe(7);
  });

  it('未到期提前答对（如刚看解析就重做）：不升级、不改 dueSeq / 间隔 / 易度', () => {
    const first = applyAnswer(undefined, true, 1, T0, 1); // dueSeq 5
    const early = applyAnswer(first, true, 1, T0 + 5000, 2); // seq 2 < 5
    expect(early.attempts).toBe(2);
    expect(early.streak).toBe(2);
    expect(early.stage).toBe(1);
    expect(early.ease).toBe(1);
    expect(early.interval).toBe(4);
    expect(early.dueSeq).toBe(5);
    expect(masteryOf(early)).toBe('learning');
  });

  it('答错：重置为 stage 0、易度 −0.15、间隔归 0、dueSeq = 当前序号（立即到期）、进入薄弱/错题本', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    r = applyAnswer(r, true, 1, T0, 5); // stage 2, ease 1.05, due 16
    r = applyAnswer(r, true, 1, T0, 16); // stage 3, ease 1.10, due 38
    expect(r.stage).toBe(3);
    const w = applyAnswer(r, false, 0, T0 + 40000, 40);
    expect(w).toMatchObject({ stage: 0, lastCorrect: false, streak: 0, wrongCount: 1, ease: 0.95, interval: 0, dueSeq: 40 });
    expect(isDue(w, 40)).toBe(true);
    expect(isDue(w, 39)).toBe(false);
    expect(masteryOf(w)).toBe('weak');
  });

  it('答错后再次答对：从 4 题间隔重新开始，但带着降低后的易度（间隔更短）', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1); // ease 1
    r = applyAnswer(r, false, 0, T0 + 20000, 20); // ease 0.85
    const again = applyAnswer(r, true, 1, T0 + 41000, 41); // 到期答对：ease 0.90
    expect(again.stage).toBe(1);
    expect(again.ease).toBe(0.9);
    expect(again.interval).toBe(Math.round(4 * 0.9)); // 4
    expect(again.dueSeq).toBe(41 + 4);
    expect(masteryOf(again)).toBe('learning');
  });

  it('反复答错的难题：易度降到下限 0.75，间隔整体缩短，stage 4 仍是学习中，stage 5 才掌握', () => {
    let r = applyAnswer(undefined, true, 1, T0, 1);
    r = applyAnswer(r, false, 0, T0 + 2000, 2); // ease 0.85
    r = applyAnswer(r, false, 0, T0 + 3000, 3); // ease 0.75
    r = applyAnswer(r, false, 0, T0 + 4000, 4); // 不跌破 0.75
    expect(r.ease).toBe(EASE_MIN);
    expect(r.dueSeq).toBe(4);

    r = applyAnswer(r, true, 1, T0 + 5000, 5); // stage 1, ease 0.80
    expect(r).toMatchObject({ stage: 1, ease: 0.8, interval: Math.round(4 * 0.8), dueSeq: 5 + Math.round(4 * 0.8) });
    expect(r.interval).toBe(3);
    expect(r.dueSeq).toBe(8);

    r = applyAnswer(r, true, 1, T0, 8); // stage 2, ease 0.85
    expect(r).toMatchObject({ stage: 2, ease: 0.85, interval: Math.round(10 * 0.85) });
    r = applyAnswer(r, true, 1, T0, 17); // stage 3, ease 0.90
    expect(r).toMatchObject({ stage: 3, ease: 0.9, interval: 18 });
    r = applyAnswer(r, true, 1, T0, 35); // stage 4, ease 0.95 → 35 × 0.95 = 33 题
    expect(r).toMatchObject({ stage: 4, ease: 0.95, interval: 33 });
    expect(r.interval).toBeLessThan(MASTERED_INTERVAL);
    expect(masteryOf(r)).toBe('learning');
    r = applyAnswer(r, true, 1, T0, 68); // stage 5, ease 1.0 → 55 题
    expect(r).toMatchObject({ stage: 5, ease: 1, interval: 55 });
    expect(masteryOf(r)).toBe('mastered');
  });

  it('旧记录继续作答时按新规则正常升级（dueSeq 缺省视为已到期，易度默认 1.0）', () => {
    const legacy = baseRec({ attempts: 1, correct: 1, streak: 2, lastCorrect: true, lastAt: T0 });
    const r = applyAnswer(legacy, true, 1, T0 + 2000, 2);
    expect(r.stage).toBe(2);
    expect(r.ease).toBe(1.05);
    expect(r.interval).toBe(11);
    expect(r.dueSeq).toBe(2 + 11);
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

describe('pickReviewSession（到期优先 + 新题补足 + 易度排序 + 同分类交错）', () => {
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

  it('到期题复习答对后升级间隔（stage 4→5，易度 1→1.05，间隔 58 题），下一次抽题不再出现', () => {
    const updated = { ...recs, q1: applyAnswer(recs.q1, true, 1, 1, seqNow) };
    expect(updated.q1.stage).toBe(5);
    expect(updated.q1.ease).toBe(1.05);
    expect(updated.q1.interval).toBe(58);
    expect(updated.q1.dueSeq).toBe(seqNow + 58);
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

  it('同优先级下易度低的难题优先抽取', () => {
    const list = [mkQ('a'), mkQ('b')];
    const r2: Record<string, QuestionRecord> = {
      a: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 1, ease: 1 }),
      b: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 1, ease: 0.75 }),
    };
    const r = pickReviewSession(list, r2, 'ALL', 2, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['b', 'a']);
  });

  it('同分类题目尽量不相邻：到期题组内交错排列，且到期题仍排在新题之前', () => {
    const list = [mkQ('a', 'T1'), mkQ('b', 'T1'), mkQ('c', 'T2'), mkQ('d', 'T3')];
    const r3: Record<string, QuestionRecord> = {
      a: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 2 }),
      b: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 2 }),
      c: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 2 }),
      d: baseRec({ lastCorrect: false, stage: 0, dueSeq: 90, wrongCount: 2 }),
    };
    const r = pickReviewSession(list, r3, 'ALL', 4, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('新题组内同样按分类交错排列', () => {
    const list = [mkQ('n1', 'T1'), mkQ('n2', 'T1'), mkQ('n3', 'T2'), mkQ('n4', 'T1')];
    const r = pickReviewSession(list, {}, 'ALL', 4, seqNow);
    expect(r.questions.map((q) => q.id)).toEqual(['n1', 'n3', 'n2', 'n4']);
    expect(r.newCount).toBe(4);
    expect(r.dueCount).toBe(0);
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
