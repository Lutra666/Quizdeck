import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Check } from 'lucide-react';
import type { Question, QuestionType, ParsedQuestion } from '@shared/types';
import { LETTERS, TYPE_LABEL } from '@shared/constants';
import { newId } from '@shared/grade';
import { Modal, Field, cx } from '@/components/ui';

const TYPES: QuestionType[] = ['single', 'multi', 'judge', 'fill'];

export function QuestionEditor({
  open,
  initial,
  defaultTag,
  existingTags,
  title,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: (Question | ParsedQuestion) | null;
  defaultTag?: string;
  existingTags?: string[];
  title?: string;
  onClose: () => void;
  onSave: (q: Question) => void | Promise<void>;
}) {
  const [type, setType] = useState<QuestionType>('single');
  const [stem, setStem] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [singleAns, setSingleAns] = useState<number | null>(null);
  const [multiAns, setMultiAns] = useState<number[]>([]);
  const [judgeAns, setJudgeAns] = useState<number | null>(null);
  const [fillAns, setFillAns] = useState('');
  const [explanation, setExplanation] = useState('');
  const [tag, setTag] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const q = initial as Question | null;
    setType(q?.type ?? 'single');
    setStem(q?.stem ?? '');
    if (q && (q.type === 'single' || q.type === 'multi')) {
      const opts = q.options.slice(0, 6);
      while (opts.length < Math.max(2, Math.min(4, opts.length + 1))) opts.push('');
      setOptions(opts.length >= 2 ? opts : ['', '', '', '']);
    } else {
      setOptions(['', '', '', '']);
    }
    setSingleAns(q?.type === 'single' ? (q.answer as number) : null);
    setMultiAns(q?.type === 'multi' && Array.isArray(q.answer) ? (q.answer as number[]) : []);
    setJudgeAns(q?.type === 'judge' ? (q.answer as number) : null);
    setFillAns(q?.type === 'fill' && Array.isArray(q.answer) ? (q.answer as string[]).join(' | ') : '');
    setExplanation(q?.explanation ?? '');
    setTag(q?.tag ?? defaultTag ?? '');
    setError('');
    setSaving(false);
  }, [open, initial, defaultTag]);

  const visibleOptions = useMemo(() => {
    const last = options.reduce((acc, o, i) => (o.trim() !== '' ? i : acc), -1);
    return options.slice(0, Math.max(2, last + 1));
  }, [options]);

  const setOption = (i: number, v: string) => {
    setOptions((prev) => {
      const next = prev.slice();
      next[i] = v;
      return next;
    });
  };

  const addOption = () => {
    if (options.length >= 6) return;
    setOptions((prev) => [...prev, '']);
  };

  const removeOption = (i: number) => {
    if (visibleOptions.length <= 2) return;
    setOptions((prev) => {
      const next = prev.filter((_, idx) => idx !== i);
      return next;
    });
    setSingleAns((a) => (a === null ? null : a === i ? null : a > i ? a - 1 : a));
    setMultiAns((arr) => arr.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)));
  };

  const toggleMulti = (i: number) => {
    setMultiAns((arr) => (arr.includes(i) ? arr.filter((x) => x !== i) : [...arr, i].sort((a, b) => a - b)));
  };

  const handleSave = async () => {
    setError('');
    const s = stem.trim();
    if (!s) {
      setError('请填写题干');
      return;
    }
    let finalOptions: string[] = [];
    let answer: Question['answer'] = null;
    if (type === 'judge') {
      finalOptions = ['正确', '错误'];
      if (judgeAns === null) {
        setError('请选择判断题的正确答案');
        return;
      }
      answer = judgeAns;
    } else if (type === 'fill') {
      const keys = fillAns
        .split(/[|｜]/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!keys.length) {
        setError('请填写至少一个可接受答案（多个答案用 | 分隔）');
        return;
      }
      answer = keys;
    } else {
      finalOptions = visibleOptions.map((o) => o.trim());
      if (finalOptions.length < 2) {
        setError('至少需要 2 个选项');
        return;
      }
      if (finalOptions.some((o) => !o)) {
        setError('选项内容不能为空（如有空选项请先删除）');
        return;
      }
      if (type === 'single') {
        if (singleAns === null || singleAns >= finalOptions.length) {
          setError('请为单选题指定正确答案');
          return;
        }
        answer = singleAns;
      } else {
        const valid = multiAns.filter((i) => i < finalOptions.length);
        if (!valid.length) {
          setError('请为多选题勾选至少一个正确答案');
          return;
        }
        answer = valid.slice().sort((a, b) => a - b);
      }
    }
    const q: Question = {
      id: initial?.id || newId('q'),
      type,
      stem: s,
      options: finalOptions,
      answer,
      explanation: explanation.trim(),
      tag: tag.trim() || '未分类',
    };
    setSaving(true);
    try {
      await onSave(q);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title || (initial ? '编辑题目' : '新增题目')}
      subtitle="题干 / 选项 / 解析支持 ``` 代码块、`行内代码`、**加粗**"
      maxWidth={680}
      dismissible={!saving}
      footer={
        <>
          {error && <div className="text-xs text-bad mr-auto self-center">{error}</div>}
          <button className="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" onClick={() => void handleSave()} disabled={saving}>
            {saving ? '保存中…' : '保存题目'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="text-xs font-semibold text-muted mb-1.5">题型</div>
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <button key={t} className={cx('btn btn-sm', type === t && 'btn-primary')} onClick={() => setType(t)}>
                {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>

        <Field label="题干">
          <textarea
            className="input min-h-[76px] resize-y leading-relaxed"
            value={stem}
            onChange={(e) => setStem(e.target.value)}
            placeholder="输入题目内容…"
          />
        </Field>

        {type === 'judge' ? (
          <div>
            <div className="text-xs font-semibold text-muted mb-1.5">正确答案</div>
            <div className="flex gap-2">
              {['正确', '错误'].map((label, i) => (
                <button
                  key={label}
                  className={cx(
                    'btn flex-1',
                    judgeAns === i && '!border-ok !bg-oksoft !text-okink'
                  )}
                  onClick={() => setJudgeAns(i)}
                >
                  {LETTERS[i]}. {label}
                </button>
              ))}
            </div>
          </div>
        ) : type === 'fill' ? (
          <Field label="可接受答案" hint="多个可接受答案用 | 分隔，判分时忽略大小写、全半角与首尾空格">
            <input
              className="input font-mono"
              value={fillAns}
              onChange={(e) => setFillAns(e.target.value)}
              placeholder="例如：len() | len"
            />
          </Field>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-xs font-semibold text-muted">
                选项（{type === 'single' ? '点击左侧圆点设为正确答案' : '勾选全部正确答案'}）
              </div>
              <button className="btn btn-sm" onClick={addOption} disabled={options.length >= 6}>
                <Plus className="w-3.5 h-3.5" /> 添加选项
              </button>
            </div>
            <div className="space-y-2">
              {visibleOptions.map((opt, i) => {
                const isAns = type === 'single' ? singleAns === i : multiAns.includes(i);
                return (
                  <div key={i} className="flex items-center gap-2">
                    <button
                      type="button"
                      className={cx(
                        'w-7 h-7 rounded-lg border flex items-center justify-center text-xs font-bold shrink-0 transition-colors',
                        isAns ? 'bg-ok border-ok text-white' : 'bg-surface2 border-line text-muted hover:border-primary'
                      )}
                      onClick={() => (type === 'single' ? setSingleAns(i) : toggleMulti(i))}
                      title="设为正确答案"
                    >
                      {isAns ? <Check className="w-3.5 h-3.5" /> : LETTERS[i]}
                    </button>
                    <input
                      className="input"
                      value={opt}
                      onChange={(e) => setOption(i, e.target.value)}
                      placeholder={`选项 ${LETTERS[i]} 内容`}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm !px-2 text-muted shrink-0"
                      onClick={() => removeOption(i)}
                      disabled={visibleOptions.length <= 2}
                      title="删除选项"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <Field label="解析（可选）">
          <textarea
            className="input min-h-[64px] resize-y leading-relaxed"
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="答案解析…"
          />
        </Field>

        <Field label="分类标签">
          <input
            className="input"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="例如：Python基础"
            list="quizdeck-tags"
          />
          <datalist id="quizdeck-tags">
            {(existingTags || []).map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
      </div>
    </Modal>
  );
}
