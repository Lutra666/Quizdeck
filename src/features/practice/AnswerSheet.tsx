import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Question } from '@shared/types';
import { Modal, cx } from '@/components/ui';

export type SheetStatus = 'correct' | 'wrong' | 'todo' | 'answered';

export function AnswerSheet({
  open,
  onClose,
  questions,
  currentIndex,
  onJump,
  statusOf,
  favIds,
  title,
  legend,
}: {
  open: boolean;
  onClose: () => void;
  questions: Question[];
  currentIndex: number;
  onJump: (i: number) => void;
  statusOf: (q: Question, i: number) => SheetStatus;
  favIds?: string[];
  title?: string;
  legend?: { label: string; cls: string }[];
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const items = useMemo(() => {
    const arr = questions.map((question, i) => ({ question, i }));
    if (!q) return arr;
    return arr.filter(
      ({ question }) =>
        question.stem.toLowerCase().includes(q) ||
        question.tag.toLowerCase().includes(q) ||
        question.options.some((o) => o.toLowerCase().includes(q))
    );
  }, [questions, q]);

  const defaultLegend = [
    { label: '未做', cls: 'bg-surface2 border-line text-muted' },
    { label: '答对', cls: 'bg-oksoft border-ok/50 text-okink' },
    { label: '答错', cls: 'bg-badsoft border-bad/50 text-badink' },
  ];

  return (
    <Modal open={open} onClose={onClose} title={title || '答题卡'} subtitle={`共 ${questions.length} 题 · 点击题号跳转`} maxWidth={560}>
      <div className="relative mb-3">
        <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          className="input !pl-9"
          name="sheet-search"
          placeholder="搜索题干 / 选项 / 分类…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mb-4 text-xs text-muted">
        {(legend || defaultLegend).map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5">
            <span className={cx('w-4 h-4 rounded-md border', l.cls)} />
            {l.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md border-2 border-primary bg-primarysoft" />
          当前
        </span>
      </div>
      {items.length === 0 ? (
        <div className="text-sm text-muted text-center py-8">没有匹配「{query}」的题目</div>
      ) : (
        <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
          {items.map(({ question, i }) => {
            const st = statusOf(question, i);
            const fav = favIds?.includes(question.id);
            return (
              <button
                key={question.id}
                onClick={() => {
                  onJump(i);
                  onClose();
                }}
                className={cx(
                  'relative h-10 rounded-lg border text-sm font-semibold transition-colors cursor-pointer hover:border-primary',
                  st === 'todo' && 'bg-surface2 border-line text-muted',
                  st === 'correct' && 'bg-oksoft border-ok/50 text-okink',
                  st === 'wrong' && 'bg-badsoft border-bad/50 text-badink',
                  st === 'answered' && 'bg-primarysoft border-primary/50 text-primaryink',
                  i === currentIndex && 'ring-2 ring-primary border-primary'
                )}
                title={`第 ${i + 1} 题`}
              >
                {i + 1}
                {fav && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-warn" />}
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
