import path from 'node:path';
import type { ParseResult, ParsedQuestion } from '../../shared/types';
import { parseQuestionsFromText } from '../../shared/parser/engine';
import { csvToQuestions } from '../../shared/csv';
import { aiParseText } from './ai';
import type { AiConfig } from './ai';

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&middot;/g, '·')
    .replace(/&amp;/g, '&');
}

export function decodeBuffer(buf: Buffer): { text: string; encoding: string } {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf), encoding: 'utf-16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf), encoding: 'utf-16be' };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text, encoding: 'utf-8' };
  } catch {
    try {
      const text = new TextDecoder('gb18030').decode(buf);
      return { text, encoding: 'gb18030' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(buf), encoding: 'utf-8' };
    }
  }
}

function htmlToText(html: string): string {
  let t = html;
  t = t.replace(/<br\s*\/?>/gi, '\n');
  t = t.replace(/<\/(p|li|h[1-6]|tr|div)>/gi, '\n');
  t = t.replace(/<\/(td|th)>/gi, '\n');
  t = t.replace(/<[^>]+>/g, '');
  t = decodeEntities(t);
  return t;
}

interface PdfTextItem {
  str?: string;
  width?: number;
  hasEOL?: boolean;
  transform?: number[];
}

export function rebuildPdfPageText(items: PdfTextItem[]): string {
  interface Part {
    x: number;
    end: number;
    str: string;
    size: number;
  }
  interface Line {
    y: number;
    parts: Part[];
  }
  const lines: Line[] = [];
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || it.str === '') continue;
    const tf = it.transform || [1, 0, 0, 1, 0, 0];
    const x = tf[4] ?? 0;
    const y = tf[5] ?? 0;
    const size = Math.abs(tf[0] ?? 12) || 12;
    const w = typeof it.width === 'number' ? it.width : it.str.length * size * 0.6;
    let line = lines.find((l) => Math.abs(l.y - y) <= Math.max(2.5, size * 0.3));
    if (!line) {
      line = { y, parts: [] };
      lines.push(line);
    }
    line.parts.push({ x, end: x + w, str: it.str, size });
  }
  lines.sort((a, b) => b.y - a.y);
  const out: string[] = [];
  const cjk = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
  for (const line of lines) {
    line.parts.sort((a, b) => a.x - b.x);
    let s = '';
    let prevEnd: number | null = null;
    let prevTail = '';
    for (const p of line.parts) {
      if (prevEnd !== null) {
        const gap = p.x - prevEnd;
        const head = p.str.slice(0, 1);
        const cjkEdge = cjk.test(prevTail) || cjk.test(head);
        if (!cjkEdge && gap > p.size * 0.16 && !/\s$/.test(s) && !/^\s/.test(p.str)) s += ' ';
      }
      s += p.str;
      prevEnd = p.end;
      prevTail = p.str.slice(-1);
    }
    const cleaned = s.replace(/\s+/g, ' ').trimEnd();
    if (cleaned.trim()) out.push(cleaned);
  }
  return out.join('\n');
}

export async function extractPdfText(buf: Buffer): Promise<string> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as {
    getDocument: (opts: Record<string, unknown>) => { promise: Promise<PdfDoc> };
  };
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: 0,
  }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(rebuildPdfPageText(tc.items as PdfTextItem[]));
  }
  try {
    await doc.destroy?.();
  } catch {
    /* ignore */
  }
  return pages.join('\n');
}

interface PdfDoc {
  numPages: number;
  getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
  destroy?: () => Promise<void>;
}

export async function extractDocxText(buf: Buffer): Promise<string> {
  const mod = (await import('mammoth')) as unknown as { default?: Mammoth; convertToHtml?: Mammoth['convertToHtml'] };
  const mammoth = (mod.default ?? mod) as Mammoth;
  const result = await mammoth.convertToHtml({ buffer: buf });
  return htmlToText(result.value || '');
}

interface Mammoth {
  convertToHtml: (input: { buffer: Buffer }) => Promise<{ value: string; messages?: unknown[] }>;
}

export function pptxXmlToText(xml: string): string {
  const out: string[] = [];
  const paras = xml.split(/<\/a:p>/);
  for (const p of paras) {
    const tokens: string[] = [];
    const re = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\s*\/?>(?:<\/a:br>)?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) {
      if (m[0].startsWith('<a:br')) tokens.push('\n');
      else tokens.push(decodeEntities(m[1]));
    }
    const line = tokens
      .join('')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n');
    if (line) out.push(line);
  }
  return out.join('\n');
}

export async function extractPptxText(buf: Buffer): Promise<string> {
  const mod = (await import('jszip')) as unknown as { default?: JSZipLike };
  const JSZip = (mod.default ?? mod) as unknown as { loadAsync: (b: Buffer) => Promise<JSZipLike> };
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .map((n) => ({ n, m: /^ppt\/slides\/slide(\d+)\.xml$/.exec(n) }))
    .filter((x) => x.m)
    .sort((a, b) => Number(a.m![1]) - Number(b.m![1]));
  const texts: string[] = [];
  for (const s of slides) {
    const f = zip.file(s.n);
    if (!f) continue;
    const xml = await f.async('string');
    const t = pptxXmlToText(xml);
    if (t.trim()) texts.push(t);
  }
  return texts.join('\n\n');
}

interface JSZipLike {
  files: Record<string, unknown>;
  file: (name: string) => { async: (type: 'string') => Promise<string> } | null;
}

function localParse(text: string): { questions: ParsedQuestion[]; warnings: string[] } {
  return parseQuestionsFromText(text);
}

export async function parseUploadedFile(
  fileName: string,
  buf: Buffer,
  engine: 'local' | 'ai',
  ai: AiConfig
): Promise<ParseResult> {
  const ext = path.extname(fileName).toLowerCase();
  const warnings: string[] = [];

  if (ext === '.csv') {
    const { text } = decodeBuffer(buf);
    const r = csvToQuestions(text);
    return { fileName, fileType: 'csv', engine: 'local', textChars: text.length, questions: r.questions, warnings: r.warnings };
  }

  let text = '';
  const fileType = ext.replace('.', '') || 'txt';
  if (ext === '.pdf') {
    text = await extractPdfText(buf);
  } else if (ext === '.docx') {
    text = await extractDocxText(buf);
  } else if (ext === '.pptx') {
    text = await extractPptxText(buf);
  } else if (['.txt', '.md', '.markdown', '.text', ''].includes(ext)) {
    const dec = decodeBuffer(buf);
    text = dec.text;
    if (dec.encoding !== 'utf-8') warnings.push(`文本编码识别为 ${dec.encoding}`);
  } else if (ext === '.doc' || ext === '.ppt') {
    throw new Error('旧版 .doc/.ppt 格式暂不支持，请在 Word/PPT 中另存为 .docx/.pptx 后重新上传');
  } else if (ext === '.json') {
    throw new Error('JSON 文件请通过「设置 → 导入备份」恢复，或改用 CSV 模板导入');
  } else {
    throw new Error(`暂不支持的文件类型：${ext || '未知'}`);
  }

  if (!text.trim()) throw new Error('未能从文档中提取到文本（可能是扫描件或图片型 PDF）');

  if (engine === 'ai') {
    if (!(ai.enabled && ai.baseUrl)) {
      warnings.push('AI 解析未启用或未配置 Base URL，已使用本地规则解析');
    } else {
      try {
        const r = await aiParseText(text, ai);
        if (r.questions.length) {
          return { fileName, fileType, engine: 'ai', textChars: text.length, questions: r.questions, warnings: [...warnings, ...r.warnings] };
        }
        warnings.push('AI 未返回有效题目，已回退本地规则解析');
      } catch (e) {
        warnings.push(`AI 解析失败（${e instanceof Error ? e.message : String(e)}），已回退本地规则解析`);
      }
    }
  }

  const r = localParse(text);
  return {
    fileName,
    fileType,
    engine: 'local',
    textChars: text.length,
    questions: r.questions,
    warnings: [...warnings, ...r.warnings],
  };
}

export async function parseTextContent(
  text: string,
  fileName: string,
  engine: 'local' | 'ai',
  ai: AiConfig
): Promise<ParseResult> {
  const warnings: string[] = [];
  if (engine === 'ai') {
    if (!(ai.enabled && ai.baseUrl)) {
      warnings.push('AI 解析未启用或未配置 Base URL，已使用本地规则解析');
    } else {
      try {
        const r = await aiParseText(text, ai);
        if (r.questions.length) {
          return { fileName, fileType: 'text', engine: 'ai', textChars: text.length, questions: r.questions, warnings: [...warnings, ...r.warnings] };
        }
        warnings.push('AI 未返回有效题目，已回退本地规则解析');
      } catch (e) {
        warnings.push(`AI 解析失败（${e instanceof Error ? e.message : String(e)}），已回退本地规则解析`);
      }
    }
  }
  const r = localParse(text);
  return { fileName, fileType: 'text', engine: 'local', textChars: text.length, questions: r.questions, warnings: [...warnings, ...r.warnings] };
}
