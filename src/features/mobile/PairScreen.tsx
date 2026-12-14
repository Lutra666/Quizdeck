import React, { useState } from 'react';
import { KeyRound, Wifi, ArrowRight, AlertCircle } from 'lucide-react';
import { useApp } from '@/store';
import { Spinner, cx } from '@/components/ui';

export function PairScreen() {
  const { pairWithCode, pairError, me } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const c = code.trim().toUpperCase();
    if (c.length < 6 || busy) return;
    setBusy(true);
    await pairWithCode(c);
    setBusy(false);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="seal w-14 h-14 text-2xl mb-3">题</div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">刷题舱</h1>
          <p className="text-[11px] text-muted mt-1.5 tracking-[0.18em] uppercase">QuizDeck · 连接到电脑端主机</p>
          <div className="flex items-center gap-1.5 mt-4">
            <span className="h-1.5 w-9 rounded-full bg-seal" />
            <span className="h-1.5 w-5 rounded-full bg-primary" />
            <span className="h-1.5 w-2.5 rounded-full bg-warn" />
          </div>
        </div>

        <div className="card p-5 space-y-4">
          <div>
            <div className="text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" /> 输入电脑端显示的 6 位配对码
            </div>
            <input
              className="input text-center font-mono text-2xl font-bold tracking-[0.45em] uppercase !py-3.5 pl-[0.45em]"
              value={code}
              maxLength={6}
              autoFocus
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="······"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
              }}
            />
          </div>

          {pairError && (
            <div className="rounded-xl border border-bad/40 bg-badsoft text-badink px-3.5 py-2.5 text-xs flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{pairError}</span>
            </div>
          )}

          <button
            className={cx('btn btn-primary btn-lg w-full', busy && 'opacity-80')}
            onClick={() => void submit()}
            disabled={code.length < 6 || busy}
          >
            {busy ? <Spinner className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
            {busy ? '正在连接…' : '连接电脑端'}
          </button>
        </div>

        <div className="mt-5 rounded-2xl border border-line bg-surface/80 px-4 py-3.5 text-xs text-muted leading-relaxed space-y-1.5">
          <div className="font-semibold text-ink flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-primary" /> 如何连接
          </div>
          <div>1. 在电脑上打开 QuizDeck 刷题舱（保持运行）。</div>
          <div>2. 电脑端进入「设置 → 局域网连接」，用手机相机 / 微信扫描二维码；或直接把屏幕上的 6 位配对码填在上面。</div>
          <div>3. 手机与电脑需连接同一个 Wi-Fi / 路由器。</div>
          {me?.serverName && <div className="pt-1 text-ink">当前主机：{me.serverName}</div>}
        </div>
      </div>
    </div>
  );
}
