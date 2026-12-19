import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp,
  FileText,
  ClipboardPaste,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  Sparkles,
  Save,
  RotateCcw,
  Info,
} from 'lucide-react';
import type { Bank, ParsedQuestion, Question, QuestionType } from '@shared/types';
import { TYPE_LABEL } from '@shared/constants';
import { hasValidAnswer, stemKey } from '@shared/grade';
import { useApp } from '@/store';
import { api } from '@/api';
import { RichText } from '@/lib/rich';
import { cx, Spinner, EmptyState, Field } from '@/components/ui';
import { QuestionEditor } from './QuestionEditor';
import { ImportBankButton } from './ImportBankButton';
import { correctDisplay } from '@/features/practice/QuestionCard';

type Step = 'pick' | 'parsing' | 'preview';
type FilterKey = 'all' | 'issue' | QuestionType;

const FILTER_LABELS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'issue', label: '需校对' },
  { key: 'single', label: '单选' },
  { key: 'multi', label: '多选' },
  { key: 'judge', label: '判断' },
  { key: 'fill', label: '填空' },
];

export function ImportView({ presetBankId }: { presetBankId?: string | null }) {
  const { banks, activeBankId, settings, navigate, refreshBanks, setActiveBank, reloadActive, toast, isLocal } = useApp();

  const [step, setStep] = useState<Step>('pick');
  const [engine, setEngine] = useState<'local' | 'ai'>('local');
  const [tab, setTab] = useState<'file' | 'text'>('file');
  const [pasteText, setPasteText] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<{ cur: number; total: number; name: string } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const [parsed, setParsed] = useState<ParsedQuestion[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [showWarnings, setShowWarnings] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIdx, setEditingIdx] = useState(-1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter]);

  const [bankName, setBankName] = useState('');
  const [target, setTarget] = useState<'new' | 'append'>(presetBankId ? 'append' : 'new');
  const [appendId, setAppendId] = useState(presetBankId || '');
  const [skipDup, setSkipDup] = useState(true);
  const [targetBank, setTargetBank] = useState<Bank | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const aiReady = !!settings?.ai.enabled && !!settings?.ai.baseUrl;
  useEffect(() => {
    if (!aiReady && engine === 'ai') setEngine('local');
  }, [aiReady, engine]);

  useEffect(() => {
    if (presetBankId) {
      setTarget('append');
      setAppendId(presetBankId);
    } else if (!appendId && banks.length) {
      setAppendId(activeBankId || banks[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetBankId]);

  // 追加模式下加载目标题库，用于重复题检测
  useEffect(() => {
    let cancelled = false;
    if (target !== 'append' || !appendId) {
      setTargetBank(null);
      return;
    }
    api
      .bank(appendId)
      .then((b) => {
        if (!cancelled) setTargetBank(b);
      })
      .catch(() => {
        if (!cancelled) setTargetBank(null);
      });
    return () => {
      cancelled = true;
    };
  }, [target, appendId]);

  const finishParse = (qs: ParsedQuestion[], w: string[], srcs: string[], errs: string[], defaultName: string) => {
    setParsed(qs.map((q, i) => ({ ...q, number: i + 1 })));
    setSelectedIds(new Set());
    setWarnings(w);
    setSources(srcs);
    setErrors(errs);
    setBankName(defaultName);
    setFilter('all');
    setShowWarnings(false);
    setStep('preview');
  };

  const handleFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    setErrors([]);
    setStep('parsing');
    setProgress({ cur: 0, total: arr.length, name: arr[0].name });
    const allQ: ParsedQuestion[] = [];
    const allW: string[] = [];
    const src: string[] = [];
    const errs: string[] = [];
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i];
      setProgress({ cur: i, total: arr.length, name: f.name });
      try {
        const r = await api.parseFile(f, engine);
        allQ.push(...r.questions);
        r.warnings.forEach((w) => allW.push(`[${f.name}] ${w}`));
        if (r.engine === 'ai') allW.push(`[${f.name}] 已使用 AI 解析`);
        src.push(f.name);
      } catch (e) {
        errs.push(`${f.name}：${(e as Error).message || '解析失败'}`);
      }
    }
    setProgress(null);
    if (!allQ.length) {
      setStep('pick');
      setErrors(errs.length ? errs : ['未能从所选文件中识别出题目']);
      return;
    }
    const baseName =
      arr.length === 1 ? arr[0].name.replace(/\.[^.]+$/, '') : `${arr[0].name.replace(/\.[^.]+$/, '')}_等${arr.length}个文件`;
    finishParse(allQ, allW, src, errs, baseName);
  };

  const handlePaste = async () => {
    if (!pasteText.trim()) {
      toast('请先粘贴文本内容', 'info');
      return;
    }
    setErrors([]);
    setStep('parsing');
    setProgress({ cur: 0, total: 1, name: '粘贴文本' });
    try {
      const r = await api.parseText(pasteText, engine, '粘贴文本');
      setProgress(null);
      if (!r.questions.length) {
        setStep('pick');
        setErrors(['未能识别出题目，请检查文本是否包含题号、选项与答案（如：1. 题干… A. … 答案：B）']);
        return;
      }
      finishParse(r.questions, r.warnings, ['粘贴文本'], [], '粘贴文本题库');
    } catch (e) {
      setProgress(null);
      setStep('pick');
      setErrors([(e as Error).message || '解析失败']);
    }
  };

  const counts = useMemo(() => {
    const c: Record<QuestionType, number> = { single: 0, multi: 0, judge: 0, fill: 0 };
    parsed.forEach((q) => c[q.type]++);
    return c;
  }, [parsed]);
  const issueCount = useMemo(() => parsed.filter((q) => q.issues.length > 0).length, [parsed]);
  const validList = useMemo(() => parsed.filter((q) => hasValidAnswer(q) && q.stem.trim()), [parsed]);
  const validCount = validList.length;
  const invalidCount = parsed.length - validCount;

  /* 待入库题目：开启「跳过重复」时，去掉与目标题库重复（按题干归一化比对）以及本批次内重复的题 */
  const saveable = useMemo<Question[]>(() => {
    const targetKeys =
      target === 'append' && skipDup && targetBank ? new Set(targetBank.questions.map((x) => stemKey(x.stem))) : null;
    const seen = new Set<string>();
    const out: Question[] = [];
    for (const q of validList) {
      const k = stemKey(q.stem);
      if (targetKeys && k && targetKeys.has(k)) continue;
      if (skipDup && k) {
        if (seen.has(k)) continue;
        seen.add(k);
      }
      out.push({
        id: q.id,
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation,
        tag: q.tag,
      });
    }
    return out;
  }, [validList, target, skipDup, targetBank]);
  const dupCount = validCount - saveable.length;

  const shown = useMemo(() => {
    return parsed
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        if (filter === 'all') return true;
        if (filter === 'issue') return q.issues.length > 0;
        return q.type === filter;
      });
  }, [parsed, filter]);

  const handleEditSave = (newQ: Question) => {
    setParsed((prev) =>
      prev.map((p, i) => (i === editingIdx ? ({ ...newQ, number: p.number, issues: [] } as ParsedQuestion) : p))
    );
    setEditorOpen(false);
  };

  const handleDelete = (idx: number) => {
    const target = parsed[idx];
    setParsed((prev) => prev.filter((_, i) => i !== idx));
    if (target) {
      setSelectedIds((prev) => {
        if (!prev.has(target.id)) return prev;
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = () => {
    if (!selectedIds.size) return;
    const count = selectedIds.size;
    setParsed((prev) => prev.filter((p) => !selectedIds.has(p.id)));
    setSelectedIds(new Set());
    setEditorOpen(false);
    setEditingIdx(-1);
    toast(`已删除选中的 ${count} 道题`, 'ok');
  };

  const handleSave = async () => {
    const questions = saveable;
    if (!questions.length) {
      toast(
        parsed.length && invalidCount === 0
          ? '所有题目都与目标题库重复或本批次重复，已全部跳过；如需保留请取消「跳过重复题」'
          : '没有可保存的有效题目（需有题干和有效答案）',
        'error'
      );
      return;
    }
    const name = bankName.trim() || '导入题库';
    setSaving(true);
    try {
      if (target === 'new' || !appendId) {
        const bank = await api.createBank({ name, questions, source: sources.join('、').slice(0, 80) });
        await refreshBanks();
        setActiveBank(bank.id);
        toast(`已创建题库「${bank.name}」（${questions.length} 题）并切换为当前题库`, 'ok');
        navigate('practice');
      } else {
        const bank = await api.appendQuestions(appendId, questions);
        await refreshBanks();
        if (appendId === activeBankId) await reloadActive();
        toast(`已向「${bank.name}」追加 ${questions.length} 题`, 'ok');
        navigate('bank', appendId);
      }
    } catch (e) {
      toast((e as Error).message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Step: pick ---------- */

  if (step === 'pick') {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <button className="btn btn-sm btn-ghost -ml-1.5 text-muted" onClick={() => navigate(presetBankId ? 'bank' : 'banks', presetBankId || null)}>
            <ChevronLeft className="w-4 h-4" /> 返回
          </button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-[1.45rem] font-extrabold tracking-tight">导入文档 · 自动识别题库</h1>
            <p className="text-sm text-muted mt-0.5">
              上传 PDF / Word(.docx) / PPT(.pptx) / TXT / MD / CSV，电脑端自动切题、判断题型、提取答案与解析，校对后一键入库。
              <br className="hidden sm:block" />
              收到好友分享的 <code className="font-mono text-[0.78rem]">.quizbank.json</code> 题库包？点右侧「一键导入题库包」直接导入。
            </p>
          </div>
          <ImportBankButton className="btn btn-sm" label="一键导入题库包" />
        </div>

        <div className="card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1.5">
              <button className={cx('btn btn-sm', tab === 'file' && 'btn-primary')} onClick={() => setTab('file')}>
                <FileUp className="w-3.5 h-3.5" /> 上传文档
              </button>
              <button className={cx('btn btn-sm', tab === 'text' && 'btn-primary')} onClick={() => setTab('text')}>
                <ClipboardPaste className="w-3.5 h-3.5" /> 粘贴文本
              </button>
            </div>
            <div className="flex gap-1.5 items-center flex-wrap">
              <span className="text-xs font-semibold text-muted">解析引擎</span>
              <button className={cx('btn btn-sm', engine === 'local' && 'btn-primary')} onClick={() => setEngine('local')}>
                本地规则（离线）
              </button>
              <button
                className={cx('btn btn-sm', engine === 'ai' && 'btn-primary')}
                onClick={() => setEngine('ai')}
                disabled={!aiReady}
                title={aiReady ? '使用已配置的大模型解析文档' : '请先在电脑端「设置 → AI 解析」中启用并配置 Base URL 与模型'}
              >
                <Sparkles className="w-3.5 h-3.5" /> AI 解析{aiReady ? '' : '（未配置）'}
              </button>
            </div>
          </div>

          {engine === 'ai' && aiReady && (
            <div className="rounded-xl border border-primary/25 bg-primarysoft/70 text-primaryink px-3.5 py-2.5 text-[11px] leading-relaxed flex items-start gap-2 animate-pop">
              <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                AI 解析中{settings?.ai.model ? `（模型：${settings.ai.model}）` : ''}：结果会进入「解析结果校对」页逐题展示，可修改或删除；调用失败或超时会自动回退为本地规则解析，不会中断导入。
              </span>
            </div>
          )}

          {errors.length > 0 && (
            <div className="rounded-xl border border-bad/40 bg-badsoft text-badink px-4 py-3 text-sm space-y-1">
              {errors.map((e, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span className="break-all">{e}</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'file' ? (
            <>
              <label
                className={cx(
                  'border-2 border-dashed rounded-2xl px-6 py-10 sm:py-14 text-center cursor-pointer transition-colors block',
                  dragOver ? 'border-primary bg-primarysoft' : 'border-linestrong hover:border-primary hover:bg-surface2'
                )}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  multiple
                  accept=".pdf,.docx,.pptx,.txt,.md,.markdown,.csv"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div className="w-14 h-14 mx-auto rounded-2xl bg-primarysoft text-primary flex items-center justify-center mb-3">
                  <FileUp className="w-7 h-7" />
                </div>
                <div className="font-semibold">点击选择文件，或把文档拖到这里</div>
                <div className="text-xs text-muted mt-2 leading-relaxed">
                  支持 PDF（文字型）、Word .docx、PPT .pptx、TXT、Markdown、CSV 模板；可一次选择多个文件
                  <br />
                  旧版 .doc / .ppt 请先另存为 .docx / .pptx；扫描件图片 PDF 暂不支持
                </div>
              </label>
              <div className="rounded-xl bg-surface2 border border-line px-4 py-3 text-xs text-muted leading-relaxed">
                <div className="font-semibold text-ink mb-1 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5" /> 自动识别规则
                </div>
                识别题号（1. / 1、/ (1) / 第1题）切题 → 识别选项（A–F）→ 提取「答案：」「【答案】」或文末答案区（如 1-5 ABCDA）→ 提取「解析：」→
                自动判断 单选 / 多选 / 判断 / 填空。识别不完整的题目会标记为「需校对」，可在预览页直接编辑。
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <textarea
                className="input min-h-[220px] resize-y font-mono text-[0.85rem] leading-relaxed"
                placeholder={'把题目文本粘贴到这里，例如：\n\n1. 在 Python 中，len([1,2,3]) 的结果是？\nA. 2\nB. 3\nC. 4\nD. 报错\n答案：B\n解析：len() 返回元素个数。'}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
              <div className="flex justify-end">
                <button className="btn btn-primary" onClick={() => void handlePaste()} disabled={!pasteText.trim()}>
                  <FileText className="w-4 h-4" /> 解析文本
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ---------- Step: parsing ---------- */

  if (step === 'parsing') {
    return (
      <div className="card p-10 flex flex-col items-center justify-center gap-3 text-center">
        <Spinner className="w-7 h-7 text-primary" />
        <div className="font-semibold">
          {engine === 'ai' ? 'AI 正在解析文档…' : '正在解析文档…'}
        </div>
        {progress && (
          <div className="text-sm text-muted">
            第 {Math.min(progress.cur + 1, progress.total)} / {progress.total} 个文件 · {progress.name}
          </div>
        )}
        <div className="text-xs text-muted">PDF / Word / PPT 解析在电脑端完成，请稍候</div>
      </div>
    );
  }

  /* ---------- Step: preview ---------- */

  return (
    <div className="space-y-3.5">
      <button
        className="btn btn-sm btn-ghost -ml-1.5 text-muted"
        onClick={() => {
          setStep('pick');
          setParsed([]);
          setWarnings([]);
          setErrors([]);
        }}
      >
        <RotateCcw className="w-3.5 h-3.5" /> 重新选择文档
      </button>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-[1.45rem] font-extrabold tracking-tight">解析结果校对</h1>
          <p className="text-sm text-muted mt-0.5">
            来源：{sources.join('、')} · 共识别 {parsed.length} 题，其中 {validCount} 题可直接入库
            {issueCount > 0 && <span className="text-warnink"> · {issueCount} 题需校对</span>}
          </p>
        </div>
      </div>

      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-4 gap-2">
          {(['single', 'multi', 'judge', 'fill'] as QuestionType[]).map((t) => (
            <div key={t} className="rounded-xl bg-surface2 border border-line px-2 py-2 text-center">
              <div className="text-lg font-bold tabular-nums">{counts[t]}</div>
              <div className="text-[11px] text-muted">{TYPE_LABEL[t]}</div>
            </div>
          ))}
        </div>

        {(errors.length > 0 || warnings.length > 0) && (
          <div className="rounded-xl border border-warn/40 bg-warnsoft text-warnink text-xs overflow-hidden">
            <button className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2" onClick={() => setShowWarnings((v) => !v)}>
              <span className="font-semibold inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> {errors.length + warnings.length} 条解析提示{errors.length > 0 ? `（${errors.length} 个文件失败）` : ''}
              </span>
              <span>{showWarnings ? '收起' : '展开'}</span>
            </button>
            {showWarnings && (
              <div className="px-3.5 pb-3 space-y-1 leading-relaxed border-t border-warn/25 pt-2 max-h-44 overflow-y-auto">
                {errors.map((e, i) => (
                  <div key={`e${i}`} className="text-badink">✕ {e}</div>
                ))}
                {warnings.map((w, i) => (
                  <div key={`w${i}`}>· {w}</div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {FILTER_LABELS.map((f) => {
            const n =
              f.key === 'all' ? parsed.length : f.key === 'issue' ? issueCount : counts[f.key as QuestionType];
            return (
              <button
                key={f.key}
                className={cx('btn btn-sm', filter === f.key && 'btn-primary', f.key === 'issue' && filter !== f.key && n > 0 && '!text-warnink !border-warn/50')}
                onClick={() => setFilter(f.key)}
              >
                {f.label} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 入库设置 */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="flex-1">
            <Field label="题库名称">
              <input className="input" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="给题库起个名字" />
            </Field>
          </div>
          <div className="flex gap-1.5">
            <button className={cx('btn', target === 'new' && 'btn-primary')} onClick={() => setTarget('new')}>
              新建题库
            </button>
            <button
              className={cx('btn', target === 'append' && 'btn-primary')}
              onClick={() => setTarget('append')}
              disabled={!banks.length}
              title={!banks.length ? '暂无已有题库' : ''}
            >
              追加到已有题库
            </button>
          </div>
        </div>
        {target === 'append' && (
          <select name="append-target" className="input sm:!w-72" value={appendId} onChange={(e) => setAppendId(e.target.value)}>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}（{b.questionCount} 题）
              </option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
          <input
            type="checkbox"
            name="skip-dup"
            className="w-4 h-4 accent-[var(--primary)]"
            checked={skipDup}
            onChange={(e) => setSkipDup(e.target.checked)}
          />
          跳过重复题（按题干比对{target === 'append' ? '，含目标题库与本批次内重复' : '，含本批次内重复'}）
        </label>
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="text-xs text-muted leading-relaxed space-y-0.5">
            {invalidCount > 0 && (
              <div className="text-warnink">
                有 {invalidCount} 题缺少题干或有效答案，将被跳过；可点击题目「编辑」修正后保存。
              </div>
            )}
            {dupCount > 0 && (
              <div className="text-warnink">有 {dupCount} 题重复，将不重复入库（取消勾选「跳过重复题」可保留）。</div>
            )}
            {invalidCount === 0 && dupCount === 0 && <div>全部题目校验通过，可直接入库。</div>}
          </div>
          <button className="btn btn-primary" onClick={() => void handleSave()} disabled={saving || saveable.length === 0}>
            {saving ? <Spinner /> : <Save className="w-4 h-4" />}
            {target === 'new' ? '保存并开始刷题' : '追加到所选题库'}（{saveable.length} 题）
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="card">
          <EmptyState title="没有符合条件的题目" desc="切换上方筛选查看其他题目。" />
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[var(--primary)]"
                checked={shown.every(({ q }) => selectedIds.has(q.id))}
                onChange={(e) => {
                  if (e.target.checked) setSelectedIds(new Set(shown.map(({ q }) => q.id)));
                  else setSelectedIds(new Set());
                }}
              />
              全选当前筛选（{shown.length} 题）
            </label>
            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">已选 {selectedIds.size} 题</span>
                <button type="button" className="btn btn-sm btn-danger" onClick={handleBulkDelete}>
                  <Trash2 className="w-3.5 h-3.5" /> 删除所选
                </button>
              </div>
            )}
          </div>
          <div className="space-y-2.5">
          {shown.map(({ q, idx }) => {
            const valid = hasValidAnswer(q) && !!q.stem.trim();
            const checked = selectedIds.has(q.id);
            return (
              <div
                key={q.id}
                className={cx('card p-4', q.issues.length > 0 && '!border-warn/50', checked && 'ring-1 ring-primary/40')}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    className="mt-1.5 w-4 h-4 accent-[var(--primary)] shrink-0"
                    checked={checked}
                    onChange={() => toggleSelectId(q.id)}
                    aria-label={`选择第 ${idx + 1} 题`}
                  />
                  <span className="w-7 h-7 rounded-lg bg-primarysoft text-primaryink flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                      <span className="chip bg-primarysoft text-primaryink">题型：{TYPE_LABEL[q.type]}</span>
                      <span className="chip bg-surface2 border border-line text-muted">知识点：{q.tag || '未分类'}</span>
                      {q.issues.map((iss, k) => (
                        <span key={k} className="chip bg-warnsoft text-warnink inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> {iss.message}
                        </span>
                      ))}
                      {valid && q.issues.length === 0 && (
                        <span className="chip bg-oksoft text-okink inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> 通过
                        </span>
                      )}
                    </div>
                    <div className="text-[0.95rem] font-medium leading-relaxed">
                      <RichText text={q.stem || '（缺少题干）'} />
                    </div>
                    {q.type !== 'fill' && q.options.length > 0 && (
                      <div className="mt-2 text-xs text-muted leading-relaxed space-y-0.5">
                        {q.options.map((opt, i) => (
                          <div key={i} className="flex gap-1.5">
                            <span className="font-mono shrink-0">{String.fromCharCode(65 + i)}.</span>
                            <span className="break-words">
                              <RichText text={opt} inline />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="mt-2 text-xs">
                      <span className="text-muted">正确答案：</span>
                      <span className="text-okink font-medium break-words">{correctDisplay(q)}</span>
                    </div>
                    {q.explanation && (
                      <div className="mt-1 text-xs text-muted line-clamp-2 leading-relaxed">
                        解析：<RichText text={q.explanation} inline />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                    <button
                      className="btn btn-sm !px-2"
                      title="编辑题目"
                      onClick={() => {
                        setEditingIdx(idx);
                        setEditorOpen(true);
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">编辑</span>
                    </button>
                    <button className="btn btn-sm btn-danger !px-2" title="删除题目" onClick={() => handleDelete(idx)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </>
      )}

      <QuestionEditor
        open={editorOpen}
        initial={editingIdx >= 0 ? parsed[editingIdx] : null}
        existingTags={[...new Set(parsed.map((q) => q.tag).filter(Boolean))]}
        onClose={() => setEditorOpen(false)}
        onSave={handleEditSave}
      />
    </div>
  );
}
