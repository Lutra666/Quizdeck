import React, { useEffect, useState } from 'react';
import type { Question, QuestionRecord } from '@shared/types';
import { RichText } from '@/lib/rich';
import { Modal } from '@/components/ui';

export function WrongBookBatchModal({
  open,
  onClose,
  questions,
  records,
  scope,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  questions: Question[];
  records: Record<string, QuestionRecord>;
  scope: 'current' | 'past';
  onApply: (ids: string[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected(new Set());
      setBusy(false);
    }
  }, [open]);

  const allSelected = questions.length > 0 && selected.size === questions.length;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (!selected.size || busy) return;
    setBusy(true);
    try {
      await onApply([...selected]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={scope === 'current' ? '批量管理：当前错题' : '批量管理：已纠正错题'}
      subtitle={`共 ${questions.length} 题 · 已选 ${selected.size} 题`}
      maxWidth={560}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn btn-primary" onClick={() => void submit()} disabled={!selected.size || busy}>
            {busy ? '处理中…' : scope === 'current' ? `移出错题本（${selected.size}）` : `重新加入错题本（${selected.size}）`}
          </button>
        </>
      }
    >
      {questions.length === 0 ? (
        <div className="text-sm text-muted text-center py-6">没有可管理的题目</div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 mb-2">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelected(allSelected ? new Set() : new Set(questions.map((q) => q.id)))}
            >
              {allSelected ? '取消全选' : '全选'}
            </button>
            <span className="text-xs text-muted">
              {scope === 'current' ? '移出后归入「已纠正」，之后仍可重新加入' : '重新加入后回到「当前错题」'}
            </span>
          </div>
          <div className="divide-y divide-line max-h-[46vh] overflow-y-auto pr-1">
            {questions.map((q, i) => {
              const rec = records[q.id];
              return (
                <label key={q.id} className="flex items-start gap-2.5 py-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="mt-1 w-4 h-4 accent-[var(--primary)] shrink-0"
                    checked={selected.has(q.id)}
                    onChange={() => toggle(q.id)}
                    aria-label={`选择第 ${i + 1} 题`}
                  />
                  <span className="text-xs text-muted mt-0.5 w-6 shrink-0 tabular-nums">{i + 1}.</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm leading-relaxed line-clamp-2">
                      <RichText text={q.stem} inline />
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px] text-muted">
                      <span className="chip bg-surface2 border border-line text-muted font-normal">{q.tag || '未分类'}</span>
                      {rec && rec.wrongCount > 0 && (
                        <span className="chip bg-badsoft text-badink font-normal">错 {rec.wrongCount} 次</span>
                      )}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}
