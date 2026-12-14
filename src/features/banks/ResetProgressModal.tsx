import React, { useEffect, useState } from 'react';
import { RotateCcw, Eraser } from 'lucide-react';
import { useApp } from '@/store';
import { api } from '@/api';
import { Modal, Spinner } from '@/components/ui';

export interface ResetTarget {
  id: string;
  name: string;
}

export function ResetProgressModal({ bank, onClose }: { bank: ResetTarget | null; onClose: () => void }) {
  const { activeBankId, refreshBanks, reloadActive, refreshProgress, toast } = useApp();
  const [stats, setStats] = useState<{ wrong: number; answered: number; fav: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'wrong' | 'all' | ''>('');

  useEffect(() => {
    if (!bank) return;
    let cancelled = false;
    setStats(null);
    setLoading(true);
    api
      .progress(bank.id)
      .then((p) => {
        if (cancelled) return;
        const recs = Object.values(p.records || {});
        setStats({
          wrong: recs.filter((r) => r && r.lastCorrect === false).length,
          answered: recs.filter((r) => r && r.attempts > 0).length,
          fav: (p.favIds || []).length,
        });
      })
      .catch(() => {
        if (!cancelled) setStats({ wrong: 0, answered: 0, fav: 0 });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bank]);

  const doReset = async (scope: 'wrong' | 'all') => {
    if (!bank || busy) return;
    setBusy(scope);
    try {
      const r = await api.resetProgress(bank.id, scope);
      if (bank.id === activeBankId) await Promise.all([reloadActive(), refreshProgress(bank.id)]);
      await refreshBanks();
      toast(scope === 'wrong' ? `已重置 ${r.removed} 道错题` : '已清空该题库的做题进度', 'ok');
      onClose();
    } catch (e) {
      toast((e as Error).message || '重置失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const wrongCount = stats?.wrong ?? 0;
  const answeredCount = stats?.answered ?? 0;
  const hasWrong = !!stats && wrongCount > 0;
  const hasAny = !!stats && (answeredCount > 0 || (stats.fav ?? 0) > 0);

  return (
    <Modal
      open={!!bank}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="重置学习进度"
      maxWidth={460}
      footer={
        <button className="btn" onClick={onClose} disabled={!!busy}>
          取消
        </button>
      }
    >
      {bank && (
        <div className="space-y-3">
          <p className="text-sm text-muted leading-relaxed">
            题库「<span className="font-medium text-ink break-all">{bank.name}</span>」里的题目不会被删除，只会重置学习记录，重置后无法撤销。
          </p>

          {loading && !stats ? (
            <div className="flex items-center gap-2 text-xs text-muted py-2">
              <Spinner /> 正在统计当前进度…
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={!hasWrong || !!busy}
                onClick={() => void doReset('wrong')}
                className="w-full text-left rounded-xl border border-line bg-surface p-3.5 flex items-start gap-3 transition-colors hover:border-primary/50 hover:bg-surface2 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:border-line disabled:hover:bg-surface"
              >
                <span className="w-9 h-9 rounded-lg bg-warnsoft text-warnink flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 flex-wrap font-semibold text-sm">
                    重置当前错题
                    <span className="chip bg-warnsoft text-warnink font-normal tabular-nums">{wrongCount} 道</span>
                  </span>
                  <span className="block text-xs text-muted mt-1 leading-relaxed">
                    把错题本里的题目恢复为「新题」，其他题目的掌握度、复习计划、收藏与今日统计都会保留。
                  </span>
                </span>
                <span className="shrink-0 self-center text-xs font-medium text-primary">
                  {busy === 'wrong' ? <Spinner /> : hasWrong ? '重置错题' : '暂无错题'}
                </span>
              </button>

              <button
                type="button"
                disabled={!hasAny || !!busy}
                onClick={() => void doReset('all')}
                className="w-full text-left rounded-xl border border-line bg-surface p-3.5 flex items-start gap-3 transition-colors hover:border-bad/50 hover:bg-surface2 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:border-line disabled:hover:bg-surface"
              >
                <span className="w-9 h-9 rounded-lg bg-badsoft text-badink flex items-center justify-center shrink-0">
                  <Eraser className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 flex-wrap font-semibold text-sm">
                    重置全部做题进度
                    <span className="chip bg-badsoft text-badink font-normal tabular-nums">已做 {answeredCount} 题</span>
                  </span>
                  <span className="block text-xs text-muted mt-1 leading-relaxed">
                    清空已做记录、错题本、收藏、刷题位置与每日统计，题库恢复为全新状态。
                  </span>
                </span>
                <span className="shrink-0 self-center text-xs font-medium text-bad">
                  {busy === 'all' ? <Spinner /> : hasAny ? '清空进度' : '暂无进度'}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
