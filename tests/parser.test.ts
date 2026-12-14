import { describe, it, expect } from 'vitest';
import { parseQuestionsFromText } from '../shared/parser/engine';

describe('parseQuestionsFromText', () => {
  it('标准单选：题号/选项/答案/解析/章节 tag', () => {
    const text = `第一套 测试题
一、单项选择题（每题2分，共20分）
1. 在 Python 中，len([1,2,3]) 的结果是？
A. 2
B. 3
C. 4
D. 报错
答案：B
解析：len() 返回元素个数。
2. 下列哪个是不可变类型？
A. list
B. dict
C. tuple
D. set
【答案】C
【解析】tuple 不可变。
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'single', answer: 1, tag: '单项选择题', explanation: 'len() 返回元素个数。' });
    expect(questions[0].options).toEqual(['2', '3', '4', '报错']);
    expect(questions[1]).toMatchObject({ type: 'single', answer: 2, tag: '单项选择题' });
    expect(questions[1].issues).toEqual([]);
  });

  it('同行选项 + 多选答案（ACD / A、B）', () => {
    const text = `1. 以下属于可变类型的有（ ）
A. list B. tuple C. dict D. set
参考答案：ACD
解析：list/dict/set 可变。
2. 以下说法正确的有？
A. a B. b C. c D. d
答案：A、B
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'multi', answer: [0, 2, 3] });
    expect(questions[0].options).toEqual(['list', 'tuple', 'dict', 'set']);
    expect(questions[1]).toMatchObject({ type: 'multi', answer: [0, 1] });
  });

  it('判断题：无选项 与 对错选项', () => {
    const text = `1. Python 中字符串是不可变类型。
答案：对
2. 列表可以哈希。
A. 正确
B. 错误
答案：B
解析：列表不可哈希。
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'judge', answer: 0, options: ['正确', '错误'] });
    expect(questions[1]).toMatchObject({ type: 'judge', answer: 1, options: ['正确', '错误'], explanation: '列表不可哈希。' });
  });

  it('填空题：| 分隔多答案', () => {
    const text = `1. Python 中获取列表长度的函数是 ____。
答案：len() | len
解析：len() 内置函数。
2. SQL 中去除重复行的关键字是 ____。
【答案】DISTINCT
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'fill', answer: ['len()', 'len'], options: [] });
    expect(questions[1]).toMatchObject({ type: 'fill', answer: ['DISTINCT'] });
  });

  it('文末答案区（区间 + 逐题）回填缺答案的题', () => {
    const text = `1. 单选一？
A. 甲
B. 乙
2. 单选二？
A. 丙
B. 丁
3. 判断：1 等于 1。
4. 多选一？
A. a1
B. a2
C. a3
参考答案
1-2 BA
3. 对
4. AC
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(4);
    expect(questions[0]).toMatchObject({ type: 'single', answer: 1 });
    expect(questions[1]).toMatchObject({ type: 'single', answer: 0 });
    expect(questions[2]).toMatchObject({ type: 'judge', answer: 0 });
    expect(questions[3]).toMatchObject({ type: 'multi', answer: [0, 2] });
    for (const q of questions) expect(q.issues.filter((i) => i.code === 'no-answer')).toEqual([]);
  });

  it('章节标题作为 tag，块内「分类：」覆盖', () => {
    const text = `# 第一章 Python 基础
1. 题一
A. x
B. y
答案：A
分类：自定义标签
# 第二章 SQL
2. 题二
A. x
B. y
答案：B
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].tag).toBe('自定义标签');
    expect(questions[1].tag).toBe('第二章 SQL');
  });

  it('PDF 折行智能合并', () => {
    const text = `1. 在 Python 中，下面哪一项
是可变类型？
A. 元组
B. 字符串
C. 列表
D. 数字
答案：C
解析：列表是可变类型，
可以原地修改。
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0].stem).toBe('在 Python 中，下面哪一项是可变类型？');
    expect(questions[0].explanation).toBe('列表是可变类型，可以原地修改。');
    expect(questions[0].answer).toBe(2);
  });

  it('代码符号 < > & 原样保留', () => {
    const text = `1. 以下 SQL 条件写法哪个正确？
A. SELECT * FROM t WHERE a < 5
B. SELECT * FROM t WHERE a => 5
C. a & b
D. x > y
答案：A
解析：使用 a < 5，并且 a & b 为位运算。
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0].options).toEqual(['SELECT * FROM t WHERE a < 5', 'SELECT * FROM t WHERE a => 5', 'a & b', 'x > y']);
    expect(questions[0].explanation).toBe('使用 a < 5，并且 a & b 为位运算。');
  });

  it('缺答案与重复题标记 issue', () => {
    const text = `1. 重复题？
A. 1
B. 2
2. 重复题？
A. 1
B. 2
答案：A
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].issues.map((i) => i.code)).toContain('no-answer');
    expect(questions[1].issues.map((i) => i.code)).toContain('duplicate');
    expect(questions[1].answer).toBe(0);
  });

  it('解析中的数字步骤不误切下一题', () => {
    const text = `1. 第一步做什么？
A. 甲
B. 乙
答案：A
解析：
1. 先打开文件
2. 再读取内容
2. 第二题？
A. 丙
B. 丁
答案：B
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].stem).toBe('第一步做什么？');
    expect(questions[0].explanation).toContain('先打开文件');
    expect(questions[0].explanation).toContain('再读取内容');
    expect(questions[1].stem).toBe('第二题？');
    expect(questions[1].answer).toBe(1);
  });

  it('无题号文档按选项组兜底切题', () => {
    const text = `下列哪个是 Python 关键字？
A. foo
B. def
C. bar
D. baz
答案：B
解析：def 是关键字。

下列哪个是可变类型？
A. tuple
B. str
C. list
答案：C
`;
    const { questions, warnings } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'single', answer: 1 });
    expect(questions[1]).toMatchObject({ type: 'single', answer: 2 });
    expect(warnings.join('')).toContain('题号');
  });

  it('「第N题」与「(N)」题号格式', () => {
    const text = `第1题 下列关于字典的说法正确的是
A. 键可以是列表
B. 键必须可哈希
答案：B
(2) 下列哪个不是 Python 内置类型？
A. int
B. str
C. array
D. list
答案：C
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ answer: 1 });
    expect(questions[1]).toMatchObject({ answer: 2 });
  });

  it('题干中内嵌（答案：B）也能提取', () => {
    const text = `1. 1+1 等于几？（答案：B）
A. 1
B. 2
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0].answer).toBe(1);
    expect(questions[0].stem).toBe('1+1 等于几？');
  });

  it('题型标题提供题型推断（判断题/填空题）', () => {
    const text = `一、判断题
1. Python 是解释型语言。
答案：对
二、填空题
2. 列表用 ____ 表示。
答案：[ ]
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ type: 'judge', answer: 0, tag: '判断题' });
    expect(questions[1]).toMatchObject({ type: 'fill', answer: ['[ ]'], tag: '填空题' });
  });

  it('题型标记与分类标记', () => {
    const text = `1. 以下属于数据库的是？
题型：多选
A. MySQL
B. Redis
C. Excel
答案：AB
分类：数据库
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0]).toMatchObject({ type: 'multi', answer: [0, 1], tag: '数据库' });
  });

  it('答案与解析写在同一行', () => {
    const text = `1. 哪个是 Python 的包管理工具？
A. pip
B. npm
C. maven
D. apt
答案：A 解析：pip 是 Python 的包管理工具。
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0].answer).toBe(0);
    expect(questions[0].explanation).toBe('pip 是 Python 的包管理工具。');
  });

  it('选项换行续行合并', () => {
    const text = `1. 列表推导式 [x*2 for x in range(5) if x % 2 == 1] 的输出是？
A. [0, 2, 4, 6, 8]
B. [2,
6]
C. [1, 3]
D. [2, 4, 6]
答案：B
`;
    const { questions } = parseQuestionsFromText(text);
    expect(questions[0].options[1]).toBe('[2, 6]');
    expect(questions[0].answer).toBe(1);
  });

  it('空文本返回 warning；少于有效信息时仍产出 issue', () => {
    expect(parseQuestionsFromText('   \n  ').questions).toEqual([]);
    const r = parseQuestionsFromText('1. 只有题干没有选项和答案\n2. 第二题\n');
    expect(r.questions.length).toBeGreaterThanOrEqual(1);
    expect(r.questions[0].issues.length).toBeGreaterThan(0);
  });
});
