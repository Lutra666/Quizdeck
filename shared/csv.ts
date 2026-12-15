import type { ParsedQuestion, ParseIssue, Question, QuestionType } from './types';
import { LETTERS } from './constants';
import { newId } from './grade';
import { interpretAnswer, typeHintFromText } from './parser/engine';

export function parseCSV(textIn: string): string[][] {
  const text = String(textIn ?? '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let val = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        val += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        val += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(val.trim());
      val = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(val.trim());
      rows.push(row);
      row = [];
      val = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(val.trim());
      rows.push(row);
      row = [];
      val = '';
    } else {
      val += ch;
    }
  }
  if (val.length || row.length) {
    row.push(val.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ''));
}

function normHeader(h: string): string {
  return h.replace(/\s+/g, '').replace(/[（(].*?[)）]/g, '').toLowerCase();
}

function colIndex(headers: string[], aliases: string[]): number {
  for (let i = 0; i < headers.length; i++) {
    const h = normHeader(headers[i]);
    if (aliases.some((a) => h === a || h.includes(a))) return i;
  }
  return -1;
}

const TYPE_HINTS: Record<string, QuestionType> = {
  单选: 'single',
  单项选择: 'single',
  单选题: 'single',
  多选: 'multi',
  多项选择: 'multi',
  多选题: 'multi',
  不定项: 'multi',
  判断: 'judge',
  判断题: 'judge',
  填空: 'fill',
  填空题: 'fill',
};

function parseTypeCell(s: string): QuestionType | null {
  const t = (s || '').trim();
  if (!t) return null;
  if (TYPE_HINTS[t]) return TYPE_HINTS[t];
  return typeHintFromText(t);
}

export function makeQuestionFromFields(f: {
  typeHint: QuestionType | null;
  stem: string;
  options: string[];
  answerRaw: string;
  explanation: string;
  tag: string;
  number?: number;
}): ParsedQuestion {
  const issues: ParseIssue[] = [];
  const stem = f.stem.trim();
  if (!stem) issues.push({ code: 'no-stem', message: '缺少题干' });
  let options = f.options.map((o) => o.trim());
  while (options.length && options[options.length - 1] === '') options.pop();
  const interp = interpretAnswer(f.answerRaw, options, f.typeHint);
  if (interp.issue) issues.push(interp.issue);
  if ((interp.type === 'single' || interp.type === 'multi') && interp.options.length < 2) {
    issues.push({ code: 'few-options', message: `选项不足（识别到 ${interp.options.length} 个）` });
  }
  return {
    id: newId('q'),
    number: f.number ?? 0,
    type: interp.type,
    stem,
    options: interp.type === 'fill' ? [] : interp.type === 'judge' ? ['正确', '错误'] : interp.options,
    answer: interp.answer,
    explanation: f.explanation.trim(),
    tag: f.tag.trim() || '未分类',
    issues,
  };
}

export function csvToQuestions(textIn: string): { questions: ParsedQuestion[]; warnings: string[] } {
  const rows = parseCSV(textIn);
  const warnings: string[] = [];
  const questions: ParsedQuestion[] = [];
  if (!rows.length) return { questions, warnings: ['CSV 内容为空'] };

  const headers = rows[0].map((h) => h.trim());
  const hasHeader = headers.some((h) => /题目|题干|问题/.test(h));
  let idx = {
    type: -1,
    stem: 0,
    optStart: 1,
    answer: 5,
    explanation: 6,
    tag: 7,
  };
  let optCols: number[] = [1, 2, 3, 4];

  if (hasHeader) {
    idx = {
      type: colIndex(headers, ['题型', '类型']),
      stem: colIndex(headers, ['题目', '题干', '问题']),
      optStart: -1,
      answer: colIndex(headers, ['正确答案', '答案']),
      explanation: colIndex(headers, ['解析', '答案解析']),
      tag: colIndex(headers, ['分类标签', '分类', '标签', '知识点']),
    };
    optCols = [];
    headers.forEach((h, i) => {
      if (/^选项[A-F]$/i.test(normHeader(h).toUpperCase())) optCols.push(i);
    });
    if (!optCols.length) {
      // permissive: columns named 选项1..选项6
      headers.forEach((h, i) => {
        if (/^选项[1-6]$/.test(normHeader(h))) optCols.push(i);
      });
    }
    if (idx.stem < 0) {
      warnings.push('未找到「题目」列，无法解析');
      return { questions, warnings };
    }
  } else {
    optCols = [1, 2, 3, 4];
  }

  for (let r = hasHeader ? 1 : 0; r < rows.length; r++) {
    const row = rows[r];
    const lineNo = r + 1;
    const stem = idx.stem >= 0 ? row[idx.stem] ?? '' : '';
    if (!stem.trim() && row.every((c) => !c.trim())) continue;
    const typeHint = idx.type >= 0 ? parseTypeCell(row[idx.type] ?? '') : null;
    const options = optCols.map((c) => (c >= 0 ? row[c] ?? '' : '')).filter((s, i, arr) => {
      const t = s.trim();
      if (t) return true;
      return arr.slice(i + 1).some((x) => x.trim() !== '');
    });
    const answerRaw = idx.answer >= 0 ? row[idx.answer] ?? '' : '';
    const explanation = idx.explanation >= 0 ? row[idx.explanation] ?? '' : '';
    const tag = idx.tag >= 0 ? row[idx.tag] ?? '' : '';
    const q = makeQuestionFromFields({ typeHint, stem, options, answerRaw, explanation, tag, number: questions.length + 1 });
    if (q.issues.length) {
      warnings.push(`第 ${lineNo} 行：${q.issues.map((i) => i.message).join('；')}`);
    }
    if (!q.stem && q.issues.some((i) => i.code === 'no-stem')) continue;
    questions.push(q);
  }
  if (!questions.length) warnings.push('未解析到有效题目');
  return { questions, warnings };
}

export function escapeCSVCell(v: string): string {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function answerToText(q: Question): string {
  if (q.answer === null || q.answer === undefined) return '';
  if (q.type === 'single') return LETTERS[Number(q.answer)] ?? '';
  if (q.type === 'judge') return Number(q.answer) === 0 ? '正确' : '错误';
  if (q.type === 'multi') return (q.answer as number[]).map((i) => LETTERS[i] ?? '').join('');
  if (q.type === 'fill') return (q.answer as string[]).join(' | ');
  return '';
}

export function questionsToCSV(qs: Question[]): string {
  const header = ['题型', '题目', '选项A', '选项B', '选项C', '选项D', '选项E', '选项F', '正确答案', '解析', '分类标签'];
  const typeName: Record<QuestionType, string> = { single: '单选', multi: '多选', judge: '判断', fill: '填空' };
  const rows: string[][] = [header];
  for (const q of qs) {
    const opts = [0, 1, 2, 3, 4, 5].map((i) => q.options[i] ?? '');
    rows.push([typeName[q.type], q.stem, ...opts, answerToText(q), q.explanation, q.tag]);
  }
  return '\uFEFF' + rows.map((r) => r.map(escapeCSVCell).join(',')).join('\r\n');
}

export function questionsToAnkiCSV(qs: Question[]): string {
  const rows: string[][] = [['正面问题', '背面答案与解析', '分类标签']];
  for (const q of qs) {
    let ans = '';
    if (q.type === 'fill') {
      ans = `答案：${(q.answer as string[] | null)?.join(' / ') ?? ''}`;
    } else {
      const letters = q.type === 'multi'
        ? (q.answer as number[]).map((i) => LETTERS[i]).join('')
        : LETTERS[Number(q.answer)];
      const texts = q.type === 'multi'
        ? (q.answer as number[]).map((i) => `${LETTERS[i]}. ${q.options[i]}`).join('；')
        : `${letters}. ${q.options[Number(q.answer)] ?? ''}`;
      ans = texts;
    }
    if (q.explanation) ans += `｜解析：${q.explanation}`;
    rows.push([q.stem, ans, q.tag]);
  }
  return '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

/** 生成可打印/阅读的错题卷（Markdown）：前半部分为题目，后半部分为参考答案与解析 */
export function questionsToWrongPaper(qs: Question[]): string {
  const typeName: Record<QuestionType, string> = { single: '单选', multi: '多选', judge: '判断', fill: '填空' };
  const lines: string[] = [`# 错题卷（${qs.length} 题）`, ''];
  qs.forEach((q, i) => {
    lines.push(`## ${i + 1}. ${q.stem.replace(/\s*\n\s*/g, ' ')}`);
    if (q.type !== 'fill' && q.options.length) {
      q.options.forEach((o, k) => lines.push(`- ${LETTERS[k]}. ${o}`));
    }
    lines.push(`- 题型：${typeName[q.type]} · 分类：${q.tag || '未分类'}`);
    lines.push('');
  });
  lines.push('---', '', '# 参考答案与解析', '');
  qs.forEach((q, i) => {
    lines.push(`**${i + 1}. 答案：${answerToText(q)}**`);
    lines.push(`解析：${q.explanation ? q.explanation.replace(/\s*\n\s*/g, ' ') : '暂无解析'}`);
    lines.push('');
  });
  return lines.join('\n');
}
