export type QuestionType = 'single' | 'multi' | 'judge' | 'fill';

export type AnswerValue = number | number[] | string[] | null;

export interface Question {
  id: string;
  type: QuestionType;
  stem: string;
  options: string[];
  answer: AnswerValue;
  explanation: string;
  tag: string;
}

export interface Bank {
  id: string;
  name: string;
  builtin?: boolean;
  source?: string;
  createdAt: number;
  updatedAt: number;
  questions: Question[];
}

export interface BankMeta {
  id: string;
  name: string;
  builtin?: boolean;
  source?: string;
  createdAt: number;
  updatedAt: number;
  questionCount: number;
  answeredCount: number;
  accuracy: number;
  tags: string[];
}

export interface QuestionRecord {
  attempts: number;
  correct: number;
  wrongCount: number;
  streak: number;
  lastCorrect: boolean;
  lastAnswer: unknown;
  lastAt: number;
  /** 题数间隔等级 0..6（0 = 待重学/立即回归，依次间隔 4/10/20/35/55/80 题） */
  stage?: number;
  /** 到期复习的累计答题序号（seqNow ≥ dueSeq 时到期） */
  dueSeq?: number;
}

export interface BankProgress {
  records: Record<string, QuestionRecord>;
  favIds: string[];
  daily: Record<string, { answered: number; correct: number }>;
  lastPos?: { mode: string; tag: string; index: number };
}

export interface AiSettings {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  serverName: string;
  dailyGoal: number;
  ai: AiSettings;
}

export interface DeviceInfo {
  id: string;
  name: string;
  ip: string;
  createdAt: number;
  lastSeenAt: number;
  /** 设备凭据（仅电脑端本机 /api/devices 返回，用于生成「直达链接」） */
  token?: string;
}

export interface ParseIssue {
  code: 'no-answer' | 'few-options' | 'answer-out-of-range' | 'duplicate' | 'no-stem' | 'bad-answer';
  message: string;
}

export interface ParsedQuestion extends Question {
  number: number;
  issues: ParseIssue[];
  sourceLine?: number;
}

export interface ParseResult {
  fileName: string;
  fileType: string;
  engine: 'local' | 'ai';
  textChars: number;
  questions: ParsedQuestion[];
  warnings: string[];
}

export interface MeResponse {
  isLocal: boolean;
  deviceId?: string;
  deviceName?: string;
  serverName: string;
  version: string;
  port: number;
}

export interface NetworkUrl {
  ip: string;
  adapter: string;
  url: string;
  recommended: boolean;
}

export interface NetworkInfo {
  port: number;
  urls: NetworkUrl[];
  pairingCode: string;
}

export interface PublicSettings {
  serverName: string;
  dailyGoal: number;
  ai: { enabled: boolean; baseUrl: string; model: string; hasKey: boolean };
}

export interface TodayStats {
  date: string;
  answered: number;
  correct: number;
  goal: number;
}

export interface BackupFile {
  app: 'quizdeck';
  version: 1;
  exportedAt: number;
  banks: Bank[];
  progress: Record<string, BankProgress>;
}

export type Mastery = 'new' | 'weak' | 'learning' | 'mastered';

export type PracticeMode = 'practice' | 'random' | 'wrong' | 'fav' | 'review' | 'exam';
