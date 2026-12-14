import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseUploadedFile, decodeBuffer, pptxXmlToText, decodeEntities } from '../electron/server/parseFile';

const FIX = path.resolve(__dirname, '..', 'fixtures');
const noAi = { enabled: false, baseUrl: '', apiKey: '', model: '' };

beforeAll(() => {
  if (!fs.existsSync(path.join(FIX, 'sample.pdf'))) {
    throw new Error('fixtures 不存在，请先运行 npm run fixtures');
  }
});

describe('decodeBuffer', () => {
  it('识别 GBK 与 UTF-8', () => {
    const gbk = decodeBuffer(fs.readFileSync(path.join(FIX, 'sample_gbk.txt')));
    expect(gbk.encoding).toBe('gb18030');
    expect(gbk.text).toContain('字典类型');
    const utf = decodeBuffer(Buffer.from('\uFEFF你好，世界', 'utf8'));
    expect(utf.encoding).toBe('utf-8');
    expect(utf.text).toContain('你好');
    const utf16 = decodeBuffer(Buffer.from([0xff, 0xfe, 0x60, 0x4f, 0x7d, 0x59]));
    expect(utf16.encoding).toBe('utf-16le');
    expect(utf16.text).toBe('你好');
  });
});

describe('pptxXmlToText / decodeEntities', () => {
  it('解析段落与实体', () => {
    const xml =
      '<?xml version="1.0"?><p:sld><a:p><a:r><a:t>1. a &lt; b &amp; c</a:t></a:r><a:br/></a:p><a:p><a:r><a:t>第二行</a:t></a:r></a:p></p:sld>';
    expect(pptxXmlToText(xml)).toBe('1. a < b & c\n第二行');
    expect(decodeEntities('&lt;p&gt; &#x4e2d;&#25991; &quot;x&quot;')).toBe('<p> 中文 "x"');
  });
});

describe('parseUploadedFile 真实样张', () => {
  it('PDF：题型标题/答案/解析/多选/判断/填空', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample.pdf'));
    const r = await parseUploadedFile('sample.pdf', buf, 'local', noAi);
    expect(r.fileType).toBe('pdf');
    expect(r.engine).toBe('local');
    expect(r.questions.length).toBe(5);
    const types = r.questions.map((q) => q.type);
    expect(types).toEqual(['single', 'single', 'multi', 'judge', 'fill']);
    expect(r.questions[0].answer).toBe(1);
    expect(r.questions[0].stem).toContain('len([1,2,3])');
    expect(r.questions[1].answer).toBe(2);
    expect(r.questions[2].answer).toEqual([0, 2, 3]);
    expect(r.questions[3].answer).toBe(0);
    expect(r.questions[4].answer).toEqual(['DISTINCT']);
    expect(r.questions[0].explanation).toContain('len()');
    for (const q of r.questions) expect(q.issues, `${q.stem} ${JSON.stringify(q.issues)}`).toEqual([]);
  });

  it('DOCX：mammoth 提取 + 章节 tag + 各题型', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample.docx'));
    const r = await parseUploadedFile('sample.docx', buf, 'local', noAi);
    expect(r.questions.length).toBe(4);
    expect(r.questions.map((q) => q.type)).toEqual(['single', 'single', 'judge', 'fill']);
    expect(r.questions[0]).toMatchObject({ answer: 1, tag: '第一章 SQL 基础' });
    expect(r.questions[0].options).toEqual(['UNIQUE', 'DISTINCT', 'ONLY', 'FILTER']);
    expect(r.questions[1].options[1]).toBe('WHERE 在分组前过滤行，HAVING 在分组后过滤聚合结果');
    expect(r.questions[2].answer).toBe(0);
    expect(r.questions[3].answer).toEqual(['COALESCE', 'COALESCE()']);
  });

  it('PPTX：多页 slide 文本提取', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample.pptx'));
    const r = await parseUploadedFile('sample.pptx', buf, 'local', noAi);
    expect(r.questions.length).toBe(4);
    expect(r.questions.map((q) => q.type)).toEqual(['single', 'single', 'judge', 'fill']);
    expect(r.questions[0].answer).toBe(1);
    expect(r.questions[1].answer).toBe(0);
    expect(r.questions[2].answer).toBe(0);
    expect(r.questions[3].answer).toEqual(['None']);
  });

  it('GBK TXT：编码识别 + 解析', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample_gbk.txt'));
    const r = await parseUploadedFile('sample_gbk.txt', buf, 'local', noAi);
    expect(r.questions.length).toBe(2);
    expect(r.questions[0].answer).toBe(1);
    expect(r.questions[0].stem).toContain('字典类型');
    expect(r.questions[1].type).toBe('judge');
    expect(r.questions[1].answer).toBe(1);
  });

  it('含 < > & 符号的 UTF-8 文本原样保留', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample_symbols.txt'));
    const r = await parseUploadedFile('sample_symbols.txt', buf, 'local', noAi);
    expect(r.questions.length).toBe(1);
    expect(r.questions[0].options).toEqual(['<p>', '<div>', '<span>', '<br>']);
    expect(r.questions[0].explanation).toContain('<p> 表示段落');
    expect(r.questions[0].explanation).toContain('a < b && b > c');
    expect(r.questions[0].tag).toBe('简答练习');
  });

  it('CSV：结构化模板导入', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'custom.csv'));
    const r = await parseUploadedFile('custom.csv', buf, 'local', noAi);
    expect(r.questions.map((q) => q.type)).toEqual(['multi', 'judge', 'fill', 'single']);
    expect(r.questions[0].answer).toEqual([0, 2, 3]);
    expect(r.questions[1].answer).toBe(0);
    expect(r.questions[2].answer).toEqual(['len()', 'len']);
    expect(r.questions[3].answer).toBe(1);
  });

  it('不支持的格式给出明确错误', async () => {
    await expect(parseUploadedFile('old.doc', Buffer.from('x'), 'local', noAi)).rejects.toThrow('.doc');
    await expect(parseUploadedFile('pic.png', Buffer.from('x'), 'local', noAi)).rejects.toThrow('暂不支持');
    await expect(parseUploadedFile('empty.txt', Buffer.from('   '), 'local', noAi)).rejects.toThrow('文本');
  });

  it('AI 未配置时提示并回退本地规则', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample_gbk.txt'));
    const r = await parseUploadedFile('sample_gbk.txt', buf, 'ai', noAi);
    expect(r.engine).toBe('local');
    expect(r.questions.length).toBe(2);
    expect(r.warnings.join('')).toContain('本地规则');
  });
});
