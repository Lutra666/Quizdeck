import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Plus, Pencil, Trash2, FileUp, Layers, Search, CheckCircle2, Download, RotateCcw, Share2 } from 'lucide-react';
import type { Bank, ParsedQuestion, Question, QuestionType } from '@shared/types';
import { TYPE_LABEL } from '@shared/constants';
import { questionsToAnkiCSV } from '@shared/csv';
import { isCurrentWrong } from '@shared/mastery';
import { useApp } from '@/store';
import { api } from '@/api';
import { RichText } from '@/lib/rich';
import { formatRelative, downloadText } from '@/lib/format';
import { EmptyState, Spinner, cx } from '@/components/ui';
import { QuestionEditor } from './QuestionEditor';
import { ResetProgressModal } from './ResetProgressModal';
import { safeShareFilename, shareBankToFile } from './shareBank';
import { correctDisplay } from '@/features/practice/QuestionCard';

const TYPE_FILTERS: { value: 'all' | QuestionType; label: string }[] = [
  { value: 'all', label: '全部题型' },
  { value: 'single', label: '单选' },
  { value: 'multi', label: '多选' },
  { value: 'judge', label: '判断' },
  { value: 'fill', label: '填空' },
];

export function BankDetail({ id }: { id: string }) {
  const app = useApp();
  const { navigate, activeBankId, setActiveBank, refreshBanks, reloadActive, confirm, toast, isLocal, bank: storeBank } = app;
  const [detail, setDetail] = useState<Bank | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Question | ParsedQuestion | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);

  const storeVersion = activeBankId === id && storeBank ? `${storeBank.updatedAt}:${storeBank.questions.length}` : '';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .bank(id)
      .then((b) => {
        if (!cancelled) setDetail(b);
      })
      .catch((e) => {
        if (!cancelled) {
          setDetail(null);
          toast((e as Error).message || '加载题库失败', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, storeVersion]);

  const tags = useMemo(() => [...new Set((detail?.questions ?? []).map((q) => q.tag).filter(Boolean))], [detail]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (detail?.questions ?? []).filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (tagFilter !== 'ALL' && item.tag !== tagFilter) return false;
      if (!q) return true;
      return (
        item.stem.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.options.some((o) => o.toLowerCase().includes(q)) ||
        item.explanation.toLowerCase().includes(q)
      );
    });
  }, [detail, query, typeFilter, tagFilter]);

  const persistQuestions = async (questions: Question[]) => {
    const updated = await api.updateBank(id, { questions });
    setDetail(updated);
    await refreshBanks();
    if (id === activeBankId) await reloadActive();
  };

  const handleSave = async (q: Question) => {
    if (!detail) return;
    const exists = detail.questions.some((x) => x.id === q.id);
    const next = exists ? detail.questions.map((x) => (x.id === q.id ? q : x)) : [...detail.questions, q];
    await persistQuestions(next);
    setEditorOpen(false);
    setEditing(null);
    toast(exists ? '题目已更新' : '题目已添加', 'ok');
  };

  const doShare = async () => {
    if (!detail) return;
    setSharing(true);
    try {
      const how = await shareBankToFile(detail);
      if (how === 'shared') {
        toast('已调起系统分享：把题库文件发给好友即可', 'ok');
      } else if (how === 'downloaded') {
        toast(`已生成分享文件「${safeShareFilename(detail.name)}」，发给好友后在「导入题库包」一键导入`, 'ok');
      }
    } catch (e) {
      toast((e as Error).message || '分享失败', 'error');
    } finally {
      setSharing(false);
    }
  };

  const exportAnki = async () => {
    if (!detail) return;
    try {
      const prog = await api.progress(detail.id);
      const wrong = detail.questions.filter((q) => isCurrentWrong(prog.records[q.id]));
      if (!wrong.length) {
        toast('当前题库暂无错题，先去做题吧', 'info');
        return;
      }
      downloadText(`错题_Anki_${detail.name}.csv`, questionsToAnkiCSV(wrong));
      toast(`已导出 ${wrong.length} 道错题（Anki 卡片 CSV）`, 'ok');
    } catch (e) {
      toast((e as Error).message || '导出失败', 'error');
    }
  };

  const handleDelete = async (q: Question) => {
    if (!detail) return;
    const ok = await confirm({
      title: '删除这道题？',
      message: '删除后无法恢复（已有的做题记录不受影响）。',
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await persistQuestions(detail.questions.filter((x) => x.id !== q.id));
      toast('题目已删除', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="card p-10 flex items-center justify-center gap-2 text-muted text-sm">
        <Spinner /> 正在加载题库…
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="card">
        <EmptyState
          title="题库不存在"
          desc="它可能已被删除。"
          action={
            <button className="btn btn-primary btn-sm" onClick={() => navigate('banks')}>
              返回题库列表
            </button>
          }
        />
      </div>
    );
  }

  const active = activeBankId === detail.id;
  const shown = filtered.slice(0, 200);

  return (
    <div className="space-y-3.5">
      <button className="btn btn-sm btn-ghost -ml-1.5 text-muted" onClick={() => navigate('banks')}>
        <ChevronLeft className="w-4 h-4" /> 返回题库
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-[1.45rem] font-extrabold break-all tracking-tight">{detail.name}</h1>
            {detail.builtin && <span className="chip bg-primarysoft text-primaryink">内置</span>}
            {active && (
              <span className="chip bg-oksoft text-okink inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> 当前题库
              </span>
            )}
          </div>
          <div className="text-xs text-muted mt-1 flex flex-wrap gap-x-3 gap-y-1">
            <span>共 {detail.questions.length} 题 · {tags.length} 个分类</span>
            {detail.source && <span>来源：{detail.source}</span>}
            <span>更新于 {formatRelative(detail.updatedAt)}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {!active && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                setActiveBank(detail.id);
                toast(`已切换到「${detail.name}」`, 'ok');
              }}
            >
              <Layers className="w-3.5 h-3.5" /> 设为当前
            </button>
          )}
          {isLocal && (
            <button
              className="btn btn-sm"
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" /> 新增题目
            </button>
          )}
          <button className="btn btn-sm" onClick={() => navigate('import', detail.id)}>
            <FileUp className="w-3.5 h-3.5" /> 导入追加
          </button>
          <button
            className="btn btn-sm"
            onClick={() => void doShare()}
            disabled={sharing}
            title="生成单题库分享文件（不含做题记录），发给好友后可一键导入"
          >
            <Share2 className="w-3.5 h-3.5" /> 分享题库
          </button>
          <button className="btn btn-sm" onClick={() => setResetOpen(true)} title="重置当前错题或清空全部做题进度">
            <RotateCcw className="w-3.5 h-3.5" /> 重置进度
          </button>
          <button className="btn btn-sm" onClick={() => void exportAnki()} title="把该题库的错题导出为 Anki 卡片 CSV（正面问题 / 背面答案与解析 / 分类标签）">
            <Download className="w-3.5 h-3.5" /> 导出错题 Anki
          </button>
        </div>
      </div>

      <div className="card p-3.5 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="input !pl-9 !py-2"
            name="question-search"
            placeholder="搜索题干 / 选项 / 解析…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select name="type-filter" className="input !w-auto !py-2 text-sm" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | QuestionType)}>
          {TYPE_FILTERS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select className="input !w-auto !py-2 text-sm" name="tag-filter" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
          <option value="ALL">全部分类</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted ml-auto">筛选出 {filtered.length} 题</span>
      </div>

      {shown.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title={detail.questions.length === 0 ? '题库中还没有题目' : '没有符合条件的题目'}
            desc={detail.questions.length === 0 ? '点击右上角「新增题目」或「导入追加」添加题目。' : '试试清空搜索关键词或切换筛选条件。'}
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          {shown.map((item) => {
            const realIdx = detail.questions.indexOf(item);
            return (
              <div key={item.id} className="card p-4">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-primarysoft text-primaryink flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                    {realIdx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                      <span className="chip bg-primarysoft text-primaryink">题型：{TYPE_LABEL[item.type]}</span>
                      <span className="chip bg-surface2 border border-line text-muted">知识点：{item.tag || '未分类'}</span>
                    </div>
                    <div className="text-[0.95rem] font-medium leading-relaxed">
                      <RichText text={item.stem} />
                    </div>
                    {item.type !== 'fill' && item.options.length > 0 && (
                      <div className="mt-2 text-xs text-muted leading-relaxed space-y-0.5">
                        {item.options.map((opt, i) => (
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
                      <span className="text-okink font-medium break-words">{correctDisplay(item)}</span>
                    </div>
                    {item.explanation && (
                      <div className="mt-1 text-xs text-muted line-clamp-2 leading-relaxed">
                        解析：<RichText text={item.explanation} inline />
                      </div>
                    )}
                  </div>
                  {isLocal && (
                    <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                      <button
                        className="btn btn-sm !px-2"
                        title="编辑题目"
                        onClick={() => {
                          setEditing(item);
                          setEditorOpen(true);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">编辑</span>
                      </button>
                      <button
                        className="btn btn-sm btn-danger !px-2"
                        title="删除题目"
                        disabled={busy}
                        onClick={() => void handleDelete(item)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {filtered.length > shown.length && (
            <div className="text-center text-xs text-muted py-3">
              仅显示前 {shown.length} 题（共筛选出 {filtered.length} 题），可使用搜索缩小范围。
            </div>
          )}
        </div>
      )}

      <QuestionEditor
        open={editorOpen}
        initial={editing}
        defaultTag={tagFilter !== 'ALL' ? tagFilter : detail.questions[detail.questions.length - 1]?.tag || '未分类'}
        existingTags={tags}
        onClose={() => {
          setEditorOpen(false);
          setEditing(null);
        }}
        onSave={handleSave}
      />

      <ResetProgressModal
        bank={resetOpen ? { id: detail.id, name: detail.name } : null}
        onClose={() => setResetOpen(false)}
      />
    </div>
  );
}
