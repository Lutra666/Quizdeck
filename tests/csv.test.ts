import { describe, it, expect } from 'vitest';
import { parseCSV, csvToQuestions, questionsToCSV, questionsToAnkiCSV, questionsToWrongPaper, answerToText } from '../shared/csv';
import type { Question } from '../shared/types';

describe('parseCSV', () => {
  it('处理引号、逗号、换行与转义引号', () => {
    const rows = parseCSV('\uFEFFa,b,c\r\n"x,1","he said ""hi""","line1\nline2"\r\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x,1', 'he said "hi"', 'line1\nline2'],
    ]);
  });
});

describe('csvToQuestions', () => {
  it('旧 8 列模板（无题型）全部按单选解析', () => {
    const csv = [
      '题目,选项A,选项B,选项C,选项D,正确答案,解析,分类标签',
      'Python 取长度用哪个函数？,size(),len(),count(),length(),B,len() 返回元素个数。,Python基础',
      'SQL 去重关键字？,UNIQUE,DISTINCT,ONLY,FILTER,B,SELECT DISTINCT 用于去重。,SQL查询',
    ].join('\n');
    const { questions, warnings } = csvToQuestions(csv);
    expect(warnings).toEqual([]);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'single', answer: 1, tag: 'Python基础' });
    expect(questions[0].options).toEqual(['size()', 'len()', 'count()', 'length()']);
    expect(questions[1].answer).toBe(1);
  });

  it('新模板：多选/判断/填空 + 非法行告警', () => {
    const csv = [
      '题型,题目,选项A,选项B,选项C,选项D,正确答案,解析,分类标签',
      '多选,以下可变类型有哪些？,list,tuple,dict,set,"A,C,D",解析文本,Python基础',
      '判断,字符串是不可变类型。,正确,错误,,,对,,Python基础',
      '填空,获取列表长度的函数是____。,,,,,len() | len,,Python基础',
      '单选,这题缺答案？,a,b,c,d,,,无解析,Python基础',
    ].join('\n');
    const { questions, warnings } = csvToQuestions(csv);
    expect(questions).toHaveLength(4);
    expect(questions[0]).toMatchObject({ type: 'multi', answer: [0, 2, 3] });
    expect(questions[1]).toMatchObject({ type: 'judge', answer: 0, options: ['正确', '错误'] });
    expect(questions[2]).toMatchObject({ type: 'fill', answer: ['len()', 'len'], options: [] });
    expect(questions[3].answer).toBeNull();
    expect(questions[3].issues.map((i) => i.code)).toContain('no-answer');
    expect(warnings.some((w) => w.includes('第 5 行'))).toBe(true);
  });

  it('向后兼容：8 列但含题型列时也能按表头映射', () => {
    const csv = [
      '题型,题目,选项A,选项B,正确答案,解析,分类标签',
      '判断,1 等于 1。,,,对,显然,数学',
    ].join('\n');
    const { questions } = csvToQuestions(csv);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ type: 'judge', answer: 0 });
  });
});

describe('questionsToCSV round-trip', () => {
  it('导出后可重新导入并保持题型与答案', () => {
    const qs: Question[] = [
      { id: '1', type: 'single', stem: '含,逗号 和"引号"', options: ['a', 'b', 'c', 'd'], answer: 2, explanation: '解析', tag: 'T1' },
      { id: '2', type: 'multi', stem: '多选', options: ['a', 'b', 'c', 'd'], answer: [0, 3], explanation: '', tag: 'T1' },
      { id: '3', type: 'judge', stem: '判断', options: ['正确', '错误'], answer: 1, explanation: 'e', tag: 'T2' },
      { id: '4', type: 'fill', stem: '填空', options: [], answer: ['x', 'z'], explanation: '', tag: 'T3' },
    ];
    const csv = questionsToCSV(qs);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const back = csvToQuestions(csv);
    expect(back.questions.map((q) => q.type)).toEqual(['single', 'multi', 'judge', 'fill']);
    expect(back.questions[0]).toMatchObject({ answer: 2, stem: '含,逗号 和"引号"' });
    expect(back.questions[1].answer).toEqual([0, 3]);
    expect(back.questions[2].answer).toBe(1);
    expect(back.questions[3].answer).toEqual(['x', 'z']);
  });
});

describe('answerToText / questionsToAnkiCSV', () => {
  it('各题型答案文本', () => {
    expect(answerToText({ id: '1', type: 'single', stem: '', options: ['a', 'b'], answer: 1, explanation: '', tag: '' })).toBe('B');
    expect(answerToText({ id: '1', type: 'multi', stem: '', options: ['a', 'b', 'c'], answer: [0, 2], explanation: '', tag: '' })).toBe('AC');
    expect(answerToText({ id: '1', type: 'judge', stem: '', options: ['正确', '错误'], answer: 0, explanation: '', tag: '' })).toBe('正确');
    expect(answerToText({ id: '1', type: 'fill', stem: '', options: [], answer: ['k1', 'k2'], explanation: '', tag: '' })).toBe('k1 | k2');
  });
  it('Anki 导出含正面/背面/标签', () => {
    const csv = questionsToAnkiCSV([
      { id: '1', type: 'single', stem: '题干', options: ['a', 'b'], answer: 0, explanation: '解释', tag: 'T' },
    ]);
    expect(csv).toContain('正面问题');
    expect(csv).toContain('"题干"');
    expect(csv).toContain('A. a｜解析：解释');
  });
});

describe('questionsToWrongPaper（错题卷 Markdown）', () => {
  it('前半部分为题目（不含答案），后半部分为答案与解析', () => {
    const md = questionsToWrongPaper([
      { id: '1', type: 'single', stem: '题干一', options: ['甲', '乙'], answer: 1, explanation: '因为乙', tag: 'T' },
      { id: '2', type: 'fill', stem: '填空题干', options: [], answer: ['答案A'], explanation: '', tag: 'T' },
    ]);
    const [paper, answers] = md.split('# 参考答案与解析');
    expect(paper).toContain('# 错题卷（2 题）');
    expect(paper).toContain('## 1. 题干一');
    expect(paper).toContain('- A. 甲');
    expect(paper).not.toContain('因为乙');
    expect(answers).toContain('**1. 答案：B**');
    expect(answers).toContain('解析：因为乙');
    expect(answers).toContain('**2. 答案：答案A**');
    expect(answers).toContain('解析：暂无解析');
  });
});
