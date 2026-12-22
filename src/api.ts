import type {
  Bank,
  BankMeta,
  BankProgress,
  DeviceInfo,
  MeResponse,
  NetworkInfo,
  ParseResult,
  PublicSettings,
  Question,
} from '@shared/types';
import type { BankSharePackage } from '@shared/share';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = 'quizdeck_token_v1';
const API_BASE_KEY = 'quizdeck_api_base_v1';

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** 当前连接的电脑主机源（如 http://192.168.1.5:47800）；浏览器同源访问时为空串 */
export function getApiBase(): string {
  try {
    return localStorage.getItem(API_BASE_KEY) || '';
  } catch {
    return '';
  }
}

export function setApiBase(base: string): void {
  let norm = String(base || '').trim().replace(/\/+$/, '');
  if (norm) {
    try {
      norm = new URL(norm).origin;
    } catch {
      /* 保留原值 */
    }
  }
  try {
    if (norm) localStorage.setItem(API_BASE_KEY, norm);
    else localStorage.removeItem(API_BASE_KEY);
  } catch {
    /* ignore */
  }
}

/** 拼出 API 地址：浏览器端走同源相对路径；APK 内置前端指向所选电脑主机 */
export function apiUrl(path: string): string {
  const base = getApiBase();
  return base ? `${base}${path}` : path;
}

function handleUnauthorized(path: string) {
  if (path === '/api/pair' || path === '/api/me') return;
  try {
    window.dispatchEvent(new CustomEvent('quizdeck-unauthorized'));
  } catch {
    /* ignore */
  }
}

const DEFAULT_TIMEOUT_MS = 15000;

async function request<T>(method: string, path: string, body?: unknown, timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['X-Device-Token'] = token;
  let payload: BodyInit | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { method, headers, body: payload, signal: controller.signal });
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') {
      throw new ApiError(0, '请求超时：电脑端可能未开机、休眠或不在同一局域网');
    }
    throw new ApiError(0, '网络连接失败，请检查与电脑端的连接');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      /* ignore */
    }
    if (res.status === 401) handleUnauthorized(path);
    throw new ApiError(
      res.status,
      String(data?.message || data?.error || `请求失败（${res.status}）`),
      data?.error ? String(data.error) : undefined
    );
  }
  return (await res.json()) as T;
}

async function uploadParse(file: File, engine: 'local' | 'ai'): Promise<ParseResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-Filename': encodeURIComponent(file.name),
    'X-Engine': engine,
  };
  const token = getToken();
  if (token) headers['X-Device-Token'] = token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300000);
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/parse'), { method: 'POST', headers, body: file, signal: controller.signal });
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') {
      throw new ApiError(0, '解析超时：文档过大或 AI 响应较慢，请重试或改用本地解析');
    }
    throw new ApiError(0, '网络连接失败，无法上传文件');
  } finally {
    clearTimeout(timer);
  }
  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized('/api/parse');
    throw new ApiError(res.status, String(data?.error || data?.message || `解析失败（${res.status}）`));
  }
  return data as unknown as ParseResult;
}

export const api = {
  me: () => request<MeResponse>('GET', '/api/me'),
  pair: (code: string, name?: string) =>
    request<{ token: string; deviceId: string; deviceName: string }>('POST', '/api/pair', { code, name }),
  network: () => request<NetworkInfo>('GET', '/api/network'),
  refreshPairing: () => request<{ pairingCode: string }>('POST', '/api/pairing/refresh'),
  devices: () => request<{ devices: DeviceInfo[] }>('GET', '/api/devices'),
  removeDevice: (id: string) => request<{ ok: boolean }>('DELETE', `/api/devices/${encodeURIComponent(id)}`),

  banks: () => request<{ banks: BankMeta[] }>('GET', '/api/banks'),
  bank: (id: string) => request<Bank>('GET', `/api/banks/${encodeURIComponent(id)}`),
  createBank: (input: { name: string; questions: Question[]; source?: string }) =>
    request<Bank>('POST', '/api/banks', input),
  shareBank: (id: string) => request<BankSharePackage>('GET', `/api/banks/${encodeURIComponent(id)}/share`),
  importBankPackage: (pkg: unknown) => request<{ bank: Bank }>('POST', '/api/banks/import', pkg),
  updateBank: (id: string, patch: { name?: string; questions?: Question[]; source?: string }) =>
    request<Bank>('PUT', `/api/banks/${encodeURIComponent(id)}`, patch),
  deleteBank: (id: string) => request<{ ok: boolean }>('DELETE', `/api/banks/${encodeURIComponent(id)}`),
  appendQuestions: (id: string, questions: Question[]) =>
    request<Bank>('POST', `/api/banks/${encodeURIComponent(id)}/questions`, { questions }),

  progress: (bankId: string) => request<BankProgress>('GET', `/api/progress/${encodeURIComponent(bankId)}`),
  submitAnswers: (bankId: string, items: { questionId: string; answer: unknown; selfCorrect?: boolean }[]) =>
    request<{ results: { questionId: string; correct: boolean }[]; notFound: string[] }>(
      'POST',
      `/api/progress/${encodeURIComponent(bankId)}/answers`,
      { items }
    ),
  toggleFav: (bankId: string, questionId: string) =>
    request<{ favIds: string[] }>('POST', `/api/progress/${encodeURIComponent(bankId)}/fav`, { questionId }),
  savePos: (bankId: string, pos: { mode: string; tag: string; index: number }) =>
    request<{ ok: boolean }>('POST', `/api/progress/${encodeURIComponent(bankId)}/pos`, pos),
  clearProgress: (bankId: string) => request<{ ok: boolean }>('DELETE', `/api/progress/${encodeURIComponent(bankId)}`),
  resetProgress: (bankId: string, scope: 'wrong' | 'all') =>
    request<{ ok: boolean; scope: 'wrong' | 'all'; removed: number }>('POST', `/api/progress/${encodeURIComponent(bankId)}/reset`, { scope }),
  setWrongMark: (bankId: string, questionId: string, mark: 'in' | 'out' | null) =>
    request<{ ok: boolean; mark: 'in' | 'out' | null }>('POST', `/api/progress/${encodeURIComponent(bankId)}/wrong-mark`, {
      questionId,
      mark,
    }),

  parseFile: uploadParse,
  parseText: (text: string, engine: 'local' | 'ai', fileName?: string) =>
    request<ParseResult>('POST', '/api/parse-text', { text, engine, fileName }, engine === 'ai' ? 240000 : 30000),

  settings: () => request<PublicSettings>('GET', '/api/settings'),
  today: () => request<{ date: string; answered: number; correct: number; goal: number; streak: number }>('GET', '/api/today'),
  updateSettings: (patch: unknown) => request<PublicSettings>('PUT', '/api/settings', patch),
  testAi: (cfg: { baseUrl?: string; apiKey?: string; model?: string }) =>
    request<{ ok: boolean; message: string }>('POST', '/api/ai/test', cfg, 60000),
  aiModels: (cfg: { baseUrl?: string; apiKey?: string }) =>
    request<{ ok: boolean; models: string[]; message: string }>('POST', '/api/ai/models', cfg, 60000),

  restoreBuiltin: () => request<{ ok: boolean; id: string; questionCount: number }>('POST', '/api/restore-builtin'),
  importBackup: (data: unknown) => request<{ ok: boolean }>('POST', '/api/import/backup', data),
};

export const BACKUP_URL = '/api/export/backup';
