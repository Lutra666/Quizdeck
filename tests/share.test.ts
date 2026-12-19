import { describe, it, expect } from 'vitest';
import {
  BANK_SHARE_APP,
  BANK_SHARE_VERSION,
  buildBankSharePackage,
  parseBankSharePackage,
  uniqueBankName,
} from '../shared/share';
import type { Question } from '../shared/types';

const q: Question = {
  id: 'q1',
  type: 'single',
  stem: '整数规划题干',
  options: ['甲', '乙'],
  answer: 1,
  explanation: '解析内容',
  tag: '整数规划',
};

describe('题库分享包：构建与解析', () => {
  it('构建：只含题库名称、出处与题目（副本），不含记录/设备等字段', () => {
    const pkg = buildBankSharePackage({ name: ' 运筹题库 ', source: '期末资料', questions: [q] }, 1700000000000);
    expect(pkg).toEqual({
      app: BANK_SHARE_APP,
      version: BANK_SHARE_VERSION,
      exportedAt: 1700000000000,
      bank: {
        name: '运筹题库',
        source: '期末资料',
        questions: [q],
      },
    });
    expect(pkg.bank.questions[0]).not.toBe(q);
    expect(pkg.bank.questions[0].options).not.toBe(q.options);
    const text = JSON.stringify(pkg);
    expect(text).not.toContain('records');
    expect(text).not.toContain('favIds');
    expect(text).not.toContain('progress');
  });

  it('解析有效分享包：返回题库名称、出处与题目', () => {
    const pkg = buildBankSharePackage({ name: '运筹题库', source: '期末资料', questions: [q, { ...q, id: 'q2' }] });
    const r = parseBankSharePackage(pkg);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.name).toBe('运筹题库');
      expect(r.source).toBe('期末资料');
      expect(r.questions).toHaveLength(2);
    }
  });

  it('解析：缺少名称回退为「分享题库」，缺少出处为 undefined', () => {
    const r = parseBankSharePackage({ app: 'quizdeck-bank', version: 1, bank: { questions: [q] } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.name).toBe('分享题库');
      expect(r.source).toBeUndefined();
    }
  });

  it('解析非法内容：返回明确错误', () => {
    expect(parseBankSharePackage(null).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck', version: 1, banks: [] }).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck-bank', version: 99, bank: { questions: [q] } }).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck-bank', version: 1 }).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck-bank', version: 1, bank: { questions: 'x' } }).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck-bank', version: 1, bank: { questions: [] } }).ok).toBe(false);
    expect(parseBankSharePackage({ app: 'quizdeck-bank', version: 1, bank: { questions: [null, 1] } }).ok).toBe(false);
  });

  it('重名处理：原名 → 原名（导入）→ 原名（导入 2）', () => {
    expect(uniqueBankName('运筹题库', ['内置题库'])).toBe('运筹题库');
    expect(uniqueBankName('运筹题库', ['运筹题库'])).toBe('运筹题库（导入）');
    expect(uniqueBankName('运筹题库', ['运筹题库', '运筹题库（导入）'])).toBe('运筹题库（导入 2）');
    expect(uniqueBankName('  ', [])).toBe('分享题库');
  });
});
