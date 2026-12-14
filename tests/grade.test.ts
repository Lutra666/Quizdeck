import { describe, it, expect } from 'vitest';
import { normalizeFill, gradeAnswer, hasValidAnswer, stemKey } from '../shared/grade';
import type { Question } from '../shared/types';

const q = (p: Partial<Question>): Question => ({
  id: 't',
  type: 'single',
  stem: 's',
  options: ['a', 'b', 'c', 'd'],
  answer: 1,
  explanation: '',
  tag: 't',
  ...p,
});

describe('normalizeFill', () => {
  it('全角转半角、小写、合并空白', () => {
    expect(normalizeFill('  ＤＦ．isna（ ） ')).toBe('df.isna( )');
    expect(normalizeFill('ＬＥＮ()')).toBe('len()');
    expect(normalizeFill('  Hello   World ')).toBe('hello world');
    expect(normalizeFill('　全角空格　')).toBe('全角空格');
  });
});

describe('gradeAnswer', () => {
  it('单选/判断：下标相等', () => {
    expect(gradeAnswer(q({}), 1)).toBe(true);
    expect(gradeAnswer(q({}), 0)).toBe(false);
    expect(gradeAnswer(q({ type: 'judge', options: ['正确', '错误'], answer: 0 }), 0)).toBe(true);
    expect(gradeAnswer(q({ type: 'judge', options: ['正确', '错误'], answer: 0 }), '0')).toBe(false);
  });
  it('多选：集合完全相等，与顺序无关', () => {
    const m = q({ type: 'multi', answer: [0, 2, 3] });
    expect(gradeAnswer(m, [3, 0, 2])).toBe(true);
    expect(gradeAnswer(m, [0, 2])).toBe(false);
    expect(gradeAnswer(m, [0, 1, 2, 3])).toBe(false);
    expect(gradeAnswer(m, [])).toBe(false);
    expect(gradeAnswer(m, 0)).toBe(false);
  });
  it('填空：归一化后任意答案匹配', () => {
    const f = q({ type: 'fill', options: [], answer: ['len()', 'len'] });
    expect(gradeAnswer(f, ' LEN() ')).toBe(true);
    expect(gradeAnswer(f, 'ＬＥＮ')).toBe(true);
    expect(gradeAnswer(f, 'len')).toBe(true);
    expect(gradeAnswer(f, 'len(a)')).toBe(false);
    expect(gradeAnswer(f, '   ')).toBe(false);
  });
  it('无答案的题一律判错', () => {
    expect(gradeAnswer(q({ answer: null }), 1)).toBe(false);
  });
});

describe('stemKey', () => {
  it('忽略空白与标点、大小写，用于重复题检测', () => {
    expect(stemKey(' 如下 哪个是 Python 关键字？ ')).toBe(stemKey('如下哪个是python关键字'));
    expect(stemKey('A. 选项（一），测试。')).toBe('a选项一测试');
    expect(stemKey('完全不同')).not.toBe(stemKey('题干一样'));
  });
});

describe('hasValidAnswer', () => {
  it('校验各题型答案有效性', () => {
    expect(hasValidAnswer(q({}))).toBe(true);
    expect(hasValidAnswer(q({ answer: 9 }))).toBe(false);
    expect(hasValidAnswer(q({ type: 'multi', answer: [0, 4] }))).toBe(false);
    expect(hasValidAnswer(q({ type: 'multi', answer: [] }))).toBe(false);
    expect(hasValidAnswer(q({ type: 'fill', options: [], answer: ['x'] }))).toBe(true);
    expect(hasValidAnswer(q({ type: 'fill', options: [], answer: [''] }))).toBe(false);
    expect(hasValidAnswer(q({ answer: null }))).toBe(false);
  });
});
