import React, { useState } from 'react';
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
} from 'lucide-react';
import type { BankMeta } from '@shared/types';
import { useApp } from '@/store';
import { api } from '@/api';
import { formatRelative, downloadText, downloadJSON } from '@/lib/format';
import { questionsToCSV } from '@shared/csv';
import { Modal, EmptyState, Field, cx, Spinner } from '@/components/ui';
import { ResetProgressModal } from './ResetProgressModal';

export function BanksView() {
  const { banks, activeBankId, setActiveBank, navigate, refreshBanks, confirm, toast, isLocal } = useApp();
  const [renameTarget, setRenameTarget] = useState<BankMeta | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [resetTarget, setResetTarget] = useState<BankMeta | null>(null);
  const [busyId, setBusyId] = useState('');
  const [creating, setCreating] = useState(false);

  const openRename = (b: BankMeta) => {
    setRenameTarget(b);
    setRenameVal(b.name);
  };

  const doRename = async () => {
    if (!renameTarget) return;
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
        <div className="flex gap-2">
          {isLocal && (
            <button className="btn" onClick={() => void createEmpty()} disabled={creating}>
              {creating ? <Spinner /> : <Plus className="w-4 h-4" />} 新建空题库
            </button>
          )}
          <button className="btn btn-primary" onClick={() => navigate('import')}>
            <FileUp className="w-4 h-4" /> 导入文档
          </button>
        </div>
      </div>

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
      ) : (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {banks.map((b) => {
            const active = b.id === activeBankId;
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
                    <button
                      className="block w-full text-left font-semibold hover:text-primary transition-colors truncate"
                      onClick={() => navigate('bank', b.id)}
                      title={b.name}
                    >
                      {b.name}
                    </button>
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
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
    </div>
  );
}
