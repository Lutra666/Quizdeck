import React, { useMemo, useState } from 'react';
import {
  FileUp,
  Plus,
  FolderOpen,
  CheckCircle2,
  Pencil,
  Trash2,
  Download,
  Layers,
  Clock,
  Database,
  RotateCcw,
  Search,
  Pin,
  Share2,
} from 'lucide-react';
import type { BankMeta, Question } from '@shared/types';
import { useApp } from '@/store';
import { api } from '@/api';
import { formatRelative, downloadText, downloadJSON } from '@/lib/format';
import { questionsToCSV } from '@shared/csv';
import { Modal, EmptyState, Field, cx, Spinner } from '@/components/ui';
import { ResetProgressModal } from './ResetProgressModal';
import { QuestionEditor } from './QuestionEditor';
import { ImportBankButton } from './ImportBankButton';
import { safeShareFilename, shareBankToFile } from './shareBank';

type BankSort = 'default' | 'updated' | 'count' | 'accuracy';
const SORT_KEY = 'quizdeck_bank_sort_v1';
const PINS_KEY = 'quizdeck_bank_pins_v1';

function loadPins(): string[] {
  try {
    const raw = localStorage.getItem(PINS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function loadSort(): BankSort {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return v === 'updated' || v === 'count' || v === 'accuracy' ? v : 'default';
  } catch {
    return 'default';
  }
}

export function BanksView() {
  const { banks, activeBankId, setActiveBank, navigate, refreshBanks, reloadActive, confirm, toast, isLocal } = useApp();
  const [renameTarget, setRenameTarget] = useState<BankMeta | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [resetTarget, setResetTarget] = useState<BankMeta | null>(null);
  const [busyId, setBusyId] = useState('');
  const [sharingId, setSharingId] = useState('');
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<BankSort>(loadSort);
  const [pins, setPins] = useState<string[]>(loadPins);
  const [manualPickOpen, setManualPickOpen] = useState(false);
  const [manualTarget, setManualTarget] = useState('');
  const [manualEditorOpen, setManualEditorOpen] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);

  const changeSort = (v: BankSort) => {
    setSort(v);
    try {
      localStorage.setItem(SORT_KEY, v);
    } catch {
      /* ignore */
    }
  };

  const togglePin = (id: string) => {
    setPins((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem(PINS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const visibleBanks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = banks.filter((b) => {
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        (b.source || '').toLowerCase().includes(q) ||
        b.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    const pinIndex = new Map(pins.map((id, i) => [id, i]));
    return filtered.slice().sort((a, b) => {
      const pa = pinIndex.has(a.id) ? 0 : 1;
      const pb = pinIndex.has(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (pa === 0 && pb === 0) return (pinIndex.get(a.id) ?? 0) - (pinIndex.get(b.id) ?? 0);
      if (sort === 'updated') return b.updatedAt - a.updatedAt;
      if (sort === 'count') return b.questionCount - a.questionCount || b.updatedAt - a.updatedAt;
      if (sort === 'accuracy') {
        const ha = a.answeredCount > 0 ? 1 : 0;
        const hb = b.answeredCount > 0 ? 1 : 0;
        return hb - ha || b.accuracy - a.accuracy || b.answeredCount - a.answeredCount;
      }
      return 0;
    });
  }, [banks, query, sort, pins]);

  const openManualAdd = () => {
    const preset = banks.find((b) => b.id === activeBankId)?.id || banks[0]?.id || '';
    if (!preset) {
      toast('请先新建或导入一个题库，再手动添加题目', 'info');
      return;
    }
    setManualTarget(preset);
    setManualPickOpen(true);
  };

  const saveManualQuestion = async (q: Question) => {
    if (!manualTarget) return;
    setManualSaving(true);
    try {
      await api.appendQuestions(manualTarget, [q]);
      await refreshBanks();
      if (manualTarget === activeBankId) await reloadActive();
      const name = banks.find((b) => b.id === manualTarget)?.name || '题库';
      toast(`题目已添加到「${name}」`, 'ok');
      setManualEditorOpen(false);
    } catch (e) {
      toast((e as Error).message || '保存失败', 'error');
    } finally {
      setManualSaving(false);
    }
  };

  const openRename = (b: BankMeta) => {
    setRenameTarget(b);
    setRenameVal(b.name);
  };

  const doRename = async () => {    if (!renameTarget) return;
    const name = renameVal.trim();
    if (!name) {
      toast('题库名称不能为空', 'error');
      return;
    }
    try {
      await api.updateBank(renameTarget.id, { name });
      setRenameTarget(null);
      await refreshBanks();
      toast('已重命名', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const doShare = async (b: BankMeta) => {
    setSharingId(b.id);
    try {
      const how = await shareBankToFile(b);
      if (how === 'shared') {
        toast('已调起系统分享：把题库文件发给好友即可', 'ok');
      } else if (how === 'downloaded') {
        toast(`已生成分享文件「${safeShareFilename(b.name)}」，发给好友后在「导入题库包」一键导入`, 'ok');
      }
    } catch (e) {
      toast((e as Error).message || '分享失败', 'error');
    } finally {
      setSharingId('');
    }
  };

  const doDelete = async (b: BankMeta) => {
    const ok = await confirm({
      title: `删除题库「${b.name}」？`,
      message: '该题库的题目和做题记录将被永久删除，无法恢复。',
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteBank(b.id);
      await refreshBanks();
      toast('题库已删除', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const exportCsv = async (b: BankMeta) => {
    setBusyId(b.id);
    try {
      const full = await api.bank(b.id);
      downloadText(`${b.name}.csv`, questionsToCSV(full.questions));
      toast('已导出 CSV', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const exportJson = async (b: BankMeta) => {
    setBusyId(b.id);
    try {
      const full = await api.bank(b.id);
      downloadJSON(`${b.name}.json`, full);
      toast('已导出题库 JSON', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const createEmpty = async () => {
    setCreating(true);
    try {
      const bank = await api.createBank({ name: '新建题库', questions: [] });
      await refreshBanks();
      navigate('bank', bank.id);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[1.45rem] font-extrabold tracking-tight">题库</h1>
          <p className="text-sm text-muted mt-0.5">
            {isLocal
              ? '导入 PDF / Word / PPT / TXT / CSV 自动识别题目，或管理已有题库；点击「设为当前」切换刷题题库。'
              : '查看电脑端题库并切换当前题库；也可以上传文档交给电脑端解析入库。'}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {isLocal && (
            <>
              <button className="btn" onClick={openManualAdd} disabled={creating}>
                <Pencil className="w-4 h-4" /> 手动添加
              </button>
              <button className="btn" onClick={() => void createEmpty()} disabled={creating}>
                {creating ? <Spinner /> : <Plus className="w-4 h-4" />} 新建空题库
              </button>
            </>
          )}
          <ImportBankButton className="btn" />
          <button className="btn btn-primary" onClick={() => navigate('import')}>
            <FileUp className="w-4 h-4" /> 导入文档
          </button>
        </div>
      </div>

      {banks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="input !pl-9 !py-2"
              name="bank-search"
              aria-label="搜索题库"
              placeholder="搜索题库名称 / 来源 / 分类…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            className="input !w-auto !py-2 text-sm"
            name="bank-sort"
            aria-label="题库排序"
            value={sort}
            onChange={(e) => changeSort(e.target.value as BankSort)}
          >
            <option value="default">排序：默认</option>
            <option value="updated">最近更新</option>
            <option value="count">题目最多</option>
            <option value="accuracy">正确率最高</option>
          </select>
        </div>
      )}

      {banks.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Database className="w-6 h-6" />}
            title="还没有题库"
            desc="导入一份 PDF / Word / PPT 文档，自动识别题目生成题库。"
            action={
              <button className="btn btn-primary btn-sm" onClick={() => navigate('import')}>
                <FileUp className="w-4 h-4" /> 导入文档
              </button>
            }
          />
        </div>
      ) : visibleBanks.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title="没有匹配的题库"
            desc={`没有找到与「${query.trim()}」相关的题库，试试其他关键词。`}
            action={
              <button className="btn btn-sm" onClick={() => setQuery('')}>
                清空搜索
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {visibleBanks.map((b) => {
            const active = b.id === activeBankId;
            const pinned = pins.includes(b.id);
            const pctDone = b.questionCount ? Math.min(100, Math.round((b.answeredCount / b.questionCount) * 100)) : 0;
            return (
              <div
                key={b.id}
                className={cx(
                  'card card-hover p-4 flex flex-col gap-3 min-w-0',
                  active && '!border-primary/60 ring-1 ring-primary/25'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-1.5">
                      <button
                        className="flex-1 min-w-0 block text-left font-semibold hover:text-primary transition-colors truncate"
                        onClick={() => navigate('bank', b.id)}
                        title={b.name}
                      >
                        {b.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePin(b.id)}
                        aria-label={pinned ? `取消置顶「${b.name}」` : `置顶「${b.name}」`}
                        aria-pressed={pinned}
                        title={pinned ? '取消置顶' : '置顶题库'}
                        className={cx(
                          'shrink-0 -mt-0.5 -mr-1 p-1 rounded-md transition-colors cursor-pointer',
                          pinned ? 'text-primary bg-primarysoft' : 'text-muted hover:text-ink hover:bg-surface2'
                        )}
                      >
                        <Pin className={cx('w-3.5 h-3.5', pinned && 'fill-current')} />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                      {pinned && <span className="chip bg-primarysoft text-primaryink">置顶</span>}
                      {b.builtin && <span className="chip bg-primarysoft text-primaryink">内置</span>}
                      {active && (
                        <span className="chip bg-oksoft text-okink inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> 当前
                        </span>
                      )}
                      <span className="text-[11px] text-muted inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatRelative(b.updatedAt)}
                      </span>
                    </div>
                    {b.source && <div className="text-[11px] text-muted mt-1 truncate">来源：{b.source}</div>}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-2xl font-extrabold leading-none tabular-nums">{b.questionCount}</div>
                    <div className="text-[11px] text-muted">题目</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-muted mb-1">
                    <span>
                      已做 {b.answeredCount} / {b.questionCount}
                    </span>
                    <span>正确率 {b.accuracy}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface2 border border-line overflow-hidden">
                    <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pctDone}%` }} />
                  </div>
                </div>

                {b.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {b.tags.slice(0, 5).map((t) => (
                      <span key={t} className="chip bg-surface2 border border-line text-muted font-normal">
                        {t}
                      </span>
                    ))}
                    {b.tags.length > 5 && (
                      <span className="chip bg-surface2 border border-line text-muted font-normal">+{b.tags.length - 5}</span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 pt-2.5 mt-auto border-t border-line">
                  <button className="btn btn-sm" onClick={() => navigate('bank', b.id)}>
                    <FolderOpen className="w-3.5 h-3.5" /> 查看题目
                  </button>
                  {!active && (
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setActiveBank(b.id);
                        toast(`已切换到「${b.name}」`, 'ok');
                      }}
                    >
                      <Layers className="w-3.5 h-3.5" /> 设为当前
                    </button>
                  )}
                  <button
                    className="btn btn-sm"
                    onClick={() => void doShare(b)}
                    disabled={sharingId === b.id}
                    title="生成单题库分享文件（不含做题记录），发给好友后可一键导入"
                  >
                    {sharingId === b.id ? <Spinner className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />} 分享
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => setResetTarget(b)}
                    title="重置当前错题或清空全部做题进度"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 重置
                  </button>
                  {isLocal && (
                    <>
                      <button className="btn btn-sm" onClick={() => openRename(b)}>
                        <Pencil className="w-3.5 h-3.5" /> 重命名
                      </button>
                      <button className="btn btn-sm" onClick={() => void exportCsv(b)} disabled={busyId === b.id}>
                        <Download className="w-3.5 h-3.5" /> CSV
                      </button>
                      <button className="btn btn-sm" onClick={() => void exportJson(b)} disabled={busyId === b.id}>
                        <Download className="w-3.5 h-3.5" /> JSON
                      </button>
                      {!b.builtin && (
                        <button className="btn btn-sm btn-danger" onClick={() => void doDelete(b)}>
                          <Trash2 className="w-3.5 h-3.5" /> 删除
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={!!renameTarget}
        onClose={() => setRenameTarget(null)}
        title="重命名题库"
        maxWidth={420}
        footer={
          <>
            <button className="btn" onClick={() => setRenameTarget(null)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={() => void doRename()}>
              保存
            </button>
          </>
        }
      >
        <Field label="题库名称">
          <input
            className="input"
            value={renameVal}
            autoFocus
            onChange={(e) => setRenameVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void doRename();
            }}
          />
        </Field>
      </Modal>

      <ResetProgressModal bank={resetTarget} onClose={() => setResetTarget(null)} />

      <Modal
        open={manualPickOpen}
        onClose={() => setManualPickOpen(false)}
        title="手动添加题目"
        maxWidth={420}
        footer={
          <>
            <button className="btn" onClick={() => setManualPickOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!manualTarget}
              onClick={() => {
                setManualPickOpen(false);
                setManualEditorOpen(true);
              }}
            >
              下一步：填写题目
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-muted leading-relaxed">
            选择要添加到的题库；如果还没有合适的题库，可先用「新建空题库」创建，或直接导入文档自动识别。
          </p>
          <Field label="目标题库">
            <select className="input" value={manualTarget} onChange={(e) => setManualTarget(e.target.value)}>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}（{b.questionCount} 题）
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Modal>

      <QuestionEditor
        open={manualEditorOpen}
        initial={null}
        title={manualTarget ? `手动添加题目 → ${banks.find((b) => b.id === manualTarget)?.name || ''}` : '手动添加题目'}
        onClose={() => {
          if (!manualSaving) setManualEditorOpen(false);
        }}
        onSave={saveManualQuestion}
      />
    </div>
  );
}
