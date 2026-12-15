import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Target, CheckCircle2, Layers, TrendingUp, AlertCircle, CalendarClock } from 'lucide-react';
import type { Mastery } from '@shared/types';
import { MASTERY_LABEL } from '@shared/constants';
import { MASTERED_STAGE, REVIEW_INTERVALS, isCurrentWrong, masteryOf, normalizeRecord, totalAttempts } from '@shared/mastery';
import { useApp } from '@/store';
import { api } from '@/api';
import { recentDays } from '@/lib/format';
import { RichText } from '@/lib/rich';
import { cx, EmptyState } from '@/components/ui';

function DailyGoalCard() {
  const { isLocal, settings, progress, refreshSettings, toast } = useApp();
  const [today, setToday] = useState<{ answered: number; correct: number; goal: number; streak?: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [goalInput, setGoalInput] = useState('');

  const load = useCallback(() => {
    api
      .today()
      .then(setToday)
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load, progress, settings?.dailyGoal]);

  const goal = today?.goal ?? settings?.dailyGoal ?? 20;
  const answered = today?.answered ?? 0;
  const correct = today?.correct ?? 0;
  const pct = Math.min(100, Math.round((answered / Math.max(1, goal)) * 100));
  const achieved = answered >= goal && goal > 0;
  const streak = today?.streak ?? 0;

  const saveGoal = async () => {
    const n = Math.round(Number(goalInput));
    if (!Number.isFinite(n) || n < 1 || n > 1000) {
      toast('请输入 1–1000 之间的目标题数', 'error');
      return;
    }
    try {
      await api.updateSettings({ dailyGoal: n });
      await refreshSettings();
      setEditing(false);
      toast(`每日目标已更新为 ${n} 题`, 'ok');
    } catch (e) {
      toast((e as Error).message || '保存失败', 'error');
    }
  };

  return (
    <div className={cx('card p-4 sm:p-5', achieved && '!border-ok/50')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cx(
              'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
              achieved ? 'bg-oksoft text-okink animate-badge' : 'bg-primarysoft text-primary'
            )}
          >
            {achieved ? <CheckCircle2 className="w-5 h-5" /> : <Target className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold flex items-center gap-2 flex-wrap">
              今日目标
              {achieved && <span className="chip bg-oksoft text-okink animate-pop">已完成</span>}
              {streak > 0 && (
                <span className="chip bg-primarysoft text-primaryink font-medium">连续学习 {streak} 天</span>
              )}
            </div>
            <div className="text-xs text-muted">
              今日全题库共答 {answered} 题{answered > 0 ? `，答对 ${correct} 题 · 正确率 ${Math.round((correct / answered) * 100)}%` : '，还没开始，加油'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {editing ? (
            <>
              <input
                type="number"
                name="daily-goal"
                min={1}
                max={1000}
                className="input !w-24 !py-1.5 text-sm"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveGoal();
                }}
              />
              <span className="text-xs text-muted">题/天</span>
              <button className="btn btn-sm btn-primary" onClick={() => void saveGoal()}>
                保存
              </button>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>
                取消
              </button>
            </>
          ) : (
            <>
              <div className="text-right">
                <span className="font-display text-[1.7rem] font-extrabold tabular-nums tracking-tight">{answered}</span>
                <span className="text-sm text-muted"> / {goal} 题</span>
              </div>
              {isLocal && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setGoalInput(String(goal));
                    setEditing(true);
                  }}
                >
                  改目标
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="h-2.5 rounded-full bg-surface2 border border-line overflow-hidden mt-3">
        <div
          className={cx('h-full rounded-full transition-all duration-500', achieved ? 'bg-ok' : 'bg-primary')}
          style={{ width: `${pct}%` }}
        />
      </div>
      {achieved && (
        <div className="mt-2 text-xs font-medium text-okink flex items-center gap-1.5 animate-pop">
          <CheckCircle2 className="w-3.5 h-3.5" />
          今日目标已达成{streak > 1 ? `，已连续学习 ${streak} 天，继续保持！` : '，太棒了！'}
        </div>
      )}
    </div>
  );
}

const MASTERY_COLORS: Record<Mastery, string> = {
  new: 'var(--line-strong)',
  weak: 'var(--bad)',
  learning: 'var(--warn)',
  mastered: 'var(--ok)',
};

function ReviewPlanCard() {
  const { bank, progress } = useApp();
  const plan = useMemo(() => {
    const questions = bank?.questions ?? [];
    const records = progress?.records ?? {};
    const seqNow = totalAttempts(records);
    const labels = ['现在', '1-4 题', '5-10 题', '11-20 题', '21-35 题', '36 题后'];
    const ranges: [number, number][] = [
      [-Infinity, 0],
      [1, REVIEW_INTERVALS[1]],
      [REVIEW_INTERVALS[1] + 1, REVIEW_INTERVALS[2]],
      [REVIEW_INTERVALS[2] + 1, REVIEW_INTERVALS[3]],
      [REVIEW_INTERVALS[3] + 1, REVIEW_INTERVALS[4]],
      [REVIEW_INTERVALS[4] + 1, Infinity],
    ];
    const buckets = labels.map((label) => ({ label, count: 0 }));
    let mastered = 0;
    let scheduled = 0;
    for (const q of questions) {
      const r = normalizeRecord(records[q.id]);
      if (!r) continue;
      scheduled++;
      if (masteryOf(r) === 'mastered') mastered++;
      const gap = r.dueSeq - seqNow;
      const bi = ranges.findIndex(([lo, hi]) => gap >= lo && gap <= hi);
      if (bi >= 0) buckets[bi].count++;
    }
    const max = Math.max(1, ...buckets.map((b) => b.count));
    return { buckets, mastered, scheduled, dueNow: buckets[0].count, seqNow, max };
  }, [bank, progress]);

  return (
    <div className="card p-4 sm:p-5 h-full">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <div className="text-sm font-semibold flex items-center gap-1.5">
          <CalendarClock className="w-4 h-4 text-primary" /> 复习计划（按题数间隔）
        </div>
        <div className="text-xs text-muted">
          现在待复习 <span className={cx('font-semibold', plan.dueNow > 0 ? 'text-primaryink' : '')}>{plan.dueNow}</span> 题 · 已掌握{' '}
          {plan.mastered} 题 · 累计作答 {plan.seqNow} 题
        </div>
      </div>
      <div className="text-xs text-muted leading-relaxed mb-3">
        按题数而非日期排期：基础阶梯 4 → 10 → 20 → 35 → 55 → 80 题，并按每题「易度」自适应缩放（到期答对更容易、间隔拉长；答错变难、间隔缩短并立即到期；实际间隔 3–100 题）。
        「智能复习」优先抽取薄弱、超期、易度低的到期题，同分类题目尽量交错排列；本轮内答错或到期的题会回到队尾重做（单轮最多 40 题）。
      </div>
      {plan.scheduled === 0 ? (
        <div className="text-xs text-muted rounded-lg bg-surface2 border border-line px-3 py-2.5">
          完成任意题目后，这里会按题数间隔自动生成接下来的复习波次。
        </div>
      ) : (
        <div className="flex items-end gap-2 h-24">
          {plan.buckets.map((b, i) => (
            <div key={i} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
              <div className="text-[10px] text-muted tabular-nums leading-none">{b.count > 0 ? b.count : ''}</div>
              <div
                className="w-full rounded-t-md bg-primary transition-all"
                style={{
                  height: b.count > 0 ? `${Math.max(8, (b.count / plan.max) * 100)}%` : '3px',
                  opacity: b.count > 0 ? (i === 0 ? 1 : 0.6) : 0.2,
                }}
              />
              <div className={cx('text-[10px] leading-none', i === 0 ? 'text-ink font-semibold' : 'text-muted')}>{b.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function StatsView() {
  const { bank, progress, navigate } = useApp();
  const [trendMetric, setTrendMetric] = useState<'count' | 'accuracy'>('count');

  const data = useMemo(() => {
    const questions = bank?.questions ?? [];
    const records = progress?.records ?? {};
    const mastery: Record<Mastery, number> = { new: 0, weak: 0, learning: 0, mastered: 0 };
    let attempts = 0;
    let correct = 0;
    let answered = 0;
    const tagMap = new Map<string, { total: number; answered: number; attempts: number; correct: number; wrong: number }>();
    for (const q of questions) {
      const rec = records[q.id];
      const m = masteryOf(rec);
      mastery[m]++;
      const t = tagMap.get(q.tag) || { total: 0, answered: 0, attempts: 0, correct: 0, wrong: 0 };
      t.total++;
      if (rec && rec.attempts > 0) {
        answered++;
        attempts += rec.attempts;
        correct += rec.correct;
        t.answered++;
        t.attempts += rec.attempts;
        t.correct += rec.correct;
        if (isCurrentWrong(rec)) t.wrong++;
      }
      tagMap.set(q.tag, t);
    }
    const tags = [...tagMap.entries()]
      .map(([tag, s]) => ({ tag, ...s, acc: s.attempts ? Math.round((s.correct / s.attempts) * 100) : 0 }))
      .sort((a, b) => b.total - a.total);
    const days = recentDays(14).map((d) => {
      const raw = progress?.daily?.[d.key] ?? { answered: 0, correct: 0 };
      return { ...d, ...raw, acc: raw.answered ? Math.round((raw.correct / raw.answered) * 100) : 0 };
    });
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
      <div className="space-y-3.5">
        <div>
          <h1 className="font-display text-[1.45rem] font-extrabold tracking-tight">学习统计</h1>
          <p className="text-sm text-muted mt-0.5">当前题库：{bank.name}</p>
        </div>
        <DailyGoalCard />
        <div className="card">
          <EmptyState
            icon={<Activity className="w-6 h-6" />}
            title="还没有做题记录"
            desc={`当前题库「${bank.name}」共 ${data.total} 题。去做几道题后，这里会展示正确率、掌握度和学习曲线。`}
          />
        </div>
      </div>
    );
  }

  const mTotal = Math.max(1, data.total);

  return (
    <div className="space-y-3.5">
      <div className="flex items-end justify-between gap-2 flex-wrap">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-muted">Study Insights</div>
          <h1 className="font-display text-[1.45rem] sm:text-[1.7rem] font-extrabold tracking-tight leading-tight">学习统计</h1>
          <p className="text-sm text-muted mt-0.5">当前题库：{bank.name}</p>
        </div>
      </div>

      <DailyGoalCard />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Activity className="w-3.5 h-3.5" /> 累计答题
          </div>
          <div className="font-display text-[1.7rem] font-extrabold tabular-nums tracking-tight mt-1.5">{data.attempts}</div>
          <div className="text-[11px] text-muted mt-0.5">答对 {data.correct} 次</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Target className="w-3.5 h-3.5" /> 正确率
          </div>
          <div className="font-display text-[1.7rem] font-extrabold tabular-nums tracking-tight mt-1.5 text-primary">{data.acc}%</div>
          <div className="h-1.5 rounded-full bg-surface2 border border-line overflow-hidden mt-2">
            <div className="h-full bg-primary rounded-full" style={{ width: `${data.acc}%` }} />
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <Layers className="w-3.5 h-3.5" /> 覆盖率
          </div>
          <div className="font-display text-[1.7rem] font-extrabold tabular-nums tracking-tight mt-1.5">{data.coverage}%</div>
          <div className="text-[11px] text-muted mt-0.5">
            已做 {data.answered} / {data.total} 题
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-muted text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" /> 已掌握
          </div>
          <div className="font-display text-[1.7rem] font-extrabold tabular-nums tracking-tight mt-1.5 text-ok">{data.mastery.mastered}</div>
          <div className="text-[11px] text-muted mt-0.5">复习间隔达到 {REVIEW_INTERVALS[MASTERED_STAGE]} 题及以上</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-3.5 items-stretch">
        <div className="lg:col-span-7">
          <ReviewPlanCard />
        </div>

        <div className="card p-4 sm:p-5 lg:col-span-5 h-full flex flex-col">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <div className="text-sm font-semibold">掌握度分布</div>
          <div className="text-[11px] text-muted">按当前实际间隔：已掌握 = 间隔 ≥ {REVIEW_INTERVALS[MASTERED_STAGE]} 题</div>
        </div>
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
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2 mt-3">
          {(['new', 'weak', 'learning', 'mastered'] as Mastery[]).map((m) => (
            <div key={m} className="flex items-center gap-2 text-xs">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: MASTERY_COLORS[m] }} />
              <span className="text-muted">{MASTERY_LABEL[m]}</span>
              <span className="font-semibold tabular-nums ml-auto">{data.mastery[m]}</span>
            </div>
          ))}
        </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-3.5 items-stretch">
        <div className="card p-4 sm:p-5 lg:col-span-7 h-full">
          <div className="text-sm font-semibold mb-3">各分类正确率</div>
          {data.tags.length === 0 ? (
            <div className="text-xs text-muted">暂无分类</div>
          ) : (
            <div className="space-y-3">
              {data.tags.slice(0, 10).map((t) => (
                <div key={t.tag}>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1 flex-wrap">
                    <span className="font-medium truncate pr-2 max-w-[45%]">{t.tag}</span>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <span className="text-muted tabular-nums">
                        已做 {t.answered}/{t.total} · 正确率 <span className="font-semibold text-ink">{t.acc}%</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm !px-2 !py-1 !text-[11px]"
                        onClick={() => navigate('practice', `mode=review&tag=${encodeURIComponent(t.tag)}`)}
                        title={`只对「${t.tag}」分类进行智能复习`}
                      >
                        智能复习
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm !px-2 !py-1 !text-[11px]"
                        disabled={!t.wrong}
                        onClick={() => navigate('practice', `mode=wrong&tag=${encodeURIComponent(t.tag)}`)}
                        title={t.wrong > 0 ? `只练「${t.tag}」分类的当前错题（${t.wrong} 题）` : '该分类暂无当前错题'}
                      >
                        错题{t.wrong > 0 ? ` ${t.wrong}` : ''}
                      </button>
                    </div>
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

        <div className="card p-4 sm:p-5 lg:col-span-5 h-full flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div className="text-sm font-semibold flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-primary" /> 近 14 天{trendMetric === 'count' ? '做题量' : '正确率'}
            </div>
            <div className="inline-flex rounded-lg border border-line bg-surface2 p-0.5" role="tablist" aria-label="趋势指标">
              <button
                type="button"
                role="tab"
                aria-selected={trendMetric === 'count'}
                className={cx(
                  'px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer',
                  trendMetric === 'count' ? 'bg-surface shadow-card font-semibold text-ink' : 'text-muted hover:text-ink'
                )}
                onClick={() => setTrendMetric('count')}
              >
                题量
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendMetric === 'accuracy'}
                className={cx(
                  'px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer',
                  trendMetric === 'accuracy' ? 'bg-surface shadow-card font-semibold text-ink' : 'text-muted hover:text-ink'
                )}
                onClick={() => setTrendMetric('accuracy')}
              >
                正确率
              </button>
            </div>
          </div>
          <div className="flex items-end gap-1 h-32">
            {data.days.map((d) => {
              const countMode = trendMetric === 'count';
              const height = d.answered > 0 ? Math.max(8, countMode ? (d.answered / data.maxDay) * 100 : d.acc) : 3;
              const tip = `${d.label}：答 ${d.answered} 题，对 ${d.correct} 题${d.answered ? `，正确率 ${d.acc}%` : ''}`;
              return (
                <div key={d.key} className="flex-1 flex flex-col items-center justify-end h-full gap-1" title={tip}>
                  <div className="text-[9px] text-muted tabular-nums leading-none">
                    {d.answered > 0 ? (countMode ? d.answered : `${d.acc}%`) : ''}
                  </div>
                  <div
                    className={cx(
                      'w-full rounded-t-md transition-all',
                      d.answered === 0
                        ? 'bg-surface2 border border-line'
                        : countMode
                          ? 'bg-primary/85 hover:bg-primary'
                          : d.acc >= 80
                            ? 'bg-ok'
                            : d.acc >= 60
                              ? 'bg-warn'
                              : 'bg-bad'
                    )}
                    style={{ height: `${height}%` }}
                  />
                  <div className="text-[9px] text-muted leading-none">{d.label.slice(3)}</div>
                </div>
              );
            })}
          </div>
          <div className="text-[11px] text-muted mt-2">
            {trendMetric === 'count'
              ? '横轴为日期（日），柱高为当日答题次数'
              : '横轴为日期（日），柱高为当日正确率（仅统计有作答的日期）'}
          </div>
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
          <div className="text-sm font-semibold flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-bad" /> 高频错题
          </div>
          {data.hardest.length > 0 && (
            <button className="btn btn-sm" onClick={() => navigate('practice', 'mode=wrong')}>
              去错题本
            </button>
          )}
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
