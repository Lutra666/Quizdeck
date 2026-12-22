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
import type { PracticeMode, Question, QuestionRecord, QuestionType } from '@shared/types';
import { MODE_LABEL, REVIEW_SIZE, TYPE_LABEL } from '@shared/constants';
import { gradeAnswer } from '@shared/grade';
import {
  applyAnswer,
  countDue,
  isCurrentWrong,
  isHistoryWrong,
  normalizeRecord,
  pickReviewSession,
  REVIEW_SESSION_MAX,
  totalAttempts,
} from '@shared/mastery';
import { questionsToAnkiCSV, questionsToWrongPaper } from '@shared/csv';
import { DRILL_TARGET_STREAK, applyDrillAnswer, registerNormalWrong, scheduleMissingDrills } from '@shared/drill';
import type { DrillMeta, LiveItem } from '@shared/drill';
import { useApp } from '@/store';
import { api } from '@/api';
import { RichText } from '@/lib/rich';
import { formatDuration, shuffle, downloadText } from '@/lib/format';
import { useWakeLock } from '@/lib/wakeLock';
import { hapticCorrect, hapticWrong } from '@/lib/haptics';
import { cx, Modal, ProgressRing, EmptyState } from '@/components/ui';
import { QuestionCard, answerDisplay, correctDisplay } from './QuestionCard';
import type { AnsweredState, QuestionDraft } from './QuestionCard';
import { QuestionMetaBar, QuestionFeedback } from './QuestionChrome';
import { AnswerSheet } from './AnswerSheet';
import type { SheetStatus } from './AnswerSheet';
import { WrongBookBatchModal } from './WrongBookBatchModal';

const MODE_ICONS: Record<PracticeMode, React.ReactNode> = {
  practice: <ListOrdered className="w-4 h-4" />,
  random: <Shuffle className="w-4 h-4" />,
  wrong: <BookMarked className="w-4 h-4" />,
  fav: <Star className="w-4 h-4" />,
  review: <Brain className="w-4 h-4" />,
  exam: <Timer className="w-4 h-4" />,
};

const MODE_ORDER: PracticeMode[] = ['practice', 'random', 'wrong', 'fav', 'review', 'exam'];

const TYPE_FILTERS: { value: 'all' | QuestionType; label: string }[] = [
  { value: 'all', label: '全部题型' },
  { value: 'single', label: '单选' },
  { value: 'multi', label: '多选' },
  { value: 'judge', label: '判断' },
  { value: 'fill', label: '填空/简答' },
];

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
  /** 本轮曾答错或最终未对的题目（即使当轮已订正，也可一键重练） */
  missed: Question[];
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

export function PracticeView({ preset }: { preset?: string | null }) {
  const { bank, progress, submitAnswers, toggleFav, setWrongMark, toast, confirm, autoNext, setSessionBusyLabel } = useApp();

  const initialRef = useRef<{ mode: PracticeMode; tag: string; index: number | null; wantsReview: boolean } | null>(null);
  if (initialRef.current === null) {
    let m: PracticeMode = 'practice';
    let t = 'ALL';
    let idx: number | null = null;
    let wantsReview = false;
    if (preset) {
      // 统计页等入口带入的预置参数：mode=review|wrong|... & tag=分类
      try {
        const sp = new URLSearchParams(preset.startsWith('?') ? preset.slice(1) : preset);
        const pm = sp.get('mode');
        if (pm && ['practice', 'random', 'wrong', 'fav', 'review'].includes(pm)) {
          m = pm as PracticeMode;
          wantsReview = pm === 'review';
        }
        const pt = sp.get('tag');
        if (pt) t = pt;
      } catch {
        /* ignore */
      }
    } else {
      const lp = progress?.lastPos;
      if (lp && (lp.mode === 'practice' || lp.mode === 'wrong' || lp.mode === 'fav')) {
        m = lp.mode as PracticeMode;
        t = lp.tag === 'ALL' || bank?.questions.some((q) => q.tag === lp.tag) ? lp.tag : 'ALL';
        idx = lp.index;
      }
    }
    initialRef.current = { mode: m, tag: t, index: idx, wantsReview };
  }

  const [mode, setMode] = useState<PracticeMode>(initialRef.current.mode);
  const [tag, setTag] = useState<string>(initialRef.current.tag);
  const [qType, setQType] = useState<'all' | QuestionType>('all');
  const [index, setIndex] = useState(0);
  const [snapshot, setSnapshot] = useState<Question[]>([]);
  const [enterNonce, setEnterNonce] = useState(0);
  const [redoIds, setRedoIds] = useState<Record<string, number>>({});
  const [redoReviewTick, setRedoReviewTick] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [wrongScope, setWrongScope] = useState<'current' | 'past'>('current');
  const [wrongSort, setWrongSort] = useState<'count' | 'recent'>('count');
  const [wrongTick, setWrongTick] = useState(0);
  const [batchOpen, setBatchOpen] = useState(false);
  const [swipeHint, setSwipeHint] = useState<0 | -1 | 1>(0);
  const [liveItems, setLiveItems] = useState<LiveItem[]>([]);
  const [slotAnswers, setSlotAnswers] = useState<Record<string, AnsweredState>>({});
  const [drillMeta, setDrillMeta] = useState<Record<string, DrillMeta>>({});
  const [drafts, setDrafts] = useState<Record<string, QuestionDraft>>({});

  const [reviewSession, setReviewSession] = useState<ReviewSession | null>(null);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummaryData | null>(null);

  const swipeRef = useRef<HTMLDivElement | null>(null);
  const swipeHintRef = useRef<0 | -1 | 1>(0);
  const autoNextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goNextRef = useRef<() => void>(() => {});
  const liveItemsRef = useRef<LiveItem[]>([]);
  const slotAnswersRef = useRef<Record<string, AnsweredState>>({});
  const drillMetaRef = useRef<Record<string, DrillMeta>>({});
  const drillSeqRef = useRef(0);
  const draftsRef = useRef<Record<string, QuestionDraft>>({});
  const guardBusyRef = useRef(false);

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
    if (qType !== 'all') list = list.filter((q) => q.type === qType);
    if (mode === 'wrong') {
      const recs = pr?.records ?? {};
      list = list.filter((q) => (wrongScope === 'current' ? isCurrentWrong(recs[q.id]) : isHistoryWrong(recs[q.id])));
      list = list.slice().sort((a, b) => {
        const ra = recs[a.id];
        const rb = recs[b.id];
        const ca = ra?.wrongCount ?? 0;
        const cb = rb?.wrongCount ?? 0;
        const ta = ra?.lastAt ?? 0;
        const tb = rb?.lastAt ?? 0;
        if (wrongSort === 'recent') return tb - ta || cb - ca;
        return cb - ca || tb - ta;
      });
    } else if (mode === 'fav') list = list.filter((q) => pr?.favIds.includes(q.id));
    else if (mode === 'random') list = shuffle(list);
    setSnapshot(list);
    // 每次重建题目快照（切换模式/分类/错题范围等）都重置错题速记队列
    const normals: LiveItem[] = list.map((qq, i) => ({ key: `n:${i}:${qq.id}`, q: qq, kind: 'normal' }));
    liveItemsRef.current = normals;
    slotAnswersRef.current = {};
    drillMetaRef.current = {};
    setLiveItems(normals);
    setSlotAnswers({});
    setDrillMeta({});
    draftsRef.current = {};
    setDrafts({});
    const pi = pendingIndexRef.current;
    pendingIndexRef.current = null;
    setIndex(pi !== null ? Math.min(Math.max(0, pi), Math.max(0, list.length - 1)) : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankVersion, mode, tag, qType, enterNonce, wrongScope, wrongSort, wrongTick]);

  const isLiveMode = mode !== 'review' && mode !== 'exam';

  const order: Question[] = useMemo(() => {
    if (mode === 'review') return reviewSession?.questions ?? [];
    if (mode === 'exam') return exam?.questions ?? [];
    return snapshot;
  }, [mode, reviewSession, exam, snapshot]);

  // 实际展示/导航队列：普通模式为「正常题目 + 错题速记插入位」，智能复习/考试为题单本身
  const queueItems: LiveItem[] = useMemo(() => {
    if (mode === 'review' || mode === 'exam') {
      return order.map((qq, i) => ({ key: `b:${i}:${qq.id}`, q: qq, kind: 'normal' as const }));
    }
    return liveItems;
  }, [mode, order, liveItems]);

  useEffect(() => {
    if (queueItems.length && index > queueItems.length - 1) setIndex(queueItems.length - 1);
  }, [queueItems.length, index]);

  const currentItem = queueItems[index] ?? null;
  const q = currentItem?.q ?? null;
  const record = q ? progress?.records[q.id] : undefined;
  const redoNonce = q ? redoIds[q.id] : undefined;

  let answeredState: AnsweredState | null = null;
  if (q) {
    if (mode === 'review') answeredState = reviewSession?.answers[index] ?? null;
    else if (mode !== 'exam') {
      if (isLiveMode && currentItem?.kind === 'drill') {
        answeredState = slotAnswers[currentItem.key] ?? null;
      } else if (record && record.attempts > 0 && redoNonce === undefined) {
        answeredState = { chosen: record.lastAnswer, correct: record.lastCorrect };
      }
    }
  }

  /* ---------- 未提交草稿（按展示位保存，切题/返回不丢失） ---------- */

  const curDraftKey = currentItem?.key || q?.id || '';
  const curDraft: QuestionDraft = (curDraftKey && drafts[curDraftKey]) || {};
  const updateDraft = (patch: Partial<QuestionDraft>) => {
    if (!curDraftKey) return;
    const next = { ...draftsRef.current, [curDraftKey]: { ...draftsRef.current[curDraftKey], ...patch } };
    draftsRef.current = next;
    setDrafts(next);
  };
  const hasUnsubmittedDraft = !!(
    q &&
    mode !== 'exam' &&
    !answeredState &&
    (q.type === 'fill'
      ? (curDraft.fill ?? '').trim() !== ''
      : q.type === 'multi'
        ? (curDraft.multi?.length ?? 0) > 0
        : curDraft.single !== null && curDraft.single !== undefined)
  );

  const runWithDraftGuard = (action: () => void) => {
    if (!hasUnsubmittedDraft) {
      action();
      return;
    }
    if (guardBusyRef.current) return;
    guardBusyRef.current = true;
    void confirm({
      title: '本题答案还没提交？',
      message: '当前已选择/填写答案但还没点「提交答案」。继续切题后草稿仍会保留，可稍后返回提交；也可以现在留下提交判分。',
      confirmText: '继续切题',
      cancelText: '去提交答案',
    })
      .then((ok) => {
        if (ok) action();
      })
      .finally(() => {
        guardBusyRef.current = false;
      });
  };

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

  const clearAutoNext = useCallback(() => {
    if (autoNextTimerRef.current) {
      clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => clearAutoNext(), [clearAutoNext]);
  const scheduleAutoNext = useCallback(() => {
    if (!autoNext) return;
    clearAutoNext();
    autoNextTimerRef.current = setTimeout(() => {
      autoNextTimerRef.current = null;
      goNextRef.current?.();
    }, 650);
  }, [autoNext, clearAutoNext]);

  const startReview = useCallback(
    (t: string): boolean => {
      const b = bankRef.current;
      if (!b) return false;
      clearAutoNext();
      const pool = qType === 'all' ? b.questions : b.questions.filter((x) => x.type === qType);
      const pick = pickReviewSession(pool, progressRef.current?.records ?? {}, t, REVIEW_SIZE);
      if (!pick.questions.length) {
        toast('当前分类/题型下没有到期复习题，也没有新题', 'info');
        return false;
      }
      setReviewSession({ questions: pick.questions, answers: {}, records: {}, initialDue: pick.dueCount, initialNew: pick.newCount });
      setReviewSummary(null);
      draftsRef.current = {};
      setDrafts({});
      setMode('review');
      setIndex(0);
      setSheetOpen(false);
      if (pick.dueCount > 0) {
        toast(`本轮安排：到期复习 ${pick.dueCount} 题${pick.newCount > 0 ? ` + 新题 ${pick.newCount} 题` : ''}`, 'info');
      }
      return true;
    },
    [toast, clearAutoNext, qType]
  );

  // 从统计页等入口带参数进入（例如 mode=review&tag=分类）：挂载后自动开始智能复习
  const presetStartedRef = useRef(false);
  useEffect(() => {
    if (presetStartedRef.current) return;
    if (initialRef.current?.wantsReview) {
      presetStartedRef.current = true;
      if (!startReview(initialRef.current.tag)) setMode('practice');
    }
  }, [startReview]);

  const enterMode = (m: PracticeMode) => {
    if (m === 'exam') {
      setExamStartOpen(true);
      return;
    }
    clearAutoNext();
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
    clearAutoNext();
    setTag(t);
    setEnterNonce((n) => n + 1);
    setRedoIds({});
  };

  const changeType = (t: 'all' | QuestionType) => {
    clearAutoNext();
    setQType(t);
    setEnterNonce((n) => n + 1);
    setRedoIds({});
  };

  /* ---------- 作答 ---------- */

  const ensureDrillsScheduled = (fromIndex: number) => {
    const nextItems = scheduleMissingDrills(
      liveItemsRef.current,
      slotAnswersRef.current,
      drillMetaRef.current,
      fromIndex,
      () => `d:${drillSeqRef.current++}`
    );
    if (nextItems !== liveItemsRef.current) {
      liveItemsRef.current = nextItems;
      setLiveItems(nextItems);
    }
  };

  const handleAnswer = async (question: Question, answer: unknown, selfCorrect = false) => {
    const correctNow = selfCorrect || gradeAnswer(question, answer);
    if (correctNow) hapticCorrect();
    else hapticWrong();
    if (mode === 'review') {
      const correct = correctNow;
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
      if (correct) scheduleAutoNext();
      return;
    }
    // ---------- 错题速记模式（顺序练习 / 随机 / 错题本 / 收藏夹） ----------
    const curItem = isLiveMode ? queueItems[index] ?? null : null;
    const submitPromise = submitAnswers([{ questionId: question.id, answer, selfCorrect }]);
    if (curItem && curItem.kind === 'drill') {
      const prevAnsMap = slotAnswersRef.current;
      const nextAnsMap = { ...prevAnsMap, [curItem.key]: { chosen: answer, correct: correctNow } };
      slotAnswersRef.current = nextAnsMap;
      setSlotAnswers(nextAnsMap);
      const prevMeta = drillMetaRef.current;
      const nextEntry = applyDrillAnswer(prevMeta[question.id], question, correctNow);
      const nextMeta = { ...prevMeta, [question.id]: nextEntry };
      drillMetaRef.current = nextMeta;
      setDrillMeta(nextMeta);
      if (nextEntry.done) {
        toast(`已连续答对 ${DRILL_TARGET_STREAK} 次，本题回到正常复习`, 'ok');
      }
      // 未完成时自动排下一次出现；完成后其余速记题继续补位
      ensureDrillsScheduled(index);
    } else if (curItem && curItem.kind === 'normal') {
      if (!correctNow) {
        const prevMeta = drillMetaRef.current;
        const wasActive = Object.values(prevMeta).some((m) => !m.done);
        const nextMeta = registerNormalWrong(prevMeta, question);
        drillMetaRef.current = nextMeta;
        setDrillMeta(nextMeta);
        ensureDrillsScheduled(index);
        if (!wasActive) toast('已进入错题速记模式：错题会穿插出现，连续答对 3 次后恢复正常复习', 'info');
      } else {
        ensureDrillsScheduled(index);
      }
    }
    await submitPromise;
    setRedoIds((prev) => {
      if (!(question.id in prev)) return prev;
      const next = { ...prev };
      delete next[question.id];
      return next;
    });
    if (correctNow) scheduleAutoNext();
  };

  const handleSelfEval = (question: Question) => {
    const rec = progressRef.current?.records[question.id];
    if (!rec) return;
    void handleAnswer(question, rec.lastAnswer, true);
  };

  const handleRedo = (question: Question) => {
    clearAutoNext();
    updateDraft({ single: null, multi: [], fill: '' });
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
    clearAutoNext();
    const poolSrc = b.questions.filter(
      (x) => (tag === 'ALL' || x.tag === tag) && (qType === 'all' || x.type === qType)
    );
    const pool = shuffle(poolSrc);
    const qs = pool.slice(0, Math.max(1, Math.min(count, pool.length)));
    const duration = Math.max(120, qs.length * 45);
    const now = Date.now();
    setExam({ questions: qs, answers: {}, startedAt: now, duration, endAt: now + duration * 1000 });
    draftsRef.current = {};
    setDrafts({});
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
    clearAutoNext();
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
    const anyWrong = new Set<string>();
    let correct = 0;
    for (const question of orderUniq) {
      const a = latestAnswer[question.id];
      if (a?.correct) correct++;
      else wrong.push({ q: question, status: a ? 'wrong' : 'skipped' });
    }
    s.questions.forEach((question, i) => {
      const a = s.answers[i];
      if (a && !a.correct) anyWrong.add(question.id);
    });
    const missed = orderUniq.filter((question) => {
      const a = latestAnswer[question.id];
      return anyWrong.has(question.id) || !a?.correct;
    });
    setReviewSummary({
      total: orderUniq.length,
      correct,
      requeued: Math.max(0, s.questions.length - orderUniq.length),
      wrong,
      missed,
    });
  };

  /* ---------- 导航 ---------- */

  const goPrev = () =>
    runWithDraftGuard(() => {
      clearAutoNext();
      setIndex((i) => Math.max(0, i - 1));
    });
  const goNext = () =>
    runWithDraftGuard(() => {
      clearAutoNext();
      if (mode === 'review') {
        if (index >= queueItems.length - 1) finishReview();
        else setIndex((i) => i + 1);
        return;
      }
      if (mode === 'exam') {
        if (index < queueItems.length - 1) setIndex((i) => i + 1);
        else toast('已经是最后一题，点击「交卷」结束考试', 'info');
        return;
      }
      if (index < queueItems.length - 1) setIndex((i) => i + 1);
      else toast('已经是最后一题', 'info');
    });
  goNextRef.current = goNext;

  /* ---------- 移动端左右滑动切题（跟手位移 + 边缘箭头提示） ---------- */
  const touchRef = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  const setSwipeHintSafe = (h: 0 | -1 | 1) => {
    if (swipeHintRef.current !== h) {
      swipeHintRef.current = h;
      setSwipeHint(h);
    }
  };
  const resetSwipeVisual = () => {
    const el = swipeRef.current;
    if (el) {
      el.style.transition = 'transform 0.16s ease';
      el.style.transform = 'translateX(0)';
    }
    setSwipeHintSafe(0);
  };
  const onCardTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.touches.length !== 1 || (target && target.closest && target.closest('input, textarea, select'))) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, horizontal: null };
    const el = swipeRef.current;
    if (el) el.style.transition = 'none';
  };
  const onCardTouchMove = (e: React.TouchEvent) => {
    const start = touchRef.current;
    if (!start) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (start.horizontal === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      start.horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
    }
    if (!start.horizontal) return;
    const canGo = dx < 0 ? index < queueItems.length - 1 : index > 0;
    const limited = Math.max(-96, Math.min(96, dx * 0.5));
    const offset = canGo ? limited : limited * 0.18;
    const el = swipeRef.current;
    if (el) el.style.transform = `translateX(${offset}px)`;
    setSwipeHintSafe(!canGo ? 0 : offset < -22 ? 1 : offset > 22 ? -1 : 0);
  };
  const onCardTouchEnd = (e: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    const t = e.changedTouches[0];
    resetSwipeVisual();
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    if (dx < 0) {
      // 左滑切下一题（最后一题不自动交卷/完成，避免误触）
      if (index < queueItems.length - 1) goNext();
    } else if (index > 0) {
      goPrev();
    }
  };
  const onCardTouchCancel = () => {
    touchRef.current = null;
    resetSwipeVisual();
  };

  /* ---------- 键盘快捷键 ---------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (sheetOpen || examStartOpen) return;
      if (reviewSummary || (mode === 'exam' && examResult)) return;
      const cur = queueItems[index]?.q;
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
      // 非考试模式：选项选择与提交由 QuestionCard 内部键盘逻辑处理（单/多选均先选后提交）
      if (mode !== 'exam') return;
      if (idx >= cur.options.length) return;
      if (cur.type === 'multi') {
        handleExamToggle(cur, idx);
      } else if (cur.type === 'single' || cur.type === 'judge') {
        handleExamChange(cur, idx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- 统计 ---------- */

  const wrongCount = useMemo(() => {
    if (!bank || !progress) return 0;
    return bank.questions.filter((x) => isCurrentWrong(progress.records[x.id])).length;
  }, [bank, progress]);
  const historyWrongCount = useMemo(() => {
    if (!bank || !progress) return 0;
    return bank.questions.filter((x) => isHistoryWrong(progress.records[x.id])).length;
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
          if (isCurrentWrong(rec)) wrong++;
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

  const basePos = q ? order.findIndex((x) => x.id === q.id) : -1;
  const baseIndex = basePos >= 0 ? basePos : 0;
  const cardKey = q
    ? `${currentItem?.key || q.id}:${mode}:${redoIds[q.id] ?? 0}:${mode === 'review' ? `${index}:${redoReviewTick}` : 0}`
    : 'none';

  const inExamRunning = mode === 'exam' && !!exam;
  const showExamResult = mode === 'exam' && !!examResult;
  const showReviewSummary = mode === 'review' && !!reviewSummary;

  const activeDrills = useMemo(() => Object.values(drillMeta).filter((m) => !m.done), [drillMeta]);
  const isDrillSlot = isLiveMode && currentItem?.kind === 'drill';
  const curDrillMeta = q ? drillMeta[q.id] : undefined;
  const drillInfo = isLiveMode && q ? { isDrill: isDrillSlot, streak: curDrillMeta?.streak ?? 0, target: DRILL_TARGET_STREAK } : undefined;

  // 标记当前是否有进行中的会话，供顶部「切换题库」在离开前二次确认
  const sessionLabel = inExamRunning
    ? '模拟考试（进行中）'
    : mode === 'review' && !!reviewSession && !reviewSummary
      ? '智能复习会话'
      : isLiveMode && activeDrills.length > 0
        ? '错题速记任务'
        : null;
  useEffect(() => {
    setSessionBusyLabel(sessionLabel);
    return () => setSessionBusyLabel(null);
  }, [sessionLabel, setSessionBusyLabel]);

  const jumpToBase = (i: number) =>
    runWithDraftGuard(() => {
      clearAutoNext();
      if (mode === 'review' || mode === 'exam') {
        setIndex(i);
        return;
      }
      const target = order[i];
      if (!target) return;
      const pos = queueItems.findIndex((it) => it.kind === 'normal' && it.q.id === target.id);
      if (pos >= 0) setIndex(pos);
    });

  // 刷题 / 考试期间保持屏幕常亮，避免做一半锁屏
  useWakeLock(!!q && !showExamResult && !showReviewSummary);

  const handleWrongMark = async (questionId: string, mark: 'in' | 'out') => {
    pendingIndexRef.current = Math.max(0, basePos);
    await setWrongMark(questionId, mark);
    setWrongTick((n) => n + 1);
    toast(mark === 'out' ? '已移出错题本（归入已纠正）' : '已重新加入错题本', 'ok');
  };

  const exportWrongAnki = () => {
    if (!bank || !order.length) return;
    downloadText(`错题_Anki_${bank.name}.csv`, questionsToAnkiCSV(order));
    toast(`已导出 ${order.length} 道错题（Anki 卡片 CSV）`, 'ok');
  };

  const exportWrongPaper = () => {
    if (!bank || !order.length) return;
    downloadText(`错题卷_${bank.name}.md`, questionsToWrongPaper(order), 'text/markdown;charset=utf-8');
    toast(`已生成错题卷（${order.length} 题，后半部分为答案解析）`, 'ok');
  };

  const applyBatchWrongMark = async (ids: string[]) => {
    const mark = wrongScope === 'current' ? 'out' : 'in';
    await Promise.all(ids.map((id) => setWrongMark(id, mark)));
    pendingIndexRef.current = 0;
    setWrongTick((n) => n + 1);
    toast(mark === 'out' ? `已移出 ${ids.length} 道错题（归入已纠正）` : `已重新加入 ${ids.length} 道错题`, 'ok');
    setBatchOpen(false);
  };

  const hasFilter = tag !== 'ALL' || qType !== 'all';
  let emptyCfg = {
    title: hasFilter ? '当前分类/题型下没有题目' : '题库中没有题目',
    desc: hasFilter ? '换一个分类或题型，或去题库导入更多题目。' : '去题库导入文档或手动添加题目。',
    action: null as React.ReactNode,
  };
  if (mode === 'wrong') {
    if (wrongScope === 'past') {
      emptyCfg = {
        title: '还没有已纠正的历史错题',
        desc: '答对纠正或手动移出错题本的题会归入这里，方便回看。',
        action: null,
      };
    } else if (hasFilter && wrongCount > 0) {
      emptyCfg = {
        title: '当前分类/题型下没有错题',
        desc: '换一个分类或题型查看其他错题。',
        action: null,
      };
    } else {
      emptyCfg = {
        title: '错题本是空的',
        desc: '做错的题会自动进入错题本，答对后移出。',
        action: (
          <button className="btn btn-primary btn-sm" onClick={() => enterMode('practice')}>
            去刷题
          </button>
        ),
      };
    }
  } else if (mode === 'fav') {
    if (hasFilter && favCount > 0) {
      emptyCfg = {
        title: '当前分类/题型下没有收藏题',
        desc: '换一个分类或题型查看其他收藏。',
        action: null,
      };
    } else {
      emptyCfg = {
        title: '还没有收藏题目',
        desc: '点击题目右上角「收藏」，收藏的题会出现在这里。',
        action: (
          <button className="btn btn-primary btn-sm" onClick={() => enterMode('practice')}>
            去刷题
          </button>
        ),
      };
    }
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
              onClick={() => runWithDraftGuard(() => enterMode(m))}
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

      {/* 筛选行：分类 + 题型 */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select
            name="tag-filter"
            aria-label="按分类筛选"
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
          <select
            name="type-filter"
            aria-label="按题型筛选"
            value={qType}
            disabled={mode === 'review' || mode === 'exam'}
            onChange={(e) => changeType(e.target.value as 'all' | QuestionType)}
            className="input !w-auto !py-1.5 text-sm disabled:opacity-60"
            title={mode === 'review' || mode === 'exam' ? '智能复习/考试进行中不可切换题型' : '按题型筛选'}
          >
            {TYPE_FILTERS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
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

      {/* 错题本管理栏：当前错题 / 已纠正切换、排序、导出与批量管理 */}
      {mode === 'wrong' && (
        <div className="card p-3 flex flex-wrap items-center gap-2 justify-between">
          <div className="inline-flex rounded-lg border border-line bg-surface2 p-0.5" role="tablist" aria-label="错题范围">
            <button
              type="button"
              role="tab"
              aria-selected={wrongScope === 'current'}
              className={cx(
                'px-2.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer',
                wrongScope === 'current' ? 'bg-surface shadow-card font-semibold text-ink' : 'text-muted hover:text-ink'
              )}
              onClick={() => setWrongScope('current')}
            >
              当前错题 <span className="tabular-nums">{wrongCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={wrongScope === 'past'}
              className={cx(
                'px-2.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer',
                wrongScope === 'past' ? 'bg-surface shadow-card font-semibold text-ink' : 'text-muted hover:text-ink'
              )}
              onClick={() => setWrongScope('past')}
            >
              已纠正 <span className="tabular-nums">{historyWrongCount}</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <select
              name="wrong-sort"
              aria-label="错题排序"
              className="input !w-auto !py-1.5 text-xs"
              value={wrongSort}
              onChange={(e) => setWrongSort(e.target.value === 'recent' ? 'recent' : 'count')}
              title="错题排序方式"
            >
              <option value="count">按错误次数</option>
              <option value="recent">按最近作答</option>
            </select>
            <button className="btn btn-sm" onClick={() => setBatchOpen(true)} disabled={!order.length}>
              批量管理
            </button>
            <button className="btn btn-sm" onClick={exportWrongAnki} disabled={!order.length} title="导出当前列表为 Anki 卡片 CSV">
              导出 Anki
            </button>
            <button className="btn btn-sm" onClick={exportWrongPaper} disabled={!order.length} title="生成可打印的错题卷（Markdown，含答案与解析）">
              错题卷
            </button>
          </div>
        </div>
      )}

      {/* 错题速记模式横幅 */}
      {isLiveMode && activeDrills.length > 0 && !showExamResult && !showReviewSummary && (
        <div
          className="card px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap !border-warn/40 !bg-warnsoft/60 text-warnink animate-pop"
          role="status"
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            <Brain className="w-4 h-4 shrink-0" />
            错题速记模式进行中：{activeDrills.length} 道题会持续穿插出现，连续答对 3 次后回到正常复习
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {activeDrills.map((m) => (
              <span
                key={m.q.id}
                className="chip bg-surface border border-warn/40 text-warnink font-normal"
                title={m.q.stem.slice(0, 60)}
              >
                {m.q.tag || '错题'} · 连对 {Math.min(m.streak, 3)}/3
              </span>
            ))}
          </div>
        </div>
      )}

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

      {/* 主体：宽屏（平板横屏 / 桌面）右侧常驻答题卡，窄屏单栏 + 答题卡按钮 */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_264px] xl:gap-4 xl:items-start">
        <div className="space-y-3.5 min-w-0">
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
              onRetryWrong={() => {
                const s = reviewSummary;
                if (!s || !s.missed.length) return;
                const qs = s.missed;
                setReviewSummary(null);
                setReviewSession({ questions: qs, answers: {}, records: {}, initialDue: 0, initialNew: 0 });
                setRedoReviewTick((n) => n + 1);
                setIndex(0);
                toast(`只重练本轮错题 ${qs.length} 道`, 'info');
              }}
              onAgain={() => startReview(tag)}
              onFinish={() => {
                setReviewSummary(null);
                setReviewSession(null);
                enterMode('practice');
              }}
            />
          ) : q ? (
            <>
              {/* 独立题目信息栏（题号 / 题型 / 知识点 / 出处 / 掌握度 / 速记徽标 / 收藏 / 进度条） */}
              <QuestionMetaBar
                q={q}
                index={mode === 'review' || mode === 'exam' ? index : baseIndex}
                total={order.length}
                record={record}
                isExam={mode === 'exam'}
                fav={!!progress?.favIds.includes(q.id)}
                sourceLabel={bank ? bank.source || bank.name : undefined}
                drillInfo={drillInfo}
                wrongActionLabel={mode === 'wrong' ? (wrongScope === 'current' ? '移出错题本' : '加入错题本') : undefined}
                onWrongAction={
                  mode === 'wrong' ? () => void handleWrongMark(q.id, wrongScope === 'current' ? 'out' : 'in') : undefined
                }
                onToggleFav={() => void toggleFav(q.id)}
              />
              {/* 题目框：只包含题目本身（题干 + 选项/输入 + 提交）与解析（解析紧跟选项之后） */}
              <div className="relative touch-pan-y">
                <div
                  ref={swipeRef}
                  className="will-change-transform"
                  onTouchStart={onCardTouchStart}
                  onTouchMove={onCardTouchMove}
                  onTouchEnd={onCardTouchEnd}
                  onTouchCancel={onCardTouchCancel}
                >
                  <QuestionCard
                    key={cardKey}
                    q={q}
                    answered={!!answeredState}
                    chosen={answeredState?.chosen}
                    correct={answeredState?.correct ?? false}
                    draft={curDraft}
                    onDraftChange={updateDraft}
                    isExam={mode === 'exam'}
                    examAnswer={exam?.answers[q.id]}
                    onExamChange={(ans) => handleExamChange(q, ans)}
                    onExamToggle={(idx) => handleExamToggle(q, idx)}
                    onSubmit={(ans) => void handleAnswer(q, ans)}
                  />
                </div>
                <span
                  aria-hidden="true"
                  className={cx(
                    'pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-surface/95 border border-line shadow-card flex items-center justify-center text-primary transition-opacity duration-150',
                    swipeHint === -1 ? 'opacity-100' : 'opacity-0'
                  )}
                >
                  <ChevronLeft className="w-4 h-4" />
                </span>
                <span
                  aria-hidden="true"
                  className={cx(
                    'pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-surface/95 border border-line shadow-card flex items-center justify-center text-primary transition-opacity duration-150',
                    swipeHint === 1 ? 'opacity-100' : 'opacity-0'
                  )}
                >
                  <ChevronRight className="w-4 h-4" />
                </span>
              </div>
              {/* 独立答题反馈卡（选项之后）：回答正确/有误、正确答案、速记进度、题数间隔复习、重做入口 */}
              {mode !== 'exam' && answeredState && (
                <QuestionFeedback
                  q={q}
                  chosen={answeredState.chosen}
                  correct={answeredState.correct}
                  record={record}
                  currentSeq={seqNow}
                  drillInfo={drillInfo}
                  drillEnabled={isLiveMode}
                  hideRedo={isDrillSlot}
                  onRedo={() => handleRedo(q)}
                  onSelfEval={() => handleSelfEval(q)}
                />
              )}
              <div className="practice-nav-sticky">
                <div className="card px-2 py-2 sm:px-3 bg-surface/95 backdrop-blur-xl !border-line shadow-[0_12px_30px_-18px_rgba(0,0,0,0.4)] flex items-center gap-2 sm:gap-3">
                  <button className="btn flex-none min-w-[86px] sm:min-w-[96px] min-h-[46px]" onClick={goPrev} disabled={index <= 0}>
                    <ChevronLeft className="w-4 h-4" /> 上一题
                  </button>
                  <span
                    className={cx(
                      'flex-1 min-w-0 text-center text-xs font-semibold tabular-nums truncate',
                      mode !== 'exam' && answeredState
                        ? answeredState.correct
                          ? 'text-okink'
                          : 'text-bad'
                        : hasUnsubmittedDraft
                          ? 'text-warnink'
                          : 'text-muted font-normal'
                    )}
                  >
                    {mode !== 'exam' && answeredState
                      ? `${answeredState.correct ? '✓ 答对' : '✗ 答错'}${isDrillSlot ? ` ${Math.min(drillInfo?.streak ?? 0, 3)}/3` : ''}`
                      : hasUnsubmittedDraft
                        ? '已选未提交'
                        : `${(mode === 'review' || mode === 'exam' ? index : baseIndex) + 1} / ${order.length}`}
                  </span>
                  {mode === 'exam' ? (
                    index < queueItems.length - 1 ? (
                      <button className="btn btn-primary flex-none min-w-[86px] sm:min-w-[104px] min-h-[46px]" onClick={goNext}>
                        下一题 <ChevronRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button className="btn btn-primary flex-none min-w-[86px] sm:min-w-[104px] min-h-[46px]" onClick={() => void submitExam(false)}>
                        <Send className="w-4 h-4" /> 交卷
                      </button>
                    )
                  ) : mode === 'review' ? (
                    <button className="btn btn-primary flex-none min-w-[86px] sm:min-w-[104px] min-h-[46px]" onClick={goNext}>
                      {index < queueItems.length - 1 ? (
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
                    <button
                      className="btn btn-primary flex-none min-w-[86px] sm:min-w-[104px] min-h-[46px]"
                      onClick={goNext}
                      disabled={index >= queueItems.length - 1}
                    >
                      下一题 <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-center text-[11px] text-muted sm:hidden -mt-1">左右滑动切换题目，滑到一半会显示方向提示</div>
              <div className="text-center text-[11px] text-muted hidden sm:block desktop-only-hint pt-1">
                快捷键：<span className="kbd">1</span>–<span className="kbd">6</span> / <span className="kbd">A</span>–<span className="kbd">F</span> 选择选项，
                <span className="kbd">Enter</span> / <span className="kbd">空格</span> 提交答案，<span className="kbd">←</span> <span className="kbd">→</span> 上一题 / 下一题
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
        </div>

        {q && !showExamResult && !showReviewSummary && (
          <aside className="hidden xl:block sticky sticky-safe-top" aria-label="答题卡">
            <PracticeRail
              order={order}
              index={mode === 'review' || mode === 'exam' ? index : baseIndex}
              statusOf={statusOf}
              onJump={jumpToBase}
              favIds={progress?.favIds}
              mode={mode}
              stats={stats}
            />
          </aside>
        )}
      </div>

      <AnswerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        questions={order}
        currentIndex={mode === 'review' || mode === 'exam' ? index : baseIndex}
        onJump={jumpToBase}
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

      <WrongBookBatchModal
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        questions={order}
        records={progress?.records ?? {}}
        scope={wrongScope}
        onApply={applyBatchWrongMark}
      />

      <ExamStartModal
        open={examStartOpen}
        onClose={() => setExamStartOpen(false)}
        poolCount={
          bank?.questions.filter(
            (x) => (tag === 'ALL' || x.tag === tag) && (qType === 'all' || x.type === qType)
          ).length ?? 0
        }
        tagLabel={[
          tag === 'ALL' ? '全部分类' : `分类：${tag}`,
          qType === 'all' ? '' : `题型：${TYPE_FILTERS.find((t) => t.value === qType)?.label || TYPE_LABEL[qType]}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        onStart={startExam}
      />
    </div>
  );
}

/* ---------- 宽屏右侧常驻答题卡（平板横屏 / 桌面） ---------- */

function PracticeRail({
  order,
  index,
  statusOf,
  onJump,
  favIds,
  mode,
  stats,
}: {
  order: Question[];
  index: number;
  statusOf: (q: Question, i: number) => SheetStatus;
  onJump: (i: number) => void;
  favIds?: string[];
  mode: PracticeMode;
  stats: { done: number; acc: number; wrong: number };
}) {
  return (
    <div className="card p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold flex items-center gap-1.5">
          <LayoutGrid className="w-4 h-4 text-primary" /> {mode === 'exam' ? '考试答题卡' : '答题卡'}
        </div>
        <span className="text-[11px] text-muted tabular-nums">
          {order.length ? `${Math.min(index + 1, order.length)} / ${order.length}` : '0'}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-lg bg-surface2 border border-line py-1.5">
          <div className="text-sm font-bold tabular-nums">{stats.done}</div>
          <div className="text-[10px] text-muted">已做 / 已答</div>
        </div>
        <div className="rounded-lg bg-surface2 border border-line py-1.5">
          <div className="text-sm font-bold tabular-nums">{stats.acc}%</div>
          <div className="text-[10px] text-muted">正确率</div>
        </div>
        <div className="rounded-lg bg-surface2 border border-line py-1.5">
          <div className="text-sm font-bold tabular-nums">{stats.wrong}</div>
          <div className="text-[10px] text-muted">{mode === 'review' ? '未对' : '错题'}</div>
        </div>
      </div>
      <div className="grid grid-cols-6 gap-1.5 max-h-[calc(100vh-18rem)] overflow-y-auto pr-0.5">
        {order.map((question, i) => {
          const st = statusOf(question, i);
          const fav = favIds?.includes(question.id);
          return (
            <button
              key={`${question.id}:${i}`}
              type="button"
              onClick={() => onJump(i)}
              aria-label={`第 ${i + 1} 题`}
              aria-current={i === index ? 'true' : undefined}
              title={`第 ${i + 1} 题`}
              className={cx(
                'relative h-8 rounded-md border text-xs font-semibold transition-colors cursor-pointer hover:border-primary',
                st === 'todo' && 'bg-surface2 border-line text-muted',
                st === 'correct' && 'bg-oksoft border-ok/50 text-okink',
                st === 'wrong' && 'bg-badsoft border-bad/50 text-badink',
                st === 'answered' && 'bg-primarysoft border-primary/50 text-primaryink',
                i === index && 'ring-2 ring-primary border-primary'
              )}
            >
              {i + 1}
              {fav && <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-warn" />}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted">
        {(mode === 'exam'
          ? [
              { label: '未答', cls: 'bg-surface2 border-line' },
              { label: '已答', cls: 'bg-primarysoft border-primary/50' },
            ]
          : [
              { label: '未做', cls: 'bg-surface2 border-line' },
              { label: '答对', cls: 'bg-oksoft border-ok/50' },
              { label: '答错', cls: 'bg-badsoft border-bad/50' },
            ]
        ).map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1">
            <span className={cx('w-3 h-3 rounded border', l.cls)} />
            {l.label}
          </span>
        ))}
      </div>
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
        <div className="text-sm text-muted py-4 text-center">当前分类/题型下没有题目，无法开始考试。</div>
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
  onRetryWrong,
  onAgain,
  onFinish,
}: {
  summary: ReviewSummaryData;
  onRetryWrong: () => void;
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
            题数间隔已自动排期：到期答对的题升级间隔并按易度自适应缩放（基础 4 → 10 → 20 → 35 → 55 → 80 题，难题更密、熟题更疏）；答错或未作答的题立即到期、回到错题本，下一组智能复习会优先再次出现。
          </div>
          <div className="flex gap-2 mt-4 flex-wrap">
            {summary.missed.length > 0 && (
              <button className="btn btn-primary btn-sm" onClick={onRetryWrong}>
                <RotateCcw className="w-3.5 h-3.5" /> {summary.wrong.length > 0 ? '只重练本轮未对' : '只重练本轮错题'}（
                {summary.missed.length}）
              </button>
            )}
            <button className={cx('btn btn-sm', summary.missed.length === 0 && 'btn-primary')} onClick={onAgain}>
              <Brain className="w-3.5 h-3.5" /> 再抽一组
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onFinish}>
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
