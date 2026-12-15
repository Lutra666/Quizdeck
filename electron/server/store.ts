import fs from 'node:fs';
import path from 'node:path';
import type { Bank, BankMeta, BankProgress, DeviceInfo, Question, Settings } from '../../shared/types';
import { makeSeedBank, SEED_BANK_ID } from '../../shared/seed';
import { newId, gradeAnswer } from '../../shared/grade';
import { applyAnswer, localDateKey, totalAttempts } from '../../shared/mastery';

export interface StoredDevice extends DeviceInfo {
  token?: string;
  tokenHash: string;
}

export interface DataShape {
  version: 1;
  banks: Bank[];
  progress: Record<string, BankProgress>;
  settings: Settings;
  devices: StoredDevice[];
  createdAt: number;
}

export type StoreEventType = 'banks' | 'progress' | 'devices' | 'settings';
export interface StoreEvent {
  type: StoreEventType;
  bankId?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  serverName: 'QuizDeck 主机',
  dailyGoal: 20,
  ai: { enabled: false, baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
};

export function emptyProgress(): BankProgress {
  return { records: {}, favIds: [], daily: {} };
}

export function sanitizeQuestions(input: unknown): Question[] {
  if (!Array.isArray(input)) return [];
  const usedIds = new Set<string>();
  const out: Question[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const type = ['single', 'multi', 'judge', 'fill'].includes(String(r.type)) ? (r.type as Question['type']) : 'single';
    let options: string[] = Array.isArray(r.options) ? r.options.map((o) => String(o ?? '')) : [];
    if (type === 'judge') options = ['正确', '错误'];
    if (type === 'fill') options = [];
    let answer: Question['answer'] = null;
    if (type === 'single' || type === 'judge') {
      answer = typeof r.answer === 'number' && Number.isInteger(r.answer) ? r.answer : null;
    } else if (type === 'multi') {
      answer = Array.isArray(r.answer) ? (r.answer.map(Number).filter((n) => Number.isInteger(n)) as number[]) : null;
    } else if (type === 'fill') {
      answer = Array.isArray(r.answer) ? r.answer.map(String) : typeof r.answer === 'string' ? [r.answer] : null;
    }
    let id = typeof r.id === 'string' && r.id ? r.id : newId('q');
    while (usedIds.has(id)) id = newId('q');
    usedIds.add(id);
    out.push({
      id,
      type,
      stem: String(r.stem ?? '').trim(),
      options,
      answer,
      explanation: String(r.explanation ?? ''),
      tag: String(r.tag ?? '').trim() || '未分类',
    });
  }
  return out;
}

export class Store {
  readonly dataDir: string;
  private readonly dataFile: string;
  private readonly snapDir: string;
  data: DataShape;
  private listeners = new Set<(e: StoreEvent) => void>();
  private lastSnapshotAt = 0;
  private lastSaveAt = 0;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.dataFile = path.join(dataDir, 'data.json');
    this.snapDir = path.join(dataDir, 'snapshots');
    this.data = this.load();
  }

  onEvent(cb: (e: StoreEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(type: StoreEventType, bankId?: string): void {
    const evt: StoreEvent = { type, bankId };
    for (const cb of this.listeners) {
      try {
        cb(evt);
      } catch {
        /* ignore listener errors */
      }
    }
  }

  private freshData(): DataShape {
    const now = Date.now();
    return {
      version: 1,
      banks: [makeSeedBank(now)],
      progress: {},
      settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      devices: [],
      createdAt: now,
    };
  }

  private normalize(raw: unknown): DataShape {
    const base = this.freshData();
    if (!raw || typeof raw !== 'object') return base;
    const r = raw as Partial<DataShape>;
    const data: DataShape = {
      version: 1,
      banks: Array.isArray(r.banks) ? r.banks : [],
      progress: r.progress && typeof r.progress === 'object' ? r.progress : {},
      settings: { ...base.settings, ...(r.settings ?? {}), ai: { ...base.settings.ai, ...(r.settings?.ai ?? {}) } },
      devices: Array.isArray(r.devices) ? r.devices : [],
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    };
    data.banks = data.banks
      .filter((b) => b && typeof b === 'object' && typeof b.id === 'string')
      .map((b) => ({
        id: b.id,
        name: String(b.name || '未命名题库'),
        builtin: !!b.builtin,
        source: b.source ? String(b.source) : undefined,
        createdAt: Number(b.createdAt) || Date.now(),
        updatedAt: Number(b.updatedAt) || Date.now(),
        questions: sanitizeQuestions(b.questions),
      }));
    if (!data.banks.some((b) => b.id === SEED_BANK_ID)) {
      data.banks.unshift(makeSeedBank(data.createdAt));
    }
    for (const k of Object.keys(data.progress)) {
      const p = data.progress[k];
      if (!p || typeof p !== 'object') {
        data.progress[k] = emptyProgress();
        continue;
      }
      p.records = p.records && typeof p.records === 'object' ? p.records : {};
      p.favIds = Array.isArray(p.favIds) ? p.favIds : [];
      p.daily = p.daily && typeof p.daily === 'object' ? p.daily : {};
    }
    return data;
  }

  private tryRecoverSnapshot(): DataShape | null {
    try {
      if (!fs.existsSync(this.snapDir)) return null;
      const files = fs
        .readdirSync(this.snapDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .reverse();
      for (const f of files) {
        try {
          const raw = JSON.parse(fs.readFileSync(path.join(this.snapDir, f), 'utf8'));
          return this.normalize(raw);
        } catch {
          /* try next */
        }
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  private load(): DataShape {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.snapDir, { recursive: true });
    if (fs.existsSync(this.dataFile)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
        const data = this.normalize(raw);
        this.data = data;
        this.snapshotIfDue(true);
        return data;
      } catch {
        try {
          fs.copyFileSync(this.dataFile, `${this.dataFile}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
        const recovered = this.tryRecoverSnapshot();
        if (recovered) {
          this.data = recovered;
          this.writeNow(recovered);
          return recovered;
        }
      }
    }
    const fresh = this.freshData();
    this.data = fresh;
    this.writeNow(fresh);
    return fresh;
  }

  private writeNow(data: DataShape): void {
    const tmp = `${this.dataFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  save(): void {
    this.writeNow(this.data);
    this.lastSaveAt = Date.now();
    this.snapshotIfDue(false);
  }

  snapshotIfDue(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastSnapshotAt < 5 * 60 * 1000) return;
    this.lastSnapshotAt = now;
    try {
      const name = `data-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`;
      fs.writeFileSync(path.join(this.snapDir, name), JSON.stringify(this.data), 'utf8');
      const files = fs
        .readdirSync(this.snapDir)
        .filter((f) => f.startsWith('data-') && f.endsWith('.json'))
        .sort();
      while (files.length > 10) {
        const old = files.shift()!;
        try {
          fs.unlinkSync(path.join(this.snapDir, old));
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* snapshot failure must not break saves */
    }
  }

  /* ---------- banks ---------- */

  listBankMetas(): BankMeta[] {
    return this.data.banks
      .slice()
      .sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || b.updatedAt - a.updatedAt)
      .map((b) => {
        const p = this.data.progress[b.id];
        let answeredCount = 0;
        let attempts = 0;
        let correct = 0;
        if (p && p.records) {
          for (const rec of Object.values(p.records)) {
            if (rec && rec.attempts > 0) {
              answeredCount++;
              attempts += rec.attempts;
              correct += rec.correct;
            }
          }
        }
        return {
          id: b.id,
          name: b.name,
          builtin: b.builtin,
          source: b.source,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
          questionCount: b.questions.length,
          answeredCount,
          accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
          tags: [...new Set(b.questions.map((q) => q.tag).filter(Boolean))],
        };
      });
  }

  getBank(id: string): Bank | undefined {
    return this.data.banks.find((b) => b.id === id);
  }

  createBank(input: { name?: string; questions?: unknown; source?: string }): Bank {
    const now = Date.now();
    const bank: Bank = {
      id: newId('bank'),
      name: String(input.name || '未命名题库').trim() || '未命名题库',
      source: input.source ? String(input.source) : undefined,
      createdAt: now,
      updatedAt: now,
      questions: sanitizeQuestions(input.questions ?? []),
    };
    this.data.banks.push(bank);
    this.save();
    this.emit('banks', bank.id);
    return bank;
  }

  updateBank(id: string, patch: { name?: string; questions?: unknown; source?: string }): Bank | null {
    const bank = this.getBank(id);
    if (!bank) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) bank.name = patch.name.trim();
    if (patch.source !== undefined) bank.source = String(patch.source);
    if (patch.questions !== undefined) bank.questions = sanitizeQuestions(patch.questions);
    bank.updatedAt = Date.now();
    this.save();
    this.emit('banks', id);
    return bank;
  }

  appendQuestions(id: string, questions: unknown): Bank | null {
    const bank = this.getBank(id);
    if (!bank) return null;
    const added = sanitizeQuestions(questions);
    bank.questions.push(...added);
    bank.updatedAt = Date.now();
    this.save();
    this.emit('banks', id);
    return bank;
  }

  deleteBank(id: string): { ok: boolean; error?: string } {
    const bank = this.getBank(id);
    if (!bank) return { ok: false, error: '题库不存在' };
    if (bank.builtin || id === SEED_BANK_ID) return { ok: false, error: '内置题库不可删除' };
    this.data.banks = this.data.banks.filter((b) => b.id !== id);
    delete this.data.progress[id];
    this.save();
    this.emit('banks', id);
    return { ok: true };
  }

  restoreBuiltin(): Bank {
    const now = Date.now();
    const idx = this.data.banks.findIndex((b) => b.id === SEED_BANK_ID);
    const seed = makeSeedBank(now);
    if (idx >= 0) {
      const existing = this.data.banks[idx];
      existing.questions = seed.questions;
      existing.name = seed.name;
      existing.source = seed.source;
      existing.updatedAt = now;
    } else {
      this.data.banks.unshift(seed);
    }
    delete this.data.progress[SEED_BANK_ID];
    this.save();
    this.emit('banks', SEED_BANK_ID);
    this.emit('progress', SEED_BANK_ID);
    return this.getBank(SEED_BANK_ID)!;
  }

  /* ---------- progress ---------- */

  getProgress(bankId: string): BankProgress {
    const p = this.data.progress[bankId];
    if (!p) return emptyProgress();
    if (!p.records) p.records = {};
    if (!Array.isArray(p.favIds)) p.favIds = [];
    if (!p.daily) p.daily = {};
    return p;
  }

  submitAnswers(
    bankId: string,
    items: { questionId: string; answer: unknown; selfCorrect?: boolean }[]
  ): { results: { questionId: string; correct: boolean }[]; notFound: string[] } | null {
    const bank = this.getBank(bankId);
    if (!bank) return null;
    const progress = this.getProgress(bankId);
    this.data.progress[bankId] = progress;
    const now = Date.now();
    const dateKey = localDateKey(now);
    const results: { questionId: string; correct: boolean }[] = [];
    const notFound: string[] = [];
    let seq = totalAttempts(progress.records);
    for (const item of items) {
      const q = bank.questions.find((x) => x.id === item.questionId);
      if (!q) {
        notFound.push(String(item.questionId));
        continue;
      }
      const correct = item.selfCorrect === true ? true : gradeAnswer(q, item.answer);
      seq += 1;
      progress.records[q.id] = applyAnswer(progress.records[q.id], correct, item.answer, now, seq);
      const day = progress.daily[dateKey] ?? { answered: 0, correct: 0 };
      day.answered += 1;
      if (correct) day.correct += 1;
      progress.daily[dateKey] = day;
      results.push({ questionId: q.id, correct });
    }
    this.save();
    if (results.length) this.emit('progress', bankId);
    return { results, notFound };
  }

  toggleFav(bankId: string, questionId: string): string[] | null {
    const bank = this.getBank(bankId);
    if (!bank || !bank.questions.some((q) => q.id === questionId)) return null;
    const progress = this.getProgress(bankId);
    this.data.progress[bankId] = progress;
    const idx = progress.favIds.indexOf(questionId);
    if (idx >= 0) progress.favIds.splice(idx, 1);
    else progress.favIds.push(questionId);
    this.save();
    this.emit('progress', bankId);
    return progress.favIds.slice();
  }

  setLastPos(bankId: string, pos: { mode: string; tag: string; index: number }): boolean {
    if (!this.getBank(bankId)) return false;
    const progress = this.getProgress(bankId);
    this.data.progress[bankId] = progress;
    progress.lastPos = { mode: String(pos.mode || 'practice'), tag: String(pos.tag || 'ALL'), index: Number(pos.index) || 0 };
    this.save();
    return true;
  }

  clearProgress(bankId: string): boolean {
    return this.resetProgress(bankId, 'all') !== null;
  }

  /**
   * scope='wrong'：仅移除当前错题（lastCorrect=false）的记录，其余题目进度、收藏与每日统计保留；
   * scope='all'：清空该题库全部做题进度。
   */
  resetProgress(bankId: string, scope: 'wrong' | 'all'): { removed: number } | null {
    if (!this.getBank(bankId)) return null;
    const progress = this.getProgress(bankId);
    if (scope === 'all') {
      const removed = Object.keys(progress.records || {}).length;
      this.data.progress[bankId] = emptyProgress();
      this.save();
      this.emit('progress', bankId);
      return { removed };
    }
    let removed = 0;
    for (const [qid, rec] of Object.entries(progress.records || {})) {
      if (rec && rec.lastCorrect === false) {
        delete progress.records[qid];
        removed++;
      }
    }
    if (removed > 0) {
      this.save();
      this.emit('progress', bankId);
    }
    return { removed };
  }

  /**
   * 手动移出 / 移入错题本：mark='out' 移出当前错题本（进入历史错题）；'in' 重新加入当前错题本；null 清除标记。
   * 仅对已有作答记录的题目生效，不改变作答次数与复习间隔。
   */
  setWrongMark(bankId: string, questionId: string, mark: 'in' | 'out' | null): 'ok' | 'not_found' | 'no_record' {
    const bank = this.getBank(bankId);
    if (!bank || !bank.questions.some((q) => q.id === questionId)) return 'not_found';
    const progress = this.getProgress(bankId);
    const rec = progress.records[questionId];
    if (!rec || !rec.attempts) return 'no_record';
    this.data.progress[bankId] = progress;
    if (mark === 'in' || mark === 'out') rec.wrongMark = mark;
    else delete rec.wrongMark;
    this.save();
    this.emit('progress', bankId);
    return 'ok';
  }

  /** 今日全题库合计（用于每日目标） */
  todayStats(now: number = Date.now()): { date: string; answered: number; correct: number; goal: number; streak: number } {
    const date = localDateKey(now);
    let answered = 0;
    let correct = 0;
    for (const p of Object.values(this.data.progress)) {
      const d = p?.daily?.[date];
      if (d) {
        answered += Number(d.answered) || 0;
        correct += Number(d.correct) || 0;
      }
    }
    return { date, answered, correct, goal: this.data.settings.dailyGoal || 20, streak: this.streakDays(now) };
  }

  /** 连续学习天数：今天有作答从今天起算，否则从昨天起算；任意题库当日有作答即算一天 */
  streakDays(now: number = Date.now()): number {
    const active = new Set<string>();
    for (const p of Object.values(this.data.progress)) {
      for (const [d, v] of Object.entries(p?.daily ?? {})) {
        if (v && Number(v.answered) > 0) active.add(d);
      }
    }
    let streak = 0;
    const cursor = new Date(now);
    if (!active.has(localDateKey(cursor.getTime()))) cursor.setDate(cursor.getDate() - 1);
    while (active.has(localDateKey(cursor.getTime()))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  /* ---------- settings ---------- */

  updateSettings(patch: {
    serverName?: string;
    dailyGoal?: number;
    ai?: Partial<Settings['ai']> & { clearKey?: boolean };
  }): Settings {
    if (typeof patch.serverName === 'string' && patch.serverName.trim()) {
      this.data.settings.serverName = patch.serverName.trim().slice(0, 40);
    }
    if (patch.dailyGoal !== undefined) {
      const n = Math.round(Number(patch.dailyGoal));
      if (Number.isFinite(n) && n >= 1) this.data.settings.dailyGoal = Math.min(1000, n);
    }
    if (patch.ai && typeof patch.ai === 'object') {
      const ai = this.data.settings.ai;
      if (typeof patch.ai.enabled === 'boolean') ai.enabled = patch.ai.enabled;
      if (typeof patch.ai.baseUrl === 'string' && patch.ai.baseUrl.trim()) ai.baseUrl = patch.ai.baseUrl.trim();
      if (typeof patch.ai.model === 'string' && patch.ai.model.trim()) ai.model = patch.ai.model.trim();
      if (typeof patch.ai.apiKey === 'string' && patch.ai.apiKey.trim()) ai.apiKey = patch.ai.apiKey.trim();
      if (patch.ai.clearKey) ai.apiKey = '';
    }
    this.save();
    this.emit('settings');
    return this.data.settings;
  }

  /* ---------- devices ---------- */

  addDevice(d: StoredDevice): void {
    this.data.devices.push(d);
    this.save();
    this.emit('devices');
  }

  listDevices(): DeviceInfo[] {
    return this.data.devices.map(({ tokenHash: _th, ...rest }) => rest);
  }

  findDeviceByTokenHash(hash: string): StoredDevice | undefined {
    return this.data.devices.find((d) => d.tokenHash === hash);
  }

  removeDevice(id: string): boolean {
    const before = this.data.devices.length;
    this.data.devices = this.data.devices.filter((d) => d.id !== id);
    if (this.data.devices.length === before) return false;
    this.save();
    this.emit('devices');
    return true;
  }

  touchDevice(id: string): void {
    const d = this.data.devices.find((x) => x.id === id);
    if (!d) return;
    if (Date.now() - d.lastSeenAt > 30000) {
      d.lastSeenAt = Date.now();
      this.save();
    }
  }

  /* ---------- backup ---------- */

  exportBackup(): { app: 'quizdeck'; version: 1; exportedAt: number; banks: Bank[]; progress: Record<string, BankProgress> } {
    return {
      app: 'quizdeck',
      version: 1,
      exportedAt: Date.now(),
      banks: this.data.banks,
      progress: this.data.progress,
    };
  }

  importBackup(payload: unknown): { ok: boolean; error?: string } {
    if (!payload || typeof payload !== 'object') return { ok: false, error: '备份文件格式无效' };
    const p = payload as { app?: string; banks?: unknown; progress?: unknown };
    if (p.app !== 'quizdeck' || !Array.isArray(p.banks)) return { ok: false, error: '不是有效的 QuizDeck 备份文件' };
    const normalized = this.normalize({
      banks: p.banks,
      progress: p.progress,
      settings: this.data.settings,
      devices: this.data.devices,
      createdAt: this.data.createdAt,
    });
    this.data.banks = normalized.banks;
    this.data.progress = normalized.progress;
    this.save();
    this.emit('banks');
    this.emit('progress');
    return { ok: true };
  }
}
