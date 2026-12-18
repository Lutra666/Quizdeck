import React from 'react';
import { Check, X, Star, BookMarked, RotateCcw } from 'lucide-react';
import type { Question, QuestionRecord } from '@shared/types';
import { MASTERY_LABEL, TYPE_LABEL } from '@shared/constants';
import { masteryOf, nextReviewLabel, normalizeRecord } from '@shared/mastery';
import { cx } from '@/components/ui';
import { answerDisplay, correctDisplay } from './QuestionCard';

export interface DrillInfo {
  isDrill: boolean;
  streak: number;
  target: number;
}

const MASTERY_DOT: Record<string, string> = {
  new: 'bg-linestrong',
  weak: 'bg-bad',
  learning: 'bg-warn',
  mastered: 'bg-ok',
};

/** 独立题目信息栏：题号、题型、知识点、出处、掌握度、速记徽标、收藏/错题本操作与进度条（不属于题目框） */
export function QuestionMetaBar({
  q,
  index,
  total,
  record,
  isExam,
  fav,
  sourceLabel,
  drillInfo,
  wrongActionLabel,
  onWrongAction,
  onToggleFav,
}: {
  q: Question;
  index: number;
  total: number;
  record?: QuestionRecord;
  isExam: boolean;
  fav: boolean;
  sourceLabel?: string;
  drillInfo?: DrillInfo;
  wrongActionLabel?: string;
  onWrongAction?: () => void;
  onToggleFav: () => void;
}) {
  const mastery = masteryOf(record);
  const pct = total > 0 ? Math.round(((index + 1) / total) * 100) : 0;
  return (
    <div className="card p-4 sm:px-5 sm:py-4 animate-rise">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-muted flex-wrap">
          <span className="font-semibold text-ink text-sm">
            第 {index + 1} <span className="text-muted font-normal">/ {total} 题</span>
          </span>
          <span className="chip bg-primarysoft text-primaryink">题型：{TYPE_LABEL[q.type]}</span>
          <span className="chip bg-surface2 border border-line text-muted max-w-[11rem]" title={`知识点：${q.tag || '未分类'}`}>
            <span className="opacity-70 shrink-0">知识点：</span>
            <span className="truncate min-w-0">{q.tag || '未分类'}</span>
          </span>
          {sourceLabel && (
            <span className="chip bg-surface2 border border-line text-muted max-w-[13rem] sm:max-w-[18rem]" title={`出处：${sourceLabel}`}>
              <span className="opacity-70 shrink-0">出处：</span>
              <span className="truncate min-w-0">{sourceLabel}</span>
            </span>
          )}
          {drillInfo?.isDrill && (
            <span className="chip bg-warnsoft text-warnink inline-flex items-center gap-1">
              <BookMarked className="w-3 h-3" /> 错题速记 · 连对 {Math.min(drillInfo.streak, drillInfo.target)}/{drillInfo.target}
            </span>
          )}
          {!isExam && (
            <span className="inline-flex items-center gap-1 text-[11px]">
              <span className={cx('w-1.5 h-1.5 rounded-full', MASTERY_DOT[mastery])} />
              {MASTERY_LABEL[mastery]}
            </span>
          )}
        </div>
        {!isExam && (
          <div className="flex items-center gap-1.5 shrink-0">
            {wrongActionLabel && onWrongAction && (
              <button type="button" className="btn btn-sm" onClick={onWrongAction} title={wrongActionLabel}>
                <BookMarked className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{wrongActionLabel}</span>
              </button>
            )}
            <button
              className={cx('btn btn-sm', fav && '!text-warnink !border-warn/60 !bg-warnsoft')}
              onClick={onToggleFav}
              title="收藏本题"
            >
              <Star className={cx('w-3.5 h-3.5', fav && 'animate-badge')} fill={fav ? 'currentColor' : 'none'} />
              {fav ? '已收藏' : '收藏'}
            </button>
          </div>
        )}
      </div>
      <div className="h-1.5 rounded-full bg-surface2 overflow-hidden mt-3">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** 独立答题反馈卡：回答正确/有误、正确答案强调、错题速记进度、题数间隔复习与重做入口（不属于题目框） */
export function QuestionFeedback({
  q,
  chosen,
  correct,
  record,
  currentSeq,
  drillInfo,
  drillEnabled,
  hideRedo,
  onRedo,
  onSelfEval,
}: {
  q: Question;
  chosen: unknown;
  correct: boolean;
  record?: QuestionRecord;
  currentSeq: number;
  drillInfo?: DrillInfo;
  drillEnabled?: boolean;
  hideRedo?: boolean;
  onRedo: () => void;
  onSelfEval?: () => void;
}) {
  return (
    <div
      className={cx(
        'card p-4 sm:p-5 text-sm animate-pop',
        correct ? '!border-ok/45 !bg-oksoft text-okink' : 'text-ink'
      )}
    >
      <div className={cx('flex items-center gap-1.5 font-semibold', !correct && 'text-bad')}>
        {correct ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}
        {correct ? '回答正确' : '回答有误'}
      </div>
      {!correct && (
        <div className="mt-2 space-y-2">
          <div className="text-xs sm:text-[0.8rem] leading-relaxed text-badink/80 break-words">
            <span className="font-medium opacity-80">你的答案：</span>
            {answerDisplay(q, chosen)}
          </div>
          <div className="rounded-xl border border-ok/50 bg-oksoft px-3.5 py-3 text-okink shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_12%,transparent)]">
            <div className="flex items-center gap-1 text-[11px] font-bold tracking-wide opacity-85">
              <Check className="w-3.5 h-3.5" /> 正确答案
            </div>
            <div className="mt-1 text-[1.02rem] sm:text-[1.1rem] font-bold leading-relaxed break-words">
              {correctDisplay(q)}
            </div>
          </div>
        </div>
      )}
      {!correct && q.type === 'fill' && onSelfEval && (
        <button className="btn btn-sm mt-2.5" onClick={onSelfEval}>
          我答对了，按自评改判正确
        </button>
      )}
      {drillInfo?.isDrill && (
        <div
          className={cx(
            'mt-2.5 rounded-lg border px-3 py-2 text-xs font-medium leading-relaxed',
            drillInfo.streak >= drillInfo.target
              ? 'border-ok/45 bg-oksoft text-okink'
              : 'border-warn/40 bg-warnsoft/70 text-warnink'
          )}
        >
          {drillInfo.streak >= drillInfo.target
            ? `错题速记完成：已连续答对 ${drillInfo.target} 次，本题回到正常复习`
            : correct
              ? `错题速记进度：连续答对 ${drillInfo.streak}/${drillInfo.target} 次，还需再连对 ${Math.max(0, drillInfo.target - drillInfo.streak)} 次`
              : `错题速记：连续答对已清零（0/${drillInfo.target}），本题会自动再次出现`}
        </div>
      )}
      {(() => {
        const r = normalizeRecord(record);
        if (!r) return null;
        return (
          <div
            className={cx(
              'mt-2.5 pt-2.5 border-t text-xs flex items-center gap-1.5 flex-wrap',
              correct ? 'border-current/15 opacity-85' : 'border-line text-muted'
            )}
          >
            <span className="font-semibold">题数间隔复习</span>
            {r.lastCorrect === false ? (
              <span>
                {drillEnabled
                  ? '答错已进入错题速记，并重置为立即到期（进入错题本）'
                  : '答错已重置：立即到期（进入错题本，智能复习优先回归）'}
              </span>
            ) : (
              <span>
                下次复习：{nextReviewLabel(r, currentSeq)}（当前间隔 {r.interval} 题）
              </span>
            )}
          </div>
        );
      })()}
      <div className={cx('mt-3 pt-3 border-t flex justify-end items-center gap-2', correct ? 'border-current/15' : 'border-line')}>
        {hideRedo ? (
          <span className="text-[11px] text-muted">错题速记中：本题会自动再次出现，无需重做</span>
        ) : (
          <button className="btn btn-sm btn-ghost text-muted" onClick={onRedo}>
            <RotateCcw className="w-3.5 h-3.5" /> 重做本题
          </button>
        )}
      </div>
    </div>
  );
}
