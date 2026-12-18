import React, { useEffect, useState } from 'react';
import { Check, X, RotateCcw, Star, Lightbulb, Send, BookMarked } from 'lucide-react';
import type { Question, QuestionRecord } from '@shared/types';
import { LETTERS, TYPE_LABEL, MASTERY_LABEL } from '@shared/constants';
import { masteryOf, nextReviewLabel, normalizeRecord } from '@shared/mastery';
import { RichText } from '@/lib/rich';
import { cx } from '@/components/ui';

export interface AnsweredState {
  chosen: unknown;
  correct: boolean;
}

export function answerDisplay(q: Question, ans: unknown): string {
  if (ans === null || ans === undefined || ans === '') return '未作答';
  if (q.type === 'single' || q.type === 'judge') {
    const i = Number(ans);
    return `${LETTERS[i] ?? '?'}. ${q.options[i] ?? ''}`;
  }
  if (q.type === 'multi') {
    const arr = Array.isArray(ans) ? (ans as number[]).slice().sort((a, b) => a - b) : [];
    if (!arr.length) return '未作答';
    return arr.map((i) => `${LETTERS[i]}. ${q.options[i] ?? ''}`).join('；');
  }
  return String(ans);
}

export function correctDisplay(q: Question): string {
  if (q.answer === null || q.answer === undefined) return '暂无答案';
  if (q.type === 'fill') return (q.answer as string[]).join(' / ');
  if (q.type === 'multi') {
    return (q.answer as number[]).map((i) => `${LETTERS[i]}. ${q.options[i] ?? ''}`).join('；');
  }
  const i = Number(q.answer);
  return `${LETTERS[i] ?? '?'}. ${q.options[i] ?? ''}`;
}

const MASTERY_DOT: Record<string, string> = {
  new: 'bg-linestrong',
  weak: 'bg-bad',
  learning: 'bg-warn',
  mastered: 'bg-ok',
};

export interface QuestionCardProps {
  q: Question;
  index: number;
  total: number;
  answered: boolean;
  chosen: unknown;
  correct: boolean;
  fav: boolean;
  record?: QuestionRecord;
  /** 当前累计答题序号（用于显示“再答 N 题后复习”） */
  currentSeq?: number;
  isExam: boolean;
  examAnswer: unknown;
  onExamChange: (ans: unknown) => void;
  onExamToggle?: (idx: number) => void;
  onSubmit: (answer: unknown) => void;
  onRedo: () => void;
  onToggleFav: () => void;
  onSelfEval?: () => void;
  /** 错题本模式：单题「移出错题本 / 加入错题本」按钮 */
  wrongActionLabel?: string;
  onWrongAction?: () => void;
  /** 错题速记模式：当前展示位是否为速记重复位，以及连续答对进度 */
  drillInfo?: { isDrill: boolean; streak: number; target: number };
  drillEnabled?: boolean;
  hideRedo?: boolean;
  /** 题目出处（题库来源），展示在题卡信息栏 */
  sourceLabel?: string;
}

export function QuestionCard({
  q,
  index,
  total,
  answered,
  chosen,
  correct,
  fav,
  record,
  currentSeq = 0,
  isExam,
  examAnswer,
  onExamChange,
  onExamToggle,
  onSubmit,
  onRedo,
  onToggleFav,
  onSelfEval,
  wrongActionLabel,
  onWrongAction,
  drillInfo,
  drillEnabled,
  hideRedo,
  sourceLabel,
}: QuestionCardProps) {
  const [multiSel, setMultiSel] = useState<number[]>([]);
  const [singleSel, setSingleSel] = useState<number | null>(null);
  const [fillText, setFillText] = useState('');
  const mastery = masteryOf(record);

  const examMulti: number[] = isExam && Array.isArray(examAnswer) ? (examAnswer as number[]) : [];
  const examFill: string = isExam && typeof examAnswer === 'string' ? examAnswer : '';
  const multiChecked = isExam ? examMulti : multiSel;
  const fillValue = isExam ? examFill : fillText;

  const optionState = (i: number): 'idle' | 'selected' | 'correct' | 'wrong' | 'dim' => {
    if (isExam) {
      const picked = q.type === 'multi' ? examMulti.includes(i) : examAnswer === i;
      return picked ? 'selected' : 'idle';
    }
    if (!answered) {
      if (q.type === 'multi') return multiSel.includes(i) ? 'selected' : 'idle';
      if (q.type === 'single' || q.type === 'judge') return singleSel === i ? 'selected' : 'idle';
      return 'idle';
    }
    const correctOpt =
      q.type === 'multi' ? Array.isArray(q.answer) && (q.answer as number[]).includes(i) : q.answer === i;
    const picked =
      q.type === 'multi'
        ? Array.isArray(chosen) && (chosen as number[]).includes(i)
        : chosen === i;
    if (correctOpt) return 'correct';
    if (picked) return 'wrong';
    return 'dim';
  };

  const handleOptionClick = (i: number) => {
    if (isExam) {
      if (q.type === 'multi') {
        if (onExamToggle) {
          onExamToggle(i);
        } else {
          const next = examMulti.includes(i) ? examMulti.filter((x) => x !== i) : [...examMulti, i].sort((a, b) => a - b);
          onExamChange(next);
        }
      } else {
        onExamChange(i);
      }
      return;
    }
    if (answered) return;
    if (q.type === 'multi') {
      setMultiSel((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b)));
    } else {
      // 单选 / 判断：点击只选中，需再点「提交答案」确认（避免误触直接判题）
      setSingleSel(i);
    }
  };

  const submitMulti = () => {
    if (!multiSel.length) return;
    onSubmit([...multiSel].sort((a, b) => a - b));
  };
  const submitSingle = () => {
    if (singleSel === null) return;
    onSubmit(singleSel);
  };
  const submitFill = () => {
    if (!fillText.trim()) return;
    onSubmit(fillText.trim());
  };

  // 选项题键盘操作（非考试）：1–6 / A–F 选择（多选切换），Enter / 空格 提交已选答案
  useEffect(() => {
    if (isExam || answered || q.type === 'fill') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const focused = document.activeElement as HTMLElement | null;
      const onOptionBtn = !!focused?.closest?.('.opt');
      let idx = -1;
      if (/^[1-6]$/.test(e.key)) idx = Number(e.key) - 1;
      else if (/^[a-fA-F]$/.test(e.key)) idx = e.key.toLowerCase().charCodeAt(0) - 97;
      if (idx >= 0) {
        if (idx >= q.options.length) return;
        e.preventDefault();
        if (q.type === 'multi') {
          setMultiSel((cur) => (cur.includes(idx) ? cur.filter((x) => x !== idx) : [...cur, idx].sort((a, b) => a - b)));
        } else {
          setSingleSel(idx);
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        // 焦点在按钮/链接上时保留其原生激活（空格不劫持；Enter 仅在选项按钮上改为提交已选答案）
        if (focused && (focused.tagName === 'BUTTON' || focused.tagName === 'A')) {
          if (!(e.key === 'Enter' && onOptionBtn)) return;
        }
        if (q.type === 'multi') {
          if (!multiSel.length) return;
          e.preventDefault();
          submitMulti();
        } else {
          if (singleSel === null) return;
          e.preventDefault();
          submitSingle();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="card p-4 sm:p-6 animate-question">
      <div className="flex items-center justify-between gap-2 mb-3">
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
              <button
                type="button"
                className="btn btn-sm"
                onClick={onWrongAction}
                title={wrongActionLabel}
              >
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

      {/* 进度条：当前题位置 */}
      <div className="h-1.5 rounded-full bg-surface2 overflow-hidden mb-4">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${Math.round(((index + 1) / Math.max(1, total)) * 100)}%` }}
        />
      </div>

      <div className="font-display text-[1.08rem] sm:text-[1.2rem] font-bold leading-relaxed mb-4 tracking-[0.005em]">
        <RichText text={q.stem} />
      </div>

      {q.type === 'fill' ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              className="input font-mono"
              placeholder="输入你的答案，回车提交"
              value={fillValue}
              disabled={!isExam && answered}
              onChange={(e) => {
                if (isExam) onExamChange(e.target.value);
                else setFillText(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isExam && !answered) {
                  e.preventDefault();
                  submitFill();
                }
              }}
              enterKeyHint="done"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            {!isExam && !answered && (
              <button className="btn btn-primary shrink-0" onClick={submitFill} disabled={!fillText.trim()}>
                <Send className="w-4 h-4" /> 提交
              </button>
            )}
          </div>
          {!isExam && answered && !correct && (
            <div className="flex items-center gap-2 flex-wrap text-sm">
              <span className="text-xs text-muted">参考答案</span>
              <span className="font-mono font-semibold text-okink bg-oksoft border border-ok/45 rounded-md px-2 py-0.5 break-words">
                {(q.answer as string[] | null)?.join(' / ') ?? '-'}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {q.options.map((opt, i) => {
            const st = optionState(i);
            return (
              <button
                key={i}
                type="button"
                data-state={st}
                className={cx(
                  'opt w-full text-left flex items-start gap-3 rounded-lg border border-line px-3.5 py-3 text-[0.95rem] leading-relaxed cursor-pointer bg-surface',
                  st === 'idle' && 'hover:border-primary hover:bg-primarysoft/60',
                  st === 'selected' && '!border-primary bg-primarysoft shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_14%,transparent)]',
                  st === 'correct' && '!border-ok bg-oksoft text-okink font-semibold shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_16%,transparent)]',
                  st === 'wrong' && '!border-bad/45 bg-badsoft/35 text-badink/75 opacity-60',
                  st === 'dim' && 'opacity-55 cursor-default',
                  !isExam && answered && 'cursor-default'
                )}
                onClick={() => handleOptionClick(i)}
                disabled={!isExam && answered}
                aria-pressed={st === 'selected'}
              >
                <span
                  className={cx(
                    'w-6 h-6 mt-0.5 rounded-md flex items-center justify-center text-xs font-bold shrink-0 border transition-colors',
                    st === 'correct' && 'bg-ok text-[color:var(--on-primary)] border-ok animate-badge',
                    st === 'wrong' && 'bg-bad/10 text-bad border-bad/50',
                    st === 'selected' && 'bg-primary text-[color:var(--on-primary)] border-primary',
                    st === 'idle' && 'bg-transparent border-linestrong text-muted',
                    st === 'dim' && 'bg-surface2 border-line text-muted'
                  )}
                >
                  {st === 'correct' ? <Check className="w-3.5 h-3.5" /> : st === 'wrong' ? <X className="w-3.5 h-3.5" /> : LETTERS[i]}
                </span>
                <span className="flex-1 min-w-0 break-words">
                  <RichText text={opt} inline />
                </span>
                {!isExam && answered && st === 'correct' && (
                  <span className="shrink-0 self-center rounded-full bg-ok text-[color:var(--on-primary)] px-2 py-0.5 text-[10px] font-bold tracking-wide animate-badge">
                    正确答案
                  </span>
                )}
                {!isExam && !answered && st === 'selected' && <Check className="w-4 h-4 text-primary mt-1 shrink-0" />}
              </button>
            );
          })}
          {!isExam && !answered && (
            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <span className="text-xs text-muted">
                {q.type === 'multi'
                  ? '多选题：选出全部正确选项后提交（全对才算对）'
                  : q.type === 'judge'
                    ? '判断题：点击选项后点「提交答案」确认'
                    : '单选题：点击选项后点「提交答案」确认'}
              </span>
              <button
                className="btn btn-primary shrink-0"
                onClick={q.type === 'multi' ? submitMulti : submitSingle}
                disabled={q.type === 'multi' ? !multiSel.length : singleSel === null}
              >
                <Send className="w-4 h-4" /> 提交答案
              </button>
            </div>
          )}
        </div>
      )}

      {!isExam && answered && (
        <>
          <div
            className={cx(
              'mt-4 rounded-xl border px-4 py-3.5 text-sm animate-pop',
              correct ? 'border-ok/45 bg-oksoft text-okink' : 'border-line bg-surface text-ink'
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
          </div>
          <div className="mt-3 rounded-xl bg-surface2 border border-line animate-pop overflow-hidden">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted px-4 pt-3 pb-1.5">
              <Lightbulb className="w-3.5 h-3.5" /> 解析
            </div>
            {/* 解析内容框内滚动：长解析不把卡片撑高，外部「上一题 / 下一题」按钮保持独立就近可用 */}
            <div className="explain-scroll px-4 pb-3 max-h-[30vh] sm:max-h-[280px] overflow-y-auto">
              {q.explanation ? (
                <RichText text={q.explanation} className="text-sm leading-relaxed pr-1.5" />
              ) : (
                <div className="text-sm text-muted">暂无解析</div>
              )}
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            {hideRedo ? (
              <span className="text-[11px] text-muted">错题速记中：本题会自动再次出现，无需重做</span>
            ) : (
              <button className="btn btn-sm btn-ghost text-muted" onClick={onRedo}>
                <RotateCcw className="w-3.5 h-3.5" /> 重做本题
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
