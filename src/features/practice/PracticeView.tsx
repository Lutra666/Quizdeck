import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ListOrdered,
  Shuffle,
  BookMarked,
  Star,
  Brain,
  Timer,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Clock,
  Send,
  RotateCcw,
  CheckCircle2,
  Trophy,
  Play,
} from 'lucide-react';
import type { PracticeMode, Question, QuestionRecord } from '@shared/types';
import { MODE_LABEL, REVIEW_SIZE } from '@shared/constants';
import { gradeAnswer } from '@shared/grade';
import {
  applyAnswer,
  countDue,
  normalizeRecord,
  pickReviewSession,
  REVIEW_INTERVALS,
  REVIEW_SESSION_MAX,
  totalAttempts,
} from '@shared/mastery';
import { useApp } from '@/store';
import { api } from '@/api';
import { RichText } from '@/lib/rich';
import { formatDuration, shuffle } from '@/lib/format';
import { cx, Modal, ProgressRing, EmptyState } from '@/components/ui';
import { QuestionCard, answerDisplay, correctDisplay } from './QuestionCard';
import type { AnsweredState } from './QuestionCard';
import { AnswerSheet } from './AnswerSheet';
import type { SheetStatus } from './AnswerSheet';

const MODE_ICONS: Record<PracticeMode, React.ReactNode> = {
  practice: <ListOrdered className="w-4 h-4" />,
  random: <Shuffle className="w-4 h-4" />,
  wrong: <BookMarked className="w-4 h-4" />,
  fav: <Star className="w-4 h-4" />,
  review: <Brain className="w-4 h-4" />,
  exam: <Timer className="w-4 h-4" />,
};

const MODE_ORDER: PracticeMode[] = ['practice', 'random', 'wrong', 'fav', 'review', 'exam'];

interface ReviewSession {
  questions: Question[];
  /** 以队列位置（索引）为键：同一道题回归重做时是新的位置，互不覆盖 */
  answers: Record<number, AnsweredState>;
  /** 本轮各题最新一次调度记录（用于按题数间隔把到期题重新排入队尾） */
  records: Record<string, QuestionRecord>;
  initialDue: number;
  initialNew: number;
}
interface ExamState {
  questions: Question[];
  answers: Record<string, unknown>;
  startedAt: number;
  duration: number;
  endAt: number;
}
interface ExamDetail {
  q: Question;
  answer: unknown;
  answered: boolean;
  correct: boolean;
}
interface ExamResultData {
  total: number;
  correct: number;
  score: number;
  usedSeconds: number;
  duration: number;
  details: ExamDetail[];
  auto: boolean;
}
interface ReviewSummaryData {
  total: number;
  correct: number;
  /** 本轮因错题/到期回归重做而追加的题次数 */
  requeued: number;
  wrong: { q: Question; status: 'wrong' | 'skipped' }[];
}

function hasAnswerValue(a: unknown): boolean {
  if (a === undefined || a === null) return false;
  if (Array.isArray(a)) return a.length > 0;
  if (typeof a === 'string') return a.trim() !== '';
  return true;
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-surface2 border border-line px-3 py-2 text-center">
      <div className="text-sm font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  );
}

export function PracticeView() {
  const { bank, progress, submitAnswers, toggleFav, toast, confirm } = useApp();

  const initialRef = useRef<{ mode: PracticeMode; tag: string; index: number | null } | null>(null);
  if (initialRef.current === null) {
    const lp = progress?.lastPos;
    let m: PracticeMode = 'practice';
    let t = 'ALL';
    let idx: number | null = null;
    if (lp && (lp.mode === 'practice' || lp.mode === 'wrong' || lp.mode === 'fav')) {
      m = lp.mode as PracticeMode;
      t = lp.tag === 'ALL' || bank?.questions.some((q) => q.tag === lp.tag) ? lp.tag : 'ALL';
      idx = lp.index;
    }
    initialRef.current = { mode: m, tag: t, index: idx };
  }

  const [mode, setMode] = useState<PracticeMode>(initialRef.current.mode);
  const [tag, setTag] = useState<string>(initialRef.current.tag);
  const [index, setIndex] = useState(0);
  const [snapshot, setSnapshot] = useState<Question[]>([]);
  const [enterNonce, setEnterNonce] = useState(0);
  const [redoIds, setRedoIds] = useState<Record<string, number>>({});
  const [redoReviewTick, setRedoReviewTick] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [reviewSession, setReviewSession] = useState<ReviewSession | null>(null);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummaryData | null>(null);

  const [exam, setExam] = useState<ExamState | null>(null);
  const [examResult, setExamResult] = useState<ExamResultData | null>(null);
  const [examStartOpen, setExamStartOpen] = useState(false);
  const [remaining, setRemaining] = useState(0);

  const pendingIndexRef = useRef<number | null>(initialRef.current.index);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const examRef = useRef(exam);
  examRef.current = exam;
  const submittingRef = useRef(false);

  const tags = useMemo(() => [...new Set((bank?.questions ?? []).map((q) => q.tag).filter(Boolean))], [bank]);
  const bankVersion = bank ? `${bank.id}:${bank.updatedAt}:${bank.questions.length}` : '';

  /* 构建当前模式的题目快照（错题本/收藏夹/随机在进入模式时定格，避免作答后列表跳动） */
  useEffect(() => {
    if (!bank || mode === 'review' || mode === 'exam') return;
    const pr = progressRef.current;
    let list = bank.questions;
    if (tag !== 'ALL') list = list.filter((q) => q.tag === tag);
    if (mode === 'wrong') list = list.filter((q) => pr?.records[q.id]?.lastCorrect === false);
    else if (mode === 'fav') list = list.filter((q) => pr?.favIds.includes(q.id));
    else if (mode === 'random') list = shuffle(list);
    setSnapshot(list);
    const pi = pendingIndexRef.current;
    pendingIndexRef.current = null;
    setIndex(pi !== null ? Math.min(Math.max(0, pi), Math.max(0, list.length - 1)) : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankVersion, mode, tag, enterNonce]);

  const order: Question[] = useMemo(() => {
    if (mode === 'review') return reviewSession?.questions ?? [];
    if (mode === 'exam') return exam?.questions ?? [];
    return snapshot;
  }, [mode, reviewSession, exam, snapshot]);

  useEffect(() => {
    if (order.length && index > order.length - 1) setIndex(order.length - 1);
  }, [order.length, index]);

  const q = order[index] ?? null;
  const record = q ? progress?.records[q.id] : undefined;
  const redoNonce = q ? redoIds[q.id] : undefined;

  let answeredState: AnsweredState | null = null;
  if (q) {
    if (mode === 'review') answeredState = reviewSession?.answers[index] ?? null;
    else if (mode !== 'exam') {
      if (record && record.attempts > 0 && redoNonce === undefined) {
        answeredState = { chosen: record.lastAnswer, correct: record.lastCorrect };
      }
    }
  }

  /* ---------- 持久化上次位置 ---------- */

  useEffect(() => {
    if (!bank) return;
    if (mode !== 'practice' && mode !== 'wrong' && mode !== 'fav') return;
    const t = setTimeout(() => {
      api.savePos(bank.id, { mode, tag, index }).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [bank, mode, tag, index]);

  /* ---------- 模式切换 ---------- */

  const startReview = useCallback(
    (t: string) => {
      const b = bankRef.current;
      if (!b) return;
      const pick = pickReviewSession(b.questions, progressRef.current?.records ?? {}, t, REVIEW_SIZE);
      if (!pick.questions.length) {
        toast('当前分类下没有到期复习题，也没有新题', 'info');
        return;
      }
      setReviewSession({ questions: pick.questions, answers: {}, records: {}, initialDue: pick.dueCount, initialNew: pick.newCount });
      setReviewSummary(null);
      setMode('review');
      setIndex(0);
      setSheetOpen(false);
      if (pick.dueCount > 0) {
        toast(`本轮安排：到期复习 ${pick.dueCount} 题${pick.newCount > 0 ? ` + 新题 ${pick.newCount} 题` : ''}`, 'info');
      }
    },
    [toast]
  );

  const enterMode = (m: PracticeMode) => {
    if (m === 'exam') {
      setExamStartOpen(true);
      return;
    }
    if (m === 'review') {
      startReview(tag);
      return;
    }
    setReviewSummary(null);
    setRedoIds({});
    setMode(m);
    setEnterNonce((n) => n + 1);
    setSheetOpen(false);
  };

  const changeTag = (t: string) => {
    setTag(t);
    setEnterNonce((n) => n + 1);
    setRedoIds({});
  };

  /* ---------- 作答 ---------- */

  const handleAnswer = async (question: Question, answer: unknown, selfCorrect = false) => {
    if (mode === 'review') {
      const correct = selfCorrect || gradeAnswer(question, answer);
      const recs = progressRef.current?.records ?? {};
      const seqAfter = totalAttempts(recs) + 1;
      const newRec = applyAnswer(recs[question.id], correct, answer, Date.now(), seqAfter);
      setReviewSession((prev) => {
        if (!prev) return prev;
        const at = Math.min(index, prev.questions.length - 1);
        const answers = { ...prev.answers, [at]: { chosen: answer, correct } };
        const records = { ...prev.records, [question.id]: newRec };
        // 题数间隔回归：答错立即到期；答对后若按题数间隔会在本轮队列结束前到期，也排回队尾
        let questions = prev.questions;
        if (questions.length < REVIEW_SESSION_MAX) {
          const pendingIds = new Set(questions.slice(at + 1).map((x) => x.id));
          const pendingCount = questions.length - (at + 1);
          const estEndSeq = seqAfter + pendingCount;
          const additions: Question[] = [];
          for (const [qid, rec] of Object.entries(records)) {
            if (questions.length + additions.length >= REVIEW_SESSION_MAX) break;
            if (pendingIds.has(qid)) continue;
            const nr = normalizeRecord(rec);
            if (nr && nr.dueSeq <= estEndSeq) {
              const qq = questions.find((x) => x.id === qid);
              if (qq) {
                additions.push(qq);
                pendingIds.add(qid);
              }
            }
          }
          if (additions.length) questions = [...questions, ...additions];
        }
        return { ...prev, answers, records, questions };
      });
      void submitAnswers([{ questionId: question.id, answer, selfCorrect }]);
      return;
    }
    await submitAnswers([{ questionId: question.id, answer, selfCorrect }]);
    setRedoIds((prev) => {
      if (!(question.id in prev)) return prev;
      const next = { ...prev };
      delete next[question.id];
      return next;
    });
  };

  const handleSelfEval = (question: Question) => {
    const rec = progressRef.current?.records[question.id];
    if (!rec) return;
    void handleAnswer(question, rec.lastAnswer, true);
  };

  const handleRedo = (question: Question) => {
    if (mode === 'review') {
      setReviewSession((prev) => {
        if (!prev) return prev;
        const a = { ...prev.answers };
        delete a[index];
        return { ...prev, answers: a };
      });
      setRedoReviewTick((n) => n + 1);
    } else {
      setRedoIds((prev) => ({ ...prev, [question.id]: Date.now() }));
    }
  };

  const handleExamChange = (question: Question, ans: unknown) => {
    setExam((prev) => (prev ? { ...prev, answers: { ...prev.answers, [question.id]: ans } } : prev));
  };

  /* 多选题勾选/取消：函数式更新，连续快速点击不会互相覆盖 */
  const handleExamToggle = (question: Question, idx: number) => {
    setExam((prev) => {
      if (!prev) return prev;
      const curArr = Array.isArray(prev.answers[question.id]) ? (prev.answers[question.id] as number[]) : [];
      const next = curArr.includes(idx) ? curArr.filter((x) => x !== idx) : [...curArr, idx].sort((a, b) => a - b);
      return { ...prev, answers: { ...prev.answers, [question.id]: next } };
    });
  };

  /* ---------- 模拟考试 ---------- */

  const startExam = (count: number) => {
    const b = bankRef.current;
    if (!b) return;
    const poolSrc = tag === 'ALL' ? b.questions : b.questions.filter((x) => x.tag === tag);
    const pool = shuffle(poolSrc);
    const qs = pool.slice(0, Math.max(1, Math.min(count, pool.length)));
    const duration = Math.max(120, qs.length * 45);
    const now = Date.now();
    setExam({ questions: qs, answers: {}, startedAt: now, duration, endAt: now + duration * 1000 });
    setExamResult(null);
    setExamStartOpen(false);
    setMode('exam');
    setIndex(0);
    setSheetOpen(false);
  };

  const submitExam = useCallback(
    async (auto: boolean) => {
      const e = examRef.current;
      if (!e || submittingRef.current) return;
      const unanswered = e.questions.filter((x) => !hasAnswerValue(e.answers[x.id])).length;
      if (!auto && unanswered > 0) {
        const ok = await confirm({
          title: '确认交卷？',
          message: `还有 ${unanswered} 题未作答，交卷后未答题按答错计入。`,
          confirmText: '交卷',
          cancelText: '继续作答',
        });
        if (!ok) return;
      }
      submittingRef.current = true;
      try {
        const usedSeconds = Math.min(e.duration, Math.max(0, Math.round((Date.now() - e.startedAt) / 1000)));
        const details: ExamDetail[] = e.questions.map((question) => {
          const ans = e.answers[question.id];
          const answered = hasAnswerValue(ans);
          const correct = answered && gradeAnswer(question, ans);
          return { q: question, answer: ans, answered, correct };
        });
        const correctCount = details.filter((d) => d.correct).length;
        setExamResult({
          total: e.questions.length,
          correct: correctCount,
          score: e.questions.length ? Math.round((correctCount / e.questions.length) * 100) : 0,
          usedSeconds,
          duration: e.duration,
          details,
          auto,
        });
        setExam(null);
        setRemaining(0);
        setSheetOpen(false);
        const items = e.questions.map((x) => ({ questionId: x.id, answer: e.answers[x.id] ?? null }));
        await submitAnswers(items);
      } finally {
        submittingRef.current = false;
      }
    },
    [confirm, submitAnswers]
  );
  const submitExamRef = useRef(submitExam);
  submitExamRef.current = submitExam;

  useEffect(() => {
    if (mode !== 'exam' || !exam) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((exam.endAt - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) void submitExamRef.current(true);
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [mode, exam]);

  /* ---------- 智能复习小结 ---------- */

  const finishReview = () => {
    const s = reviewSession;
    if (!s) return;
    // 同一道题可能多次回归重做：汇总按去重后的题目计，取最后一次已作答的结果
    const orderUniq: Question[] = [];
    const latestAnswer: Record<string, AnsweredState | null> = {};
    s.questions.forEach((question, i) => {
      if (!(question.id in latestAnswer)) {
        orderUniq.push(question);
        latestAnswer[question.id] = null;
      }
      const a = s.answers[i];
      if (a) latestAnswer[question.id] = a;
    });
    const wrong: ReviewSummaryData['wrong'] = [];
    let correct = 0;
    for (const question of orderUniq) {
      const a = latestAnswer[question.id];
      if (a?.correct) correct++;
      else wrong.push({ q: question, status: a ? 'wrong' : 'skipped' });
    }
    setReviewSummary({
      total: orderUniq.length,
      correct,
      requeued: Math.max(0, s.questions.length - orderUniq.length),
      wrong,
    });
  };

  /* ---------- 导航 ---------- */

  const goPrev = () => setIndex((i) => Math.max(0, i - 1));
  const goNext = () => {
    if (mode === 'review') {
      if (index >= order.length - 1) finishReview();
      else setIndex((i) => i + 1);
      return;
    }
    if (mode === 'exam') {
      if (index < order.length - 1) setIndex((i) => i + 1);
      else toast('已经是最后一题，点击「交卷」结束考试', 'info');
      return;
    }
    if (index < order.length - 1) setIndex((i) => i + 1);
    else toast('已经是最后一题', 'info');
  };

  /* ---------- 移动端左右滑动切题 ---------- */
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const onCardTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.touches.length !== 1 || (target && target.closest && target.closest('input, textarea, select'))) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY };
  };
  const onCardTouchEnd = (e: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    if (dx < 0) {
      // 左滑切下一题（最后一题不自动交卷/完成，避免误触）
      if (index < order.length - 1) goNext();
    } else if (index > 0) {
      goPrev();
    }
  };

  /* ---------- 键盘快捷键 ---------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (sheetOpen || examStartOpen) return;
      if (reviewSummary || (mode === 'exam' && examResult)) return;
      const cur = order[index];
      if (!cur) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
        return;
      }
      let idx = -1;
      if (/^[1-6]$/.test(e.key)) idx = Number(e.key) - 1;
      else if (/^[a-fA-F]$/.test(e.key)) idx = e.key.toLowerCase().charCodeAt(0) - 97;
      if (idx < 0) return;
      if (mode === 'exam') {
        if (idx >= cur.options.length) return;
        if (cur.type === 'multi') {
          handleExamToggle(cur, idx);
        } else if (cur.type === 'single' || cur.type === 'judge') {
          handleExamChange(cur, idx);
        }
        return;
      }
      if (idx >= cur.options.length) return;
      if (!!answeredState) return;
      if (cur.type === 'single' || cur.type === 'judge') void handleAnswer(cur, idx);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- 统计 ---------- */

  const wrongCount = useMemo(() => {
    if (!bank || !progress) return 0;
    return bank.questions.filter((x) => progress.records[x.id]?.lastCorrect === false).length;
  }, [bank, progress]);
  const favCount = progress?.favIds.length ?? 0;
  const seqNow = totalAttempts(progress?.records);
  const dueCount = useMemo(
    () => countDue(bank?.questions ?? [], progress?.records ?? {}, totalAttempts(progress?.records)),
    [bank, progress]
  );

  const stats = useMemo(() => {
    const total = order.length;
    let done = 0;
    let correctSum = 0;
    let attempts = 0;
    let wrong = 0;
    if (mode === 'review' && reviewSession) {
      const vals = Object.values(reviewSession.answers);
      done = vals.length;
      correctSum = vals.filter((a) => a.correct).length;
      attempts = done;
      wrong = done - correctSum;
    } else if (mode === 'exam') {
      done = exam ? Object.values(exam.answers).filter(hasAnswerValue).length : 0;
    } else {
      for (const item of order) {
        const rec = progress?.records[item.id];
        if (rec && rec.attempts > 0) {
          done++;
          correctSum += rec.correct;
          attempts += rec.attempts;
          if (rec.lastCorrect === false) wrong++;
        }
      }
    }
    const acc = attempts ? Math.round((correctSum / attempts) * 100) : 0;
    return { total, done, acc, wrong };
  }, [order, progress, mode, reviewSession, exam]);

  const statusOf = (question: Question, i: number): SheetStatus => {
    if (mode === 'exam') return hasAnswerValue(exam?.answers[question.id]) ? 'answered' : 'todo';
    if (mode === 'review') {
      const a = reviewSession?.answers[i];
      return a ? (a.correct ? 'correct' : 'wrong') : 'todo';
    }
    const rec = progress?.records[question.id];
    if (!rec || !rec.attempts) return 'todo';
    return rec.lastCorrect ? 'correct' : 'wrong';
  };

  /* ---------- 渲染 ---------- */

  const cardKey = q
    ? `${q.id}:${mode}:${redoIds[q.id] ?? 0}:${mode === 'review' ? `${index}:${redoReviewTick}` : 0}`
    : 'none';

  const inExamRunning = mode === 'exam' && !!exam;
  const showExamResult = mode === 'exam' && !!examResult;
  const showReviewSummary = mode === 'review' && !!reviewSummary;

  let emptyCfg = { title: '当前分类下没有题目', desc: '换一个分类，或去题库导入更多题目。', action: null as React.ReactNode };
  if (mode === 'wrong') {
    emptyCfg = {
      title: '错题本是空的',
      desc: '做错的题会自动进入错题本，答对后移出。',
      action: (
        <button className="btn btn-primary btn-sm" onClick={() => enterMode('practice')}>
          去刷题
        </button>
      ),
    };
  } else if (mode === 'fav') {
    emptyCfg = {
      title: '还没有收藏题目',
      desc: '点击题目右上角「收藏」，收藏的题会出现在这里。',
      action: (
        <button className="btn btn-primary btn-sm" onClick={() => enterMode('practice')}>
          去刷题
        </button>
      ),
    };
  } else if (mode === 'exam') {
    emptyCfg = {
      title: '准备开始模拟考试',
      desc: '选择题目数量后开始计时作答，交卷后统一判分。',
      action: (
        <button className="btn btn-primary btn-sm" onClick={() => setExamStartOpen(true)}>
          <Play className="w-3.5 h-3.5" /> 开始考试
        </button>
      ),
    };
  }

  return (
    <div className="space-y-3.5">
      {/* 模式切换：下划线标签页 */}
      <div className="flex items-center gap-0.5 overflow-x-auto border-b border-line -mx-1 px-1 no-scrollbar snap-x">
        {MODE_ORDER.map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              onClick={() => enterMode(m)}
              className={cx(
                'shrink-0 snap-start inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2.5 -mb-px border-b-[3px] text-sm transition-all duration-150 cursor-pointer whitespace-nowrap active:scale-95',
                active
                  ? 'border-primary text-ink font-bold'
                  : 'border-transparent text-muted hover:text-ink'
              )}
            >
              {MODE_ICONS[m]}
              {MODE_LABEL[m]}
              {m === 'wrong' && (
                <span
                  className={cx(
                    'text-[11px] tabular-nums px-1.5 rounded-full leading-5',
                    wrongCount ? 'bg-badsoft text-badink' : 'text-muted'
                  )}
                >
                  {wrongCount}
                </span>
              )}
              {m === 'fav' && (
                <span className="text-[11px] tabular-nums px-1.5 rounded-full leading-5 text-muted">{favCount}</span>
              )}
              {m === 'review' && dueCount > 0 && (
                <span className="text-[11px] tabular-nums px-1.5 rounded-full leading-5 bg-primarysoft text-primaryink" title="今日到期需复习的题目数">
                  {dueCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 筛选行 */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex items-center gap-2">
          <select
            name="tag-filter"
            value={tag}
            disabled={mode === 'review' || mode === 'exam'}
            onChange={(e) => changeTag(e.target.value)}
            className="input !w-auto !py-1.5 text-sm disabled:opacity-60"
            title={mode === 'review' || mode === 'exam' ? '智能复习/考试进行中不可切换分类' : '按分类筛选'}
          >
            <option value="ALL">全部分类</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                分类：{t}
              </option>
            ))}
          </select>
          {mode === 'random' && (
            <button className="btn btn-sm" onClick={() => setEnterNonce((n) => n + 1)}>
              <Shuffle className="w-3.5 h-3.5" /> 重新洗牌
            </button>
          )}
        </div>
        <button className="btn btn-sm" onClick={() => setSheetOpen(true)} disabled={!order.length}>
          <LayoutGrid className="w-3.5 h-3.5" /> 答题卡
          {order.length > 0 && (
            <span className="text-muted tabular-nums">
              {Math.min(index + 1, order.length)}/{order.length}
            </span>
          )}
        </button>
      </div>

      {/* 考试倒计时条 */}
      {inExamRunning && (
        <div className="card px-4 py-2.5 flex items-center justify-between gap-3 sticky sticky-safe-top z-20 !border-primary/40 bg-surface/95 backdrop-blur animate-pop">
          <div className="flex items-center gap-3">
            <span
              className={cx(
                'inline-flex items-center gap-1.5 font-mono font-bold text-lg tabular-nums',
                remaining <= 60 ? 'text-bad' : 'text-primary'
              )}
            >
              <Clock className="w-4 h-4" /> {formatDuration(remaining)}
            </span>
            <span className="text-xs text-muted">
              已答 {stats.done} / {order.length}
            </span>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => void submitExam(false)}>
            <Send className="w-3.5 h-3.5" /> 交卷
          </button>
        </div>
      )}

      {/* 统计条：移动端精简为一行数据（把首屏让给题目主任务），桌面端 4 格细线 Bento */}
      {!inExamRunning && !showExamResult && !showReviewSummary && (
        (() => {
          const items = [
            { label: '当前题数', short: '题数', value: String(stats.total), cls: '' },
            { label: '已做', short: '已做', value: String(stats.done), cls: '' },
            { label: '正确率', short: '正确率', value: `${stats.acc}%`, cls: 'text-primaryink' },
            {
              label: mode === 'review' ? '本轮未对' : '错题',
              short: mode === 'review' ? '未对' : '错题',
              value: String(stats.wrong),
              cls: stats.wrong > 0 ? 'text-bad' : '',
            },
          ];
          return (
            <>
              <div className="sm:hidden card px-2 py-2 flex items-center">
                {items.map((s, i) => (
                  <div
                    key={s.label}
                    className={cx('flex-1 flex items-baseline justify-center gap-1 text-[11px] text-muted', i > 0 && 'border-l border-line')}
                  >
                    <span className={cx('font-display text-[15px] font-extrabold tabular-nums leading-none', s.cls)}>{s.value}</span>
                    <span>{s.short}</span>
                  </div>
                ))}
              </div>
              <div className="hidden sm:grid card grid-cols-4 overflow-hidden">
                {items.map((s, i) => (
                  <div key={s.label} className={cx('px-3 py-3 text-center', i > 0 && 'border-l border-line')}>
                    <div className={cx('font-display text-[1.45rem] font-extrabold tabular-nums leading-none tracking-tight', s.cls)}>{s.value}</div>
                    <div className="text-[11px] text-muted mt-1.5">{s.label}</div>
                  </div>
                ))}
              </div>
            </>
          );
        })()
      )}

      {/* 主体 */}
      {showExamResult && examResult ? (
        <ExamResultView
          result={examResult}
          onRetry={() => {
            setExamResult(null);
            setExamStartOpen(true);
          }}
          onGoWrong={() => {
            setExamResult(null);
            enterMode('wrong');
          }}
          onPractice={() => {
            setExamResult(null);
            enterMode('practice');
          }}
        />
      ) : showReviewSummary && reviewSummary ? (
        <ReviewSummaryView
          summary={reviewSummary}
          onAgain={() => startReview(tag)}
          onFinish={() => {
            setReviewSummary(null);
            setReviewSession(null);
            enterMode('practice');
          }}
        />
      ) : q ? (
        <>
          <div className="touch-pan-y" onTouchStart={onCardTouchStart} onTouchEnd={onCardTouchEnd}>
            <QuestionCard
              key={cardKey}
              q={q}
              index={index}
              total={order.length}
              answered={!!answeredState}
              chosen={answeredState?.chosen}
              correct={answeredState?.correct ?? false}
              fav={!!progress?.favIds.includes(q.id)}
              record={record}
              currentSeq={seqNow}
              isExam={mode === 'exam'}
              examAnswer={exam?.answers[q.id]}
              onExamChange={(ans) => handleExamChange(q, ans)}
              onExamToggle={(idx) => handleExamToggle(q, idx)}
              onSubmit={(ans) => void handleAnswer(q, ans)}
              onRedo={() => handleRedo(q)}
              onToggleFav={() => void toggleFav(q.id)}
              onSelfEval={() => handleSelfEval(q)}
            />
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <button className="btn flex-1 sm:flex-none sm:min-w-[96px] min-h-[46px]" onClick={goPrev} disabled={index <= 0}>
              <ChevronLeft className="w-4 h-4" /> 上一题
            </button>
            <span className="text-xs text-muted tabular-nums hidden sm:block sm:flex-1 text-center">
              {index + 1} / {order.length}
            </span>
            {mode === 'exam' ? (
              index < order.length - 1 ? (
                <button className="btn btn-primary flex-1 sm:flex-none sm:min-w-[104px] min-h-[46px]" onClick={goNext}>
                  下一题 <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button className="btn btn-primary flex-1 sm:flex-none sm:min-w-[104px] min-h-[46px]" onClick={() => void submitExam(false)}>
                  <Send className="w-4 h-4" /> 交卷
                </button>
              )
            ) : mode === 'review' ? (
              <button className="btn btn-primary flex-1 sm:flex-none sm:min-w-[104px] min-h-[46px]" onClick={goNext}>
                {index < order.length - 1 ? (
                  <>
                    下一题 <ChevronRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    完成本轮 <CheckCircle2 className="w-4 h-4" />
                  </>
                )}
              </button>
            ) : (
              <button className="btn btn-primary flex-1 sm:flex-none sm:min-w-[104px] min-h-[46px]" onClick={goNext} disabled={index >= order.length - 1}>
                下一题 <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="text-center text-[11px] text-muted sm:hidden -mt-1">左右滑动也可切换题目</div>
          <div className="text-center text-[11px] text-muted hidden sm:block desktop-only-hint pt-1">
            快捷键：<span className="kbd">1</span>–<span className="kbd">4</span> / <span className="kbd">A</span>–<span className="kbd">D</span> 选择选项，
            <span className="kbd">←</span> <span className="kbd">→</span> 上一题 / 下一题
          </div>
        </>
      ) : (
        <div className="card">
          <EmptyState
            icon={mode === 'wrong' ? <BookMarked className="w-6 h-6" /> : mode === 'fav' ? <Star className="w-6 h-6" /> : <Play className="w-6 h-6" />}
            title={emptyCfg.title}
            desc={emptyCfg.desc}
            action={emptyCfg.action}
          />
        </div>
      )}

      <AnswerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        questions={order}
        currentIndex={index}
        onJump={(i) => setIndex(i)}
        statusOf={statusOf}
        favIds={progress?.favIds}
        title={mode === 'exam' ? '考试答题卡' : '答题卡'}
        legend={
          mode === 'exam'
            ? [
                { label: '未答', cls: 'bg-surface2 border-line text-muted' },
                { label: '已答', cls: 'bg-primarysoft border-primary/50 text-primaryink' },
              ]
            : undefined
        }
      />

      <ExamStartModal
        open={examStartOpen}
        onClose={() => setExamStartOpen(false)}
        poolCount={tag === 'ALL' ? bank?.questions.length ?? 0 : bank?.questions.filter((x) => x.tag === tag).length ?? 0}
        tagLabel={tag === 'ALL' ? '全部分类' : `分类：${tag}`}
        onStart={startExam}
      />
    </div>
  );
}

/* ---------- 考试开始弹窗 ---------- */

function ExamStartModal({
  open,
  onClose,
  poolCount,
  tagLabel,
  onStart,
}: {
  open: boolean;
  onClose: () => void;
  poolCount: number;
  tagLabel: string;
  onStart: (count: number) => void;
}) {
  const candidates = useMemo(() => {
    const arr = [10, 20].filter((n) => n < poolCount);
    if (poolCount > 0) arr.push(poolCount);
    return [...new Set(arr)].sort((a, b) => a - b);
  }, [poolCount]);
  const [choice, setChoice] = useState<number>(0);
  useEffect(() => {
    if (!open) return;
    const def = candidates.includes(20) ? 20 : poolCount;
    setChoice(def);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, poolCount]);

  const count = choice > 0 ? Math.min(choice, poolCount) : 0;
  const duration = Math.max(120, count * 45);
  const mm = Math.floor(duration / 60);
  const ss = duration % 60;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="模拟考试"
      subtitle={`范围：${tagLabel} · 可用题目 ${poolCount} 道`}
      maxWidth={440}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={() => onStart(count)} disabled={!count}>
            <Play className="w-4 h-4" /> 开始考试
          </button>
        </>
      }
    >
      {poolCount === 0 ? (
        <div className="text-sm text-muted py-4 text-center">当前分类下没有题目，无法开始考试。</div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="text-xs font-semibold text-muted mb-2">题目数量</div>
            <div className="flex flex-wrap gap-2">
              {candidates.map((n) => (
                <button
                  key={n}
                  className={cx('btn', choice === n && 'btn-primary')}
                  onClick={() => setChoice(n)}
                >
                  {n === poolCount ? `全部（${n} 题）` : `${n} 题`}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl bg-surface2 border border-line px-4 py-3 text-sm space-y-1">
            <div>
              时长：<span className="font-semibold">{mm} 分 {ss > 0 ? `${ss} 秒` : ''}</span>
              <span className="text-xs text-muted">（每题 45 秒，最低 2 分钟）</span>
            </div>
            <div className="text-xs text-muted leading-relaxed">
              考试中不显示对错与解析，可随时跳题；时间到自动交卷。交卷后统一判分，答错的题会自动进入错题本。
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ---------- 考试成绩单 ---------- */

function ExamResultView({
  result,
  onRetry,
  onGoWrong,
  onPractice,
}: {
  result: ExamResultData;
  onRetry: () => void;
  onGoWrong: () => void;
  onPractice: () => void;
}) {
  return (
    <div className="card p-4 sm:p-7 animate-pop">
      <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-8">
        <ProgressRing value={result.score} size={148} stroke={12} color={result.score >= 60 ? 'var(--ok)' : 'var(--bad)'}>
          <div className="font-display text-3xl font-extrabold tabular-nums">{result.score}</div>
          <div className="text-[11px] text-muted">得分（百分制）</div>
        </ProgressRing>
        <div className="flex-1 w-full">
          <div className="flex items-center gap-2 text-lg font-bold mb-1">
            <Trophy className="w-5 h-5 text-warn" />
            模拟考试完成{result.auto ? '（时间到自动交卷）' : ''}
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3">
            <MiniStat label="答对" value={`${result.correct} / ${result.total}`} />
            <MiniStat label="正确率" value={`${result.total ? Math.round((result.correct / result.total) * 100) : 0}%`} />
            <MiniStat label="用时" value={`${formatDuration(result.usedSeconds)} / ${formatDuration(result.duration)}`} />
          </div>
          <div className="flex gap-2 mt-4 flex-wrap">
            <button className="btn btn-primary btn-sm" onClick={onGoWrong}>
              去错题本
            </button>
            <button className="btn btn-sm" onClick={onRetry}>
              <RotateCcw className="w-3.5 h-3.5" /> 再考一次
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onPractice}>
              返回练习
            </button>
          </div>
        </div>
      </div>
      <div className="mt-6">
        <div className="text-sm font-semibold mb-1">逐题回顾</div>
        {result.details.map((d, i) => (
          <div key={d.q.id} className="border-t border-line py-3">
            <div className="flex items-start gap-2.5">
              <span
                className={cx(
                  'w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 mt-0.5',
                  d.correct ? 'bg-oksoft text-okink' : 'bg-badsoft text-badink'
                )}
              >
                {i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium leading-relaxed">
                  <RichText text={d.q.stem} />
                </div>
                <div className="text-xs text-muted mt-1.5 leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    你的答案：
                    <span className={d.correct ? 'text-okink' : 'text-badink/75'}>
                      {answerDisplay(d.q, d.answer)}
                    </span>
                  </span>
                  <span className="inline-flex items-baseline gap-1 rounded-md bg-oksoft text-okink border border-ok/40 px-1.5 py-0.5 font-semibold">
                    正确答案：{correctDisplay(d.q)}
                  </span>
                </div>
                {d.q.explanation && (
                  <div className="text-xs mt-2 rounded-lg bg-surface2 border border-line px-3 py-2 leading-relaxed">
                    <RichText text={d.q.explanation} />
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- 智能复习小结 ---------- */

function ReviewSummaryView({
  summary,
  onAgain,
  onFinish,
}: {
  summary: ReviewSummaryData;
  onAgain: () => void;
  onFinish: () => void;
}) {
  const acc = summary.total ? Math.round((summary.correct / summary.total) * 100) : 0;
  return (
    <div className="card p-4 sm:p-7 animate-pop">
      <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-8">
        <ProgressRing value={acc} size={140} stroke={12} color={acc >= 60 ? 'var(--ok)' : 'var(--warn)'}>
          <div className="font-display text-2xl font-extrabold tabular-nums">
            {summary.correct}/{summary.total}
          </div>
          <div className="text-[11px] text-muted">本轮答对</div>
        </ProgressRing>
        <div className="flex-1 w-full">
          <div className="flex items-center gap-2 text-lg font-bold mb-1">
            <Brain className="w-5 h-5 text-primary" /> 本轮智能复习完成
          </div>
          <div className="text-sm text-muted leading-relaxed">
            正确率 {acc}%。{summary.wrong.length === 0 ? '全部答对，太棒了！' : `有 ${summary.wrong.length} 道题需要继续巩固，已重置为待复习。`}
            {summary.requeued > 0 && ` 本轮队列中错题/到期题共回归重做 ${summary.requeued} 次。`}
          </div>
          <div className="text-xs text-muted/90 leading-relaxed mt-1.5">
            题数间隔已自动排期：到期答对的题进入下一间隔（4 → 10 → 20 → 35 → 55 → 80 题逐级拉长）；答错或未作答的题立即到期、回到错题本，下一组智能复习会优先再次出现。
          </div>
          <div className="flex gap-2 mt-4 flex-wrap">
            <button className="btn btn-primary btn-sm" onClick={onAgain}>
              <RotateCcw className="w-3.5 h-3.5" /> 再抽一组
            </button>
            <button className="btn btn-sm" onClick={onFinish}>
              结束复习
            </button>
          </div>
        </div>
      </div>
      {summary.wrong.length > 0 && (
        <div className="mt-6">
          <div className="text-sm font-semibold mb-1">本轮未掌握的题目</div>
          {summary.wrong.map((w, i) => (
            <div key={w.q.id} className="border-t border-line py-3">
              <div className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 bg-warnsoft text-warnink">
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium leading-relaxed">
                    <RichText text={w.q.stem} />
                  </div>
                  <div className="text-xs text-muted mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span>{w.status === 'skipped' ? '未作答' : '答错'}</span>
                    <span className="inline-flex items-baseline gap-1 rounded-md bg-oksoft text-okink border border-ok/40 px-1.5 py-0.5 font-semibold">
                      正确答案：{correctDisplay(w.q)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
