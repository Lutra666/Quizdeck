import React, { useMemo } from 'react';
import { Activity, Target, CheckCircle2, Layers, TrendingUp, AlertCircle } from 'lucide-react';
import type { Mastery } from '@shared/types';
import { MASTERY_LABEL } from '@shared/constants';
import { masteryOf } from '@shared/mastery';
import { useApp } from '@/store';
import { recentDays } from '@/lib/format';
import { RichText } from '@/lib/rich';
import { cx, EmptyState } from '@/components/ui';

const MASTERY_COLORS: Record<Mastery, string> = {
  new: 'var(--line-strong)',
  weak: 'var(--bad)',
  learning: 'var(--warn)',
  mastered: 'var(--ok)',
};

export function StatsView() {
  const { bank, progress } = useApp();

  const data = useMemo(() => {
    const questions = bank?.questions ?? [];
    const records = progress?.records ?? {};
    const mastery: Record<Mastery, number> = { new: 0, weak: 0, learning: 0, mastered: 0 };
    let attempts = 0;
    let correct = 0;
    let answered = 0;
    const tagMap = new Map<string, { total: number; answered: number; attempts: number; correct: number }>();
    for (const q of questions) {
      const rec = records[q.id];
      const m = masteryOf(rec);
      mastery[m]++;
      const t = tagMap.get(q.tag) || { total: 0, answered: 0, attempts: 0, correct: 0 };
      t.total++;
      if (rec && rec.attempts > 0) {
        answered++;
        attempts += rec.attempts;
        correct += rec.correct;
        t.answered++;
        t.attempts += rec.attempts;
        t.correct += rec.correct;
      }
      tagMap.set(q.tag, t);
    }
    const tags = [...tagMap.entries()]
      .map(([tag, s]) => ({ tag, ...s, acc: s.attempts ? Math.round((s.correct / s.attempts) * 100) : 0 }))
      .sort((a, b) => b.total - a.total);
    const days = recentDays(14).map((d) => ({ ...d, ...(progress?.daily?.[d.key] ?? { answered: 0, correct: 0 }) }));
    const maxDay = Math.max(1, ...days.map((d) => d.answered));
    const hardest = questions
      .map((q) => ({ q, rec: records[q.id] }))
      .filter((x) => x.rec && x.rec.wrongCount > 0)
      .sort((a, b) => b.rec!.wrongCount - a.rec!.wrongCount || a.rec!.lastAt - b.rec!.lastAt)
      .slice(0, 8);
    return {
      total: questions.length,
      attempts,
      correct,
      answered,
      acc: attempts ? Math.round((correct / attempts) * 100) : 0,
      coverage: questions.length ? Math.round((answered / questions.length) * 100) : 0,
      mastery,
      tags,
      days,
      maxDay,
      hardest,
    };
  }, [bank, progress]);

  if (!bank) return null;

  if (data.attempts === 0) {
    return (
      <div className="card">
        <EmptyState
          icon={<Activity className="w-6 h-6" />}
          title="还没有做题记录"
          desc={`当前题库「${bank.name}」共 ${data.total} 题。去做几道题后，这里会展示正确率、掌握度和学习曲线。`}
        />
      </div>
    );
  }

  const mTotal = Math.max(1, data.total);

  return (
    <div className="space-y-3.5">
      <div>
        <h1 className="text-xl font-bold">学习统计</h1>
        <p className="text-sm text-muted mt-0.5">当前题库：{bank.name}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Activity className="w-3.5 h-3.5" /> 累计答题
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-1.5">{data.attempts}</div>
          <div className="text-[11px] text-muted mt-0.5">答对 {data.correct} 次</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Target className="w-3.5 h-3.5" /> 正确率
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-1.5 text-primary">{data.acc}%</div>
          <div className="h-1.5 rounded-full bg-surface2 border border-line overflow-hidden mt-2">
            <div className="h-full bg-primary rounded-full" style={{ width: `${data.acc}%` }} />
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Layers className="w-3.5 h-3.5" /> 覆盖率
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-1.5">{data.coverage}%</div>
          <div className="text-[11px] text-muted mt-0.5">
            已做 {data.answered} / {data.total} 题
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" /> 已掌握
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-1.5 text-ok">{data.mastery.mastered}</div>
          <div className="text-[11px] text-muted mt-0.5">连续答对 ≥ 2 次</div>
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <div className="text-sm font-semibold mb-3">掌握度分布</div>
        <div className="h-3 rounded-full overflow-hidden flex bg-surface2 border border-line">
          {(['mastered', 'learning', 'weak', 'new'] as Mastery[]).map((m) =>
            data.mastery[m] > 0 ? (
              <div
                key={m}
                style={{ width: `${(data.mastery[m] / mTotal) * 100}%`, background: MASTERY_COLORS[m] }}
                title={`${MASTERY_LABEL[m]} ${data.mastery[m]} 题`}
              />
            ) : null
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
          {(['new', 'weak', 'learning', 'mastered'] as Mastery[]).map((m) => (
            <div key={m} className="flex items-center gap-2 text-xs">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: MASTERY_COLORS[m] }} />
              <span className="text-muted">{MASTERY_LABEL[m]}</span>
              <span className="font-semibold tabular-nums ml-auto">{data.mastery[m]}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-3.5">
        <div className="card p-4 sm:p-5">
          <div className="text-sm font-semibold mb-3">各分类正确率</div>
          {data.tags.length === 0 ? (
            <div className="text-xs text-muted">暂无分类</div>
          ) : (
            <div className="space-y-3">
              {data.tags.slice(0, 10).map((t) => (
                <div key={t.tag}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium truncate pr-2">{t.tag}</span>
                    <span className="text-muted shrink-0 tabular-nums">
                      已做 {t.answered}/{t.total} · 正确率 <span className="font-semibold text-ink">{t.acc}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface2 border border-line overflow-hidden">
                    <div
                      className={cx('h-full rounded-full transition-all', t.acc >= 80 ? 'bg-ok' : t.acc >= 60 ? 'bg-warn' : 'bg-bad')}
                      style={{ width: `${t.attempts ? Math.max(2, t.acc) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <div className="text-sm font-semibold mb-3 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-primary" /> 近 14 天做题量
          </div>
          <div className="flex items-end gap-1 h-32">
            {data.days.map((d) => (
              <div key={d.key} className="flex-1 flex flex-col items-center justify-end h-full gap-1" title={`${d.label}：答 ${d.answered} 题，对 ${d.correct} 题`}>
                <div className="text-[9px] text-muted tabular-nums leading-none">{d.answered > 0 ? d.answered : ''}</div>
                <div
                  className={cx('w-full rounded-t-md transition-all', d.answered > 0 ? 'bg-primary/85 hover:bg-primary' : 'bg-surface2 border border-line')}
                  style={{ height: d.answered > 0 ? `${Math.max(8, (d.answered / data.maxDay) * 100)}%` : '3px' }}
                />
                <div className="text-[9px] text-muted leading-none">{d.label.slice(3)}</div>
              </div>
            ))}
          </div>
          <div className="text-[11px] text-muted mt-2">横轴为日期（日），柱高为当日答题次数</div>
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
          <AlertCircle className="w-4 h-4 text-bad" /> 高频错题
        </div>
        {data.hardest.length === 0 ? (
          <div className="text-xs text-muted py-2">暂无错题记录，保持下去。</div>
        ) : (
          <div className="divide-y divide-line">
            {data.hardest.map(({ q, rec }) => (
              <div key={q.id} className="py-2.5 flex items-start gap-2.5">
                <span className="chip bg-badsoft text-badink shrink-0 mt-0.5">错 {rec!.wrongCount} 次</span>
                <div className="flex-1 min-w-0 text-sm leading-relaxed">
                  <RichText text={q.stem} />
                  {rec!.lastCorrect && <span className="ml-1.5 chip bg-oksoft text-okink">最近已答对</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
