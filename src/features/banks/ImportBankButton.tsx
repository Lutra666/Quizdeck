import React, { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import type { Bank } from '@shared/types';
import { parseBankSharePackage } from '@shared/share';
import { useApp } from '@/store';
import { api } from '@/api';
import { Spinner } from '@/components/ui';

/** 一键导入好友分享的题库包（.quizbank.json）：选择文件 → 校验 → 创建为新题库并设为当前 */
export function ImportBankButton({
  className,
  label = '导入题库包',
  onImported,
}: {
  className?: string;
  label?: string;
  onImported?: (bank: Bank) => void;
}) {
  const { refreshBanks, setActiveBank, navigate, toast } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error('文件不是有效的 JSON，请选择由「分享」生成的 .quizbank.json 文件');
      }
      const parsed = parseBankSharePackage(raw);
      if (!parsed.ok) throw new Error(parsed.error);
      const { bank } = await api.importBankPackage(raw);
      await refreshBanks();
      setActiveBank(bank.id);
      toast(`已导入题库「${bank.name}」（${bank.questions.length} 题），已设为当前题库`, 'ok');
      onImported?.(bank);
      navigate('practice');
    } catch (e) {
      toast((e as Error).message || '导入失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={className || 'btn'} onClick={() => inputRef.current?.click()} disabled={busy}>
        {busy ? <Spinner className="w-4 h-4" /> : <FileUp className="w-4 h-4" />} {label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,.quizbank,application/json"
        className="hidden"
        aria-label="选择题库分享文件"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleFile(f);
        }}
      />
    </>
  );
}
