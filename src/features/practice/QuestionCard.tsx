import React, { useEffect } from 'react';
import { Check, X, Lightbulb, Send } from 'lucide-react';
import type { Question } from '@shared/types';
import { LETTERS, TYPE_LABEL } from '@shared/constants';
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

export interface QuestionDraft {
  single?: number | null;
  multi?: number[];
  fill?: string;
}

export interface QuestionCardProps {
  q: Question;
  answered: boolean;
  chosen: unknown;
  correct: boolean;
  draft: QuestionDraft;
  onDraftChange: (patch: Partial<QuestionDraft>) => void;
  isExam: boolean;
  examAnswer: unknown;
  onExamChange: (ans: unknown) => void;
  onExamToggle?: (idx: number) => void;
  onSubmit: (answer: unknown) => void;
}

/**
 * 题目框：内部只包含「题目本身（题干 + 选项/输入 + 提交）」与「解析」；
 * 题目信息栏、答题反馈、上一题/下一题等均由外部独立区块承载。
 */
export function QuestionCard({
  q,
  answered,
  chosen,
  correct,
  draft,
  onDraftChange,
  isExam,
  examAnswer,
  onExamChange,
  onExamToggle,
  onSubmit,
}: QuestionCardProps) {
  const multiSel = draft.multi ?? [];
  const singleSel = draft.single ?? null;
  const fillText = draft.fill ?? '';

  const examMulti: number[] = isExam && Array.isArray(examAnswer) ? (examAnswer as number[]) : [];
  const examFill: string = isExam && typeof examAnswer === 'string' ? examAnswer : '';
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
      const next = multiSel.includes(i) ? multiSel.filter((x) => x !== i) : [...multiSel, i].sort((a, b) => a - b);
      onDraftChange({ multi: next });
    } else {
      // 单选 / 判断：点击只选中，需再点「提交答案」确认（避免误触直接判题）
      onDraftChange({ single: i });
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
          const next = multiSel.includes(idx) ? multiSel.filter((x) => x !== idx) : [...multiSel, idx].sort((a, b) => a - b);
          onDraftChange({ multi: next });
        } else {
          onDraftChange({ single: idx });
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
                else onDraftChange({ fill: e.target.value });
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
        <div className="mt-4 rounded-xl bg-surface2 border border-line animate-pop overflow-hidden">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted px-4 pt-3 pb-1.5">
            <Lightbulb className="w-3.5 h-3.5" /> 解析
          </div>
          {/* 解析内容框内滚动：长解析不把卡片撑高 */}
          <div className="explain-scroll px-4 pb-3 max-h-[30vh] sm:max-h-[280px] overflow-y-auto">
            {q.explanation ? (
              <RichText text={q.explanation} className="text-sm leading-relaxed pr-1.5" />
            ) : (
              <div className="text-sm text-muted">暂无解析</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
