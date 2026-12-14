import type { ParsedQuestion, ParseIssue, QuestionType } from '../types';
import { normalizeLines, smartJoinLines } from './normalize';
import { newId } from '../grade';

export interface ParseOutput {
  questions: ParsedQuestion[];
  warnings: string[];
}

interface Block {
  number: number;
  lines: string[];
  majorTag: string;
  minorTag: string;
  typeHint: QuestionType | null;
}

const TYPE_ONLY_RE =
  /^(?:单项选择题|多项选择题|不定项选择题|单选题|多选题|判断题|填空题|选择题|单选|多选|判断|填空|单选部分|多选部分|判断部分|填空部分)$/;

const ANS_RE =
  /^\s*[【\[]?\s*(?:参考答案|正确答案|标准答案|答案与解析|答案及解析|答案)\s*(?:[】\]]\s*[:：]?|[:：]|\s+|$)(.*)$/;
const EXP_RE = /^\s*[【\[]?\s*(?:答案解析|试题解析|解析|详解|解答)\s*(?:[】\]]\s*[:：]?|[:：]|\s+|$)(.*)$/;
const EXP_INLINE_RE = /[【\[]?\s*(?:答案解析|试题解析|解析|详解|解答)\s*(?:[】\]]\s*[:：]?|[:：])\s*/;
const TYPE_RE = /^\s*[【\[]?\s*(?:题型|类型)\s*(?:[】\]]\s*[:：]?|[:：])\s*(.*)$/;
const CAT_RE = /^\s*[【\[]?\s*(?:分类|标签|类别|知识点)\s*(?:[】\]]\s*[:：]?|[:：])\s*(.*)$/;

export function typeHintFromText(t: string): QuestionType | null {
  if (/多项选择|多选|不定项/.test(t)) return 'multi';
  if (/单项选择|单选/.test(t)) return 'single';
  if (/判断/.test(t)) return 'judge';
  if (/填空/.test(t)) return 'fill';
  return null;
}

function matchQuestionStart(line: string): { n: number; rest: string } | null {
  let m = /^\s*(\d{1,3})(\s*)([.．、:：)）])(\s*)(.*)$/.exec(line);
  if (m) {
    const sep = m[3];
    const rest = m[5] ?? '';
    const isDot = sep === '.' || sep === '．' || sep === ':' || sep === '：';
    const decimal = isDot && m[4] === '' && /^\d/.test(rest);
    if (!decimal) return { n: Number(m[1]), rest: rest.trim() };
  }
  m = /^\s*[（(]\s*(\d{1,3})\s*[)）]\s*(.*)$/.exec(line);
  if (m) return { n: Number(m[1]), rest: (m[2] ?? '').trim() };
  m = /^\s*第\s*(\d{1,3})\s*题\s*[.．、:：]?\s*(.*)$/.exec(line);
  if (m) return { n: Number(m[1]), rest: (m[2] ?? '').trim() };
  m = /^\s*(\d{1,3})\s+(.*)$/.exec(line);
  if (m) {
    const rest = (m[2] ?? '').trim();
    if (rest.length >= 2) return { n: Number(m[1]), rest };
  }
  return null;
}

function headingInfo(line: string): { tag: string; typeHint: QuestionType | null } | null {
  let text = '';
  let m = /^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$/.exec(line);
  if (m) text = m[1];
  if (!text) {
    m = /^\s*([一二三四五六七八九十百]+)\s*[、.．]\s*(.+)$/.exec(line);
    if (m) text = m[2];
  }
  if (!text) {
    m = /^\s*[（(]\s*([一二三四五六七八九十百]+)\s*[)）]\s*(.+)$/.exec(line);
    if (m) text = m[2];
  }
  if (!text) {
    m = /^\s*(第\s*[一二三四五六七八九十百\d]+\s*[章节部分篇讲单元])\s*[：:、.\s]*(.*)$/.exec(line);
    if (m) text = m[2] ? `${m[1]} ${m[2]}` : m[1];
  }
  if (!text) return null;
  if (text.length > 48) return null;
  if (/[A-F]\s*[.．、:：)）]/.test(text) && /[B-F]\s*[.．、:：)）]/.test(text)) return null;
  let cleaned = text.replace(/^#+\s*/, '').trim();
  cleaned = cleaned.replace(/[（(][^（）()]*[)）]\s*$/, '').trim();
  cleaned = cleaned.replace(/[：:]\s*$/, '').trim();
  if (!cleaned) return null;
  return { tag: cleaned, typeHint: typeHintFromText(`${text} ${cleaned}`) };
}

function acceptNumber(n: number, last: number): boolean {
  if (!Number.isInteger(n) || n <= 0) return false;
  if (last === 0) return n <= 10;
  if (n === last + 1) return true;
  if (n > last + 1 && n <= last + 4) return true;
  return false;
}

const MARKER_LINE_RE =
  /^\s*[【\[]?\s*(?:参考答案|正确答案|标准答案|答案与解析|答案及解析|答案|答案解析|试题解析|解析|详解|解答)\s*(?:[】\]]\s*[:：]?|[:：]|\s+|$)/;

function looksLikeQuestionStart(lines: string[], i: number, rest: string): boolean {
  if (/[？?]/.test(rest)) return true;
  if (/(_{2,}|（\s*）|\(\s*\))/.test(rest)) return true;
  for (let k = i + 1; k < Math.min(lines.length, i + 8); k++) {
    const t = lines[k].trim();
    if (!t) continue;
    if (/^A\s*[.．、:：)）]/.test(t) || /^A\s+\S/.test(t)) return true;
    if (matchQuestionStart(t)) return false;
    if (ANS_RE.test(t) || EXP_RE.test(t)) return true;
  }
  return false;
}

function splitNumbered(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  let curHasMarker = false;
  let lastNum = 0;
  let majorTag = '';
  let minorTag = '';
  let typeHint: QuestionType | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      if (cur) cur.lines.push('');
      continue;
    }
    const qs = matchQuestionStart(line);
    const heading = headingInfo(line);
    if (heading && !(qs && acceptNumber(qs.n, lastNum))) {
      if (cur) {
        blocks.push(cur);
        cur = null;
        curHasMarker = false;
      }
      lastNum = 0;
      typeHint = null;
      if (TYPE_ONLY_RE.test(heading.tag)) {
        minorTag = heading.tag;
        typeHint = heading.typeHint;
      } else {
        majorTag = heading.tag;
        minorTag = '';
        if (heading.typeHint) typeHint = heading.typeHint;
      }
      continue;
    }
    if (qs && acceptNumber(qs.n, lastNum)) {
      const needCheck = cur !== null && curHasMarker;
      if (!needCheck || looksLikeQuestionStart(lines, i, qs.rest)) {
        if (cur) blocks.push(cur);
        cur = { number: qs.n, lines: qs.rest ? [qs.rest] : [], majorTag, minorTag, typeHint };
        curHasMarker = false;
        lastNum = qs.n;
        continue;
      }
    }
    if (cur) {
      cur.lines.push(line);
      if (MARKER_LINE_RE.test(line)) curHasMarker = true;
    }
  }
  if (cur) blocks.push(cur);
  return blocks;
}

function splitByOptions(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  let hasOpts = false;
  const isOptA = (l: string) => /^\s*A\s*[.．、:：)）]\s*/.test(l);
  const isOpt = (l: string) => /^\s*[A-F]\s*[.．、:：)）]\s*/.test(l);
  const isMarker = (l: string) =>
    /^\s*[【\[]?\s*(?:答案|参考答案|正确答案|解析|答案解析|分析|详解|题型|类型|分类|标签)\s*[】\]]?\s*[:：]/.test(l);
  const start = (line: string): Block => ({
    number: blocks.length + 1,
    lines: line ? [line] : [],
    majorTag: '',
    minorTag: '',
    typeHint: null,
  });
  for (const line of lines) {
    if (line.trim() === '') {
      if (cur) cur.lines.push('');
      continue;
    }
    if (cur && isOptA(line) && hasOpts) {
      blocks.push(cur);
      cur = start(line);
      hasOpts = true;
      continue;
    }
    if (cur && hasOpts && !isOpt(line) && !isMarker(line)) {
      blocks.push(cur);
      cur = start(line);
      hasOpts = false;
      continue;
    }
    if (!cur) cur = start('');
    cur.lines.push(line);
    if (isOpt(line)) hasOpts = true;
  }
  if (cur) blocks.push(cur);
  return blocks.filter((b) => b.lines.some((l) => l.trim()));
}

interface Opt {
  letter: string;
  text: string;
}

function tryParseOptions(line: string, options: Opt[]): Opt[] | null {
  const m = /^([A-F])(?:\s*[.．、:：)）]\s*|\s+)(.*)$/.exec(line.trim());
  if (!m) return null;
  const expected = options.length === 0 ? 'A' : String.fromCharCode(options[options.length - 1].letter.charCodeAt(0) + 1);
  if (m[1] !== expected) return null;
  if (expected > 'F') return null;
  const opts: Opt[] = [{ letter: expected, text: '' }];
  let rest = m[2] ?? '';
  let nextCode = expected.charCodeAt(0) + 1;
  while (nextCode <= 70) {
    const ch = String.fromCharCode(nextCode);
    const re = new RegExp(`(^|\\s)${ch}\\s*[.．、:：)）]\\s*`);
    const mm = re.exec(rest);
    if (!mm) break;
    const idx = mm.index + (mm[1] ? mm[1].length : 0);
    opts[opts.length - 1].text = rest.slice(0, idx).trim();
    rest = rest.slice(idx + mm[0].length - (mm[1] ? mm[1].length : 0));
    opts.push({ letter: ch, text: '' });
    nextCode++;
  }
  opts[opts.length - 1].text = rest.trim();
  return opts;
}

function isJudgeTrueWord(s: string): boolean {
  return /^(?:对|正确|√|✓|T|TRUE|是|Y|YES)$/i.test(s.trim());
}
function isJudgeFalseWord(s: string): boolean {
  return /^(?:错|错误|×|✗|X|F|FALSE|否|N|NO)$/i.test(s.trim());
}
function isJudgeOptions(options: string[]): boolean {
  if (options.length !== 2) return false;
  const a = options[0].trim();
  const b = options[1].trim();
  // 仅把 对/错、正确/错误、√/×、T/F、True/False 这类明确的判断词视为判断题选项；
  // “是/否”过于通用，常作为普通单选题选项。
  const ok = (s: string) => /^(?:对|错|正确|错误|√|×|✓|✗|T|F|TRUE|FALSE)$/i.test(s);
  if (!ok(a) || !ok(b)) return false;
  const at = /^(?:对|正确|√|✓|T|TRUE)$/i.test(a);
  const bt = /^(?:对|正确|√|✓|T|TRUE)$/i.test(b);
  return at !== bt;
}

export interface Interpreted {
  type: QuestionType;
  options: string[];
  answer: number | number[] | string[] | null;
  issue: ParseIssue | null;
}

export function interpretAnswer(rawIn: string, optionsIn: string[], hint: QuestionType | null): Interpreted {
  const raw = String(rawIn ?? '')
    .trim()
    .replace(/^[:：\s]+/, '')
    .replace(/[。．.;；\s]+$/, '');
  let options = optionsIn.map((s) => s.trim());
  while (options.length && options[options.length - 1] === '') options.pop();

  const finish = (type: QuestionType, opts: string[], answer: Interpreted['answer'], issue: ParseIssue | null): Interpreted => ({
    type,
    options: opts,
    answer,
    issue,
  });

  if (hint === 'fill') {
    const answers = raw
      .split(/[|｜]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return finish('fill', [], answers.length ? answers : null, answers.length ? null : { code: 'no-answer', message: '未识别到答案' });
  }

  if (hint === 'judge' || isJudgeOptions(options)) {
    const opts = isJudgeOptions(options) ? options : ['正确', '错误'];
    const trueIdx = isJudgeTrueWord(opts[0]) ? 0 : 1;
    if (!raw) return finish('judge', ['正确', '错误'], null, { code: 'no-answer', message: '未识别到答案' });
    if (/^[A-Fa-f]$/.test(raw)) {
      const idx = raw.toUpperCase().charCodeAt(0) - 65;
      if (idx >= opts.length) return finish('judge', ['正确', '错误'], null, { code: 'answer-out-of-range', message: '答案超出选项范围' });
      return finish('judge', ['正确', '错误'], idx === trueIdx ? 0 : 1, null);
    }
    if (isJudgeTrueWord(raw)) return finish('judge', ['正确', '错误'], 0, null);
    if (isJudgeFalseWord(raw)) return finish('judge', ['正确', '错误'], 1, null);
    return finish('judge', ['正确', '错误'], null, { code: 'bad-answer', message: `无法识别的答案：${raw.slice(0, 12)}` });
  }

  if (options.length > 0) {
    const lettersPart = raw.replace(/[\s,，、/&]+/g, '');
    let letterStr = '';
    if (/^[A-Fa-f]+$/.test(lettersPart)) letterStr = lettersPart.toUpperCase();
    else {
      const lead = /^([A-Fa-f])(?:\s*[.．、:：)）]|\s)/.exec(raw);
      if (lead) letterStr = lead[1].toUpperCase();
    }
    if (letterStr) {
      const idxs = [...new Set(letterStr.split('').map((c) => c.charCodeAt(0) - 65))];
      if (idxs.some((i) => i >= options.length)) {
        return finish('single', options, null, { code: 'answer-out-of-range', message: '答案超出选项范围' });
      }
      const sorted = idxs.sort((a, b) => a - b);
      if (sorted.length > 1 || hint === 'multi') return finish('multi', options, sorted, null);
      return finish('single', options, sorted[0], null);
    }
    const exact = options.findIndex((o) => o.trim() === raw);
    if (raw && exact >= 0) {
      if (hint === 'multi') return finish('multi', options, [exact], null);
      return finish('single', options, exact, null);
    }
    if (!raw) return finish('single', options, null, { code: 'no-answer', message: '未识别到答案' });
    return finish('single', options, null, { code: 'bad-answer', message: `无法识别的答案：${raw.slice(0, 12)}` });
  }

  if (raw && (isJudgeTrueWord(raw) || isJudgeFalseWord(raw))) {
    return finish('judge', ['正确', '错误'], isJudgeTrueWord(raw) ? 0 : 1, null);
  }
  if (raw) {
    const answers = raw
      .split(/[|｜]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return finish('fill', [], answers.length ? answers : null, answers.length ? null : { code: 'no-answer', message: '未识别到答案' });
  }
  return finish(hint || 'single', [], null, { code: 'no-answer', message: '未识别到答案' });
}

function preprocessBlockLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    let s = line;
    const mAns = /^(.*\S)\s+([【\[]?(?:参考答案|正确答案|标准答案|答案)\s*[】\]]?\s*[:：].*)$/.exec(s);
    if (mAns) {
      out.push(mAns[1]);
      s = mAns[2];
    }
    const mExp = /^(.*\S)\s+([【\[]?(?:答案解析|试题解析|解析|详解)\s*[】\]]?\s*[:：].*)$/.exec(s);
    if (mExp) {
      out.push(mExp[1]);
      s = mExp[2];
    }
    out.push(s);
  }
  return out;
}

export function parseBlock(block: Block): ParsedQuestion | null {
  const lines = preprocessBlockLines(block.lines).map((l) => l.replace(/\s+$/, ''));
  const stemLines: string[] = [];
  const explainLines: string[] = [];
  const opts: Opt[] = [];
  let answerRaw = '';
  let phase: 'stem' | 'options' | 'answer' | 'explain' = 'stem';
  let tagOverride = '';
  let typeHint: QuestionType | null = block.typeHint;

  for (const line of lines) {
    const trimmed = line.trim();
    const tm = TYPE_RE.exec(line);
    if (tm) {
      const th = typeHintFromText(tm[1]);
      if (th) typeHint = th;
      continue;
    }
    const cm = CAT_RE.exec(line);
    if (cm) {
      tagOverride = cm[1].trim();
      continue;
    }
    const am = ANS_RE.exec(line);
    if (am) {
      phase = 'answer';
      let cap = am[1] ?? '';
      const em = EXP_INLINE_RE.exec(cap);
      if (em) {
        const after = cap.slice(em.index + em[0].length);
        cap = cap.slice(0, em.index);
        phase = 'explain';
        explainLines.push(after);
      }
      answerRaw = cap.trim();
      continue;
    }
    const em = EXP_RE.exec(line);
    if (em) {
      phase = 'explain';
      explainLines.push(em[1] ?? '');
      continue;
    }
    if (phase === 'stem') {
      if (trimmed === '') {
        stemLines.push('');
        continue;
      }
      const parsed = tryParseOptions(trimmed, opts);
      if (parsed) {
        opts.push(...parsed);
        phase = 'options';
        continue;
      }
      const inline = /\s+A\s*[.．、:：)）]\s+/.exec(line);
      if (inline && inline.index > 0) {
        const before = line.slice(0, inline.index).trim();
        if (before) stemLines.push(before);
        const after = line.slice(inline.index).trim();
        const p2 = tryParseOptions(after, opts);
        if (p2) {
          opts.push(...p2);
          phase = 'options';
          continue;
        }
        stemLines.push(after);
        continue;
      }
      stemLines.push(line);
    } else if (phase === 'options') {
      if (trimmed === '') continue;
      const parsed = tryParseOptions(trimmed, opts);
      if (parsed) {
        opts.push(...parsed);
        continue;
      }
      if (opts.length) {
        opts[opts.length - 1].text = smartJoinLines([opts[opts.length - 1].text, trimmed]);
      } else {
        stemLines.push(line);
      }
    } else if (phase === 'answer') {
      if (trimmed === '') continue;
      const em2 = EXP_RE.exec(line);
      if (em2) {
        phase = 'explain';
        explainLines.push(em2[1] ?? '');
        continue;
      }
      if (!answerRaw) answerRaw = trimmed;
      else {
        phase = 'explain';
        explainLines.push(line);
      }
    } else {
      explainLines.push(line);
    }
  }

  let stem = smartJoinLines(stemLines);
  if (!answerRaw) {
    const emb = /[（(]\s*答案\s*[:：]?\s*([A-Fa-f]{1,6}|[对错√×✓✗])\s*[)）]/.exec(stem);
    if (emb) {
      answerRaw = emb[1];
      stem = stem.replace(emb[0], '').trim();
    }
  }

  while (opts.length && opts[opts.length - 1].text.trim() === '') opts.pop();
  const optionTexts = opts.map((o) => smartJoinLines([o.text.trim()]));
  const explanation = smartJoinLines(explainLines);

  if (!stem && optionTexts.length === 0) return null;

  const issues: ParseIssue[] = [];
  if (!stem) issues.push({ code: 'no-stem', message: '缺少题干' });
  const interp = interpretAnswer(answerRaw, optionTexts, typeHint);
  if (interp.issue) issues.push(interp.issue);
  if ((interp.type === 'single' || interp.type === 'multi') && interp.options.length < 2) {
    issues.push({ code: 'few-options', message: `选项不足（识别到 ${interp.options.length} 个）` });
  }

  const q: ParsedQuestion = {
    id: newId('q'),
    number: block.number,
    type: interp.type,
    stem,
    options: interp.type === 'fill' ? [] : interp.type === 'judge' ? ['正确', '错误'] : interp.options,
    answer: interp.answer,
    explanation,
    tag: tagOverride || block.majorTag || block.minorTag || '未分类',
    issues,
  };
  return q;
}

/* ---------- answer key section ---------- */

interface KeyEntry {
  number: number;
  raw: string;
}

export function parseAnswerKeyText(text: string): KeyEntry[] {
  const entries: KeyEntry[] = [];
  let work = text.replace(/\s+/g, ' ');
  const rangeRe = /(\d{1,3})\s*[-–—~～至到]\s*(\d{1,3})\s*题?\s*[:：.、]?\s*([A-Fa-f]{2,}|[√×✓✗对错]{2,})/g;
  work = work.replace(rangeRe, (all, a, b, letters: string) => {
    const start = Number(a);
    const end = Number(b);
    const len = end - start + 1;
    if (len > 0 && len <= 200 && letters.length === len) {
      for (let i = 0; i < len; i++) entries.push({ number: start + i, raw: letters[i] });
      return ' ';
    }
    return all;
  });
  const pairRe = /(\d{1,3})\s*(?:[.、:：)）\-]|\s)\s*([A-Fa-f]{1,6}|[√×✓✗对错])(?![A-Za-z0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(work))) {
    entries.push({ number: Number(m[1]), raw: m[2] });
  }
  return entries;
}

function tryExtractAnswerKey(lines: string[]): { keyMap: Map<number, string[]>; cutIndex: number } | null {
  for (let i = lines.length - 1; i >= 1; i--) {
    const l = lines[i].trim();
    if (/^#{0,4}\s*[【\[]?\s*(?:参考答案|答案与解析|参考答案及解析|答案及解析|标准答案|答案)\s*[】\]]?\s*[:：]?\s*$/.test(l)) {
      const rest = lines.slice(i + 1).join('\n');
      const compact = rest.replace(/\s+/g, '').replace(/[.．,，;；:：、\-–—]+/g, '');
      if (!compact.length || compact.length > 800) continue;
      const entries = parseAnswerKeyText(rest);
      const matchedLen = entries.reduce((n, e) => n + e.raw.length, 0);
      if (entries.length >= 3 && matchedLen >= compact.length * 0.5) {
        const keyMap = new Map<number, string[]>();
        for (const e of entries) {
          if (!keyMap.has(e.number)) keyMap.set(e.number, []);
          keyMap.get(e.number)!.push(e.raw);
        }
        return { keyMap, cutIndex: i };
      }
    }
  }
  return null;
}

export function parseQuestionsFromText(raw: string): ParseOutput {
  const warnings: string[] = [];
  const lines = normalizeLines(raw);
  if (!lines.some((l) => l.trim())) return { questions: [], warnings: ['文档内容为空或无法提取文本'] };

  let questionLines = lines;
  let keyMap: Map<number, string[]> | null = null;
  const keyInfo = tryExtractAnswerKey(lines);
  if (keyInfo) {
    questionLines = lines.slice(0, keyInfo.cutIndex);
    keyMap = keyInfo.keyMap;
  }

  let blocks = splitNumbered(questionLines);
  let usedFallback = false;
  if (blocks.length === 0) {
    blocks = splitByOptions(questionLines);
    usedFallback = blocks.length > 0;
    if (usedFallback) warnings.push('未识别到题号，已按选项分组推断切题');
  }

  const questions: ParsedQuestion[] = [];
  for (const b of blocks) {
    const q = parseBlock(b);
    if (q) questions.push(q);
  }

  if (keyMap) {
    for (const q of questions) {
      if (q.answer !== null && q.answer !== undefined) continue;
      const queue = keyMap.get(q.number);
      if (!queue || !queue.length) continue;
      const rawAns = queue.shift()!;
      const before = q.issues.filter((i) => i.code !== 'no-answer' && i.code !== 'bad-answer' && i.code !== 'answer-out-of-range');
      const interp = interpretAnswer(rawAns, q.options, q.type === 'fill' ? 'fill' : q.type);
      q.type = interp.type;
      q.options = interp.type === 'fill' ? [] : interp.type === 'judge' ? ['正确', '错误'] : interp.options;
      q.answer = interp.answer;
      q.issues = interp.issue ? [...before, interp.issue] : before;
      if ((q.type === 'single' || q.type === 'multi') && q.options.length < 2) {
        q.issues.push({ code: 'few-options', message: `选项不足（识别到 ${q.options.length} 个）` });
      }
    }
  }

  const seen = new Map<string, number>();
  for (const q of questions) {
    const key = q.stem.replace(/[\s，。、；：？！,.;:?!"'“”‘’（）()【】[\]]/g, '').toLowerCase().slice(0, 120);
    if (key && seen.has(key)) q.issues.push({ code: 'duplicate', message: `与第 ${seen.get(key)} 题疑似重复` });
    else if (key) seen.set(key, q.number);
  }

  if (questions.length === 0) warnings.push('未能识别出题目，请检查文档格式或改用「粘贴文本」');
  return { questions, warnings };
}
