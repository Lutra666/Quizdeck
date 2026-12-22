import type { QuestionType, Mastery, PracticeMode } from './types';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const TYPE_LABEL: Record<QuestionType, string> = {
  single: '单选',
  multi: '多选',
  judge: '判断',
  fill: '填空',
};

export const MASTERY_LABEL: Record<Mastery, string> = {
  new: '新题',
  weak: '薄弱',
  learning: '学习中',
  mastered: '已掌握',
};

export const MODE_LABEL: Record<PracticeMode, string> = {
  practice: '顺序练习',
  random: '随机乱序',
  wrong: '错题本',
  fav: '收藏夹',
  review: '智能复习',
  exam: '模拟考试',
};

export const REVIEW_SIZE = 20;

export const DEFAULT_SERVER_PORT = 47800;

export const APP_VERSION = '1.19.1';

/** 首个支持 APK 前端热更新的原生壳版本；主机下发的前端包要求壳版本不低于此值 */
export const LIVE_UPDATE_MIN_SHELL = '1.7.0';
