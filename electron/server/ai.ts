import type { ParseIssue, ParsedQuestion, QuestionType } from '../../shared/types';
import { interpretAnswer } from '../../shared/parser/engine';
import { newId } from '../../shared/grade';

export interface AiConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

function normalizeBase(baseUrl: string): string {
  return String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '');
}

function errMsg(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return '请求超时';
    return e.message;
  }
  return String(e);
}

function authHeaders(apiKey: string): Record<string, string> {
  // 本地 Ollama 等服务无需 API Key：为空时不发送 Authorization 头
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

/** 从 API Base URL 的 /models 接口反向获取可用模型列表 */
export async function aiListModels(ai: { baseUrl: string; apiKey: string }): Promise<{ ok: boolean; models: string[]; message: string }> {
  const base = normalizeBase(ai.baseUrl);
  if (!base) return { ok: false, models: [], message: '请先填写或选择 API Base URL' };
  try {
    const res = await fetch(`${base}/models`, { headers: authHeaders(ai.apiKey), signal: AbortSignal.timeout(15000) });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, models: [], message: `认证失败（HTTP ${res.status}），请检查 API Key` };
    }
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        message: `获取模型列表失败（HTTP ${res.status}）：该服务商可能不支持 /models 接口，可手动填写模型名`,
      };
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const raw: unknown[] = Array.isArray(data)
      ? (data as unknown[])
      : Array.isArray(obj.data)
        ? (obj.data as unknown[])
        : Array.isArray(obj.models)
          ? (obj.models as unknown[])
          : [];
    const ids = raw
      .map((m) => {
        if (typeof m === 'string') return m;
        if (m && typeof m === 'object') {
          const r = m as Record<string, unknown>;
          return String(r.id ?? r.name ?? r.model ?? '');
        }
        return '';
      })
      .map((m) => m.trim())
      .filter(Boolean);
    const models = [...new Set(ids)].sort((a, b) => a.localeCompare(b));
    if (!models.length) return { ok: false, models: [], message: '接口返回了空的模型列表，可手动填写模型名' };
    return { ok: true, models, message: `已获取 ${models.length} 个模型` };
  } catch (e) {
    return { ok: false, models: [], message: `获取模型列表失败：${errMsg(e)}` };
  }
}

export async function aiTestConnection(ai: AiConfig): Promise<{ ok: boolean; message: string }> {
  const base = normalizeBase(ai.baseUrl);
  if (!base) return { ok: false, message: '请填写 API Base URL' };
  const headers: Record<string, string> = authHeaders(ai.apiKey);
  try {
    const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      let models: string[] = [];
      try {
        const data = (await res.json()) as { data?: { id?: string }[] };
        models = (data.data || []).map((m) => String(m.id || '')).filter(Boolean);
      } catch {
        /* ignore */
      }
      const modelNote = ai.model && models.length && !models.includes(ai.model) ? `；注意：模型列表中未找到 ${ai.model}` : '';
      return { ok: true, message: `连接成功（/models 可用，共 ${models.length} 个模型）${modelNote}` };
    }
    if (res.status === 401 || res.status === 403) return { ok: false, message: `认证失败（HTTP ${res.status}），请检查 API Key` };
    // 部分兼容接口不提供 /models，退回一次最小对话请求验证
    const chat = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: ai.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }),
      signal: AbortSignal.timeout(20000),
    });
    if (chat.ok) return { ok: true, message: '连接成功（chat/completions 可用）' };
    const detail = (await chat.text().catch(() => '')).slice(0, 160);
    return { ok: false, message: `连接失败（HTTP ${chat.status}）${detail ? '：' + detail : ''}` };
  } catch (e) {
    return { ok: false, message: `连接失败：${errMsg(e)}` };
  }
}

const SYSTEM_PROMPT = `你是题库解析助手。请把用户提供的文档片段中的题目抽取为 JSON，只输出 JSON，不要输出任何解释或 Markdown 代码块。
输出格式：
{"questions":[{"type":"single|multi|judge|fill","stem":"题干","options":["选项A文本","选项B文本"],"answer":"A","explanation":"解析","tag":"分类"}]}
规则：
1. 题干保持原文（合并软换行），选项不要带 "A." 之类前缀；判断题 type=judge，options 省略或写 ["正确","错误"]。
2. answer：单选写字母（如 "B"）；多选写连写字母（如 "ACD"）；判断写 "对" 或 "错"；填空写答案文本（多个可接受答案用 | 分隔）。
3. 没有解析或分类时留空字符串；不要编造答案，找不到答案的题 answer 留空。
4. 忽略页眉页脚、页码、非题目的说明文字；只输出题目。片段可能只是整份文档的一部分。`;

function chunkText(text: string, size = 6000): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > size) {
      chunks.push(cur);
      cur = line;
    } else {
      cur = cur ? `${cur}\n${line}` : line;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

function extractJsonArray(content: string): unknown[] {
  let s = content.trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const tryParse = (t: string): unknown => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  let parsed = tryParse(s);
  if (!parsed) {
    const i = s.indexOf('{');
    const j = s.lastIndexOf('}');
    if (i >= 0 && j > i) parsed = tryParse(s.slice(i, j + 1));
  }
  if (!parsed) {
    const i = s.indexOf('[');
    const j = s.lastIndexOf(']');
    if (i >= 0 && j > i) parsed = tryParse(s.slice(i, j + 1));
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.questions)) return obj.questions;
    if (Array.isArray(obj.data)) return obj.data;
  }
  return [];
}

const AI_TYPE_MAP: Record<string, QuestionType> = {
  single: 'single',
  single_choice: 'single',
  multi: 'multi',
  multiple: 'multi',
  multi_choice: 'multi',
  judge: 'judge',
  true_false: 'judge',
  boolean: 'judge',
  fill: 'fill',
  blank: 'fill',
  '单选': 'single',
  '多选': 'multi',
  '判断': 'judge',
  '填空': 'fill',
};

export function mapAiQuestion(item: unknown, index: number): ParsedQuestion | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Record<string, unknown>;
  const stem = String(r.stem ?? r.question ?? '').trim();
  if (!stem) return null;
  const hint = AI_TYPE_MAP[String(r.type ?? '').toLowerCase()] ?? null;
  let options: string[] = Array.isArray(r.options)
    ? r.options.map((o) => String(o ?? '').replace(/^\s*[A-F]\s*[.．、:：)）]\s*/, '').trim()).filter((s) => s !== '')
    : [];
  if (hint === 'judge') options = ['正确', '错误'];
  if (hint === 'fill') options = [];
  let raw: unknown = r.answer;
  if (typeof raw === 'boolean') raw = raw ? '对' : '错';
  if (Array.isArray(raw)) raw = raw.map(String).join('');
  if (raw === null || raw === undefined) raw = '';
  const rawStr = String(raw).trim();
  const issues: ParseIssue[] = [];
  const interp = interpretAnswer(rawStr, options, hint);
  if (interp.issue) issues.push(interp.issue);
  if ((interp.type === 'single' || interp.type === 'multi') && interp.options.length < 2) {
    issues.push({ code: 'few-options', message: `选项不足（识别到 ${interp.options.length} 个）` });
  }
  return {
    id: newId('q'),
    number: index + 1,
    type: interp.type,
    stem,
    options: interp.type === 'fill' ? [] : interp.type === 'judge' ? ['正确', '错误'] : interp.options,
    answer: interp.answer,
    explanation: String(r.explanation ?? '').trim(),
    tag: String(r.tag ?? '').trim() || 'AI解析',
    issues,
  };
}

export async function aiParseText(text: string, ai: AiConfig): Promise<{ questions: ParsedQuestion[]; warnings: string[] }> {
  const base = normalizeBase(ai.baseUrl);
  if (!base) throw new Error('未配置 API Base URL');
  const chunks = chunkText(text);
  const warnings: string[] = [];
  const questions: ParsedQuestion[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(ai.apiKey) },
      body: JSON.stringify({
        model: ai.model || 'gpt-4o-mini',
        temperature: 0.1,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: chunks[i] },
        ],
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`AI 接口返回 HTTP ${res.status}${detail ? '：' + detail : ''}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content ?? '';
    const arr = extractJsonArray(content);
    if (!arr.length && chunks[i].trim()) warnings.push(`第 ${i + 1} 段未返回题目`);
    for (const item of arr) {
      const q = mapAiQuestion(item, questions.length);
      if (q) questions.push(q);
    }
  }
  return { questions, warnings };
}
