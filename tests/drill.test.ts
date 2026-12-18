import { describe, it, expect } from 'vitest';
import {
  DRILL_TARGET_STREAK,
  applyDrillAnswer,
  findDrillInsertPos,
  registerNormalWrong,
  scheduleMissingDrills,
} from '../shared/drill';
import type { DrillMeta, LiveItem } from '../shared/drill';
import type { Question } from '../shared/types';

const mkQ = (id: string): Question => ({
  id,
  type: 'single',
  stem: id,
  options: ['a', 'b'],
  answer: 0,
  explanation: '',
  tag: 'T',
});
const normals = (ids: string[]): LiveItem[] => ids.map((id, i) => ({ key: `n:${i}:${id}`, q: mkQ(id), kind: 'normal' }));

describe('错题速记：穿插位置与调度', () => {
  it('DRILL_TARGET_STREAK 为 3（连续答对 3 次回归正常）', () => {
    expect(DRILL_TARGET_STREAK).toBe(3);
  });

  it('findDrillInsertPos：当前题后至少隔一道普通题（position = after + 2）', () => {
    const items = normals(['a', 'b', 'c', 'd', 'e']);
    expect(findDrillInsertPos(items, 0)).toBe(2);
    expect(findDrillInsertPos(items, 1)).toBe(3);
  });

  it('findDrillInsertPos：跳过已有速记位，避免速记题相邻', () => {
    const items = normals(['a', 'b', 'c', 'd', 'e']);
    items.splice(2, 0, { key: 'd0', q: mkQ('b'), kind: 'drill' });
    expect(findDrillInsertPos(items, 0)).toBe(4);
  });

  it('findDrillInsertPos：后面没有题目时追加到队尾', () => {
    const items = normals(['a', 'b', 'c']);
    expect(findDrillInsertPos(items, 2)).toBe(3);
  });

  it('scheduleMissingDrills：答错普通题后，在下一题之后插入速记位，且不重复插入', () => {
    const items = normals(['a', 'b', 'c', 'd', 'e']);
    let seq = 0;
    const meta: Record<string, DrillMeta> = { b: { q: mkQ('b'), streak: 0, done: false } };
    const next = scheduleMissingDrills(items, {}, meta, 1, () => `d:${seq++}`);
    expect(next.map((it) => `${it.kind === 'drill' ? 'D' : 'N'}:${it.q.id}`)).toEqual(['N:a', 'N:b', 'N:c', 'D:b', 'N:d', 'N:e']);
    // 已有未答速记位时不再重复插入
    const again = scheduleMissingDrills(next, {}, meta, 1, () => `d:${seq++}`);
    expect(again).toBe(next);
  });

  it('scheduleMissingDrills：速记位答对后，在下一次普通题之后安排下一轮（连对 1/3）', () => {
    const items = normals(['a', 'b', 'c', 'd', 'e']);
    let seq = 0;
    const meta: Record<string, DrillMeta> = { b: { q: mkQ('b'), streak: 0, done: false } };
    const first = scheduleMissingDrills(items, {}, meta, 1, () => `d:${seq++}`);
    const drillKey = first[3].key;
    expect(first[3].kind).toBe('drill');
    const meta1 = { b: applyDrillAnswer(meta.b, mkQ('b'), true) };
    const afterAnswer = scheduleMissingDrills(first, { [drillKey]: { chosen: 1, correct: true } }, meta1, 3, () => `d:${seq++}`);
    expect(afterAnswer.map((it) => `${it.kind === 'drill' ? 'D' : 'N'}:${it.q.id}`)).toEqual(['N:a', 'N:b', 'N:c', 'D:b', 'N:d', 'D:b', 'N:e']);
  });

  it('scheduleMissingDrills：多道速记题轮流穿插，已连续答对 3 次的不再出现', () => {
    const items = normals(['a', 'b', 'c', 'd', 'e', 'f']);
    let seq = 0;
    const qb = mkQ('b');
    const qd = mkQ('d');
    const meta: Record<string, DrillMeta> = {
      b: { q: qb, streak: 0, done: false },
      d: { q: qd, streak: 0, done: false },
    };
    const next = scheduleMissingDrills(items, {}, meta, 1, () => `d:${seq++}`);
    expect(next.map((it) => `${it.kind === 'drill' ? 'D' : 'N'}:${it.q.id}`)).toEqual([
      'N:a',
      'N:b',
      'N:c',
      'D:b',
      'N:d',
      'D:d',
      'N:e',
      'N:f',
    ]);
    const doneMeta: Record<string, DrillMeta> = {
      b: { q: qb, streak: 3, done: true },
      d: { q: qd, streak: 1, done: false },
    };
    const afterDone = scheduleMissingDrills(items, {}, doneMeta, 1, () => `d:${seq++}`);
    expect(afterDone.filter((it) => it.kind === 'drill').map((it) => it.q.id)).toEqual(['d']);
  });

  it('scheduleMissingDrills：后面没有普通题时把速记位追加在队尾', () => {
    const items = normals(['a', 'b']);
    let seq = 0;
    const next = scheduleMissingDrills(items, {}, { b: { q: mkQ('b'), streak: 0, done: false } }, 1, () => `d:${seq++}`);
    expect(next.map((it) => `${it.kind === 'drill' ? 'D' : 'N'}:${it.q.id}`)).toEqual(['N:a', 'N:b', 'D:b']);
  });
});

describe('错题速记：连续答对计数', () => {
  it('连续答对 1→2→3 次后完成（done=true），回到正常复习', () => {
    const q = mkQ('b');
    let meta: DrillMeta | undefined;
    meta = applyDrillAnswer(meta, q, true);
    expect(meta).toMatchObject({ streak: 1, done: false });
    meta = applyDrillAnswer(meta, q, true);
    expect(meta).toMatchObject({ streak: 2, done: false });
    meta = applyDrillAnswer(meta, q, true);
    expect(meta).toMatchObject({ streak: 3, done: true });
  });

  it('中途答错：连续答对次数清零，需重新连对 3 次', () => {
    const q = mkQ('b');
    let meta = applyDrillAnswer(undefined, q, true);
    meta = applyDrillAnswer(meta, q, true);
    expect(meta.streak).toBe(2);
    meta = applyDrillAnswer(meta, q, false);
    expect(meta).toMatchObject({ streak: 0, done: false });
    meta = applyDrillAnswer(meta, q, true);
    expect(meta).toMatchObject({ streak: 1, done: false });
  });

  it('registerNormalWrong：普通题答错进入速记队列，不修改原对象；已存在的记录归零重来', () => {
    const q = mkQ('b');
    const base: Record<string, DrillMeta> = { b: { q, streak: 2, done: false } };
    const next = registerNormalWrong(base, q);
    expect(next.b).toMatchObject({ streak: 0, done: false });
    expect(base.b.streak).toBe(2);
    const fromDone = registerNormalWrong({ b: { q, streak: 3, done: true } }, q);
    expect(fromDone.b).toMatchObject({ streak: 0, done: false });
  });
});
