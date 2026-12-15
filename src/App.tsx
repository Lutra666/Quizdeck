import React from 'react';
import {
  ListChecks,
  Library,
  BarChart3,
  Settings as SettingsIcon,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Info,
  TriangleAlert,
} from 'lucide-react';
import { AppProvider, useApp } from './store';
import type { ViewName } from './store';
import { getToken } from './api';
import { PracticeView } from './features/practice/PracticeView';
import { BanksView } from './features/banks/BanksView';
import { BankDetail } from './features/banks/BankDetail';
import { ImportView } from './features/banks/ImportView';
import { StatsView } from './features/stats/StatsView';
import { SettingsView } from './features/settings/SettingsView';
import { PairScreen } from './features/mobile/PairScreen';
import { cx, Spinner, Modal, QuestionSkeleton } from './components/ui';

const NAV: { view: ViewName; label: string; icon: React.ReactNode; match: ViewName[] }[] = [
  { view: 'practice', label: '刷题', icon: <ListChecks className="w-5 h-5" />, match: ['practice'] },
  { view: 'banks', label: '题库', icon: <Library className="w-5 h-5" />, match: ['banks', 'bank', 'import'] },
  { view: 'stats', label: '统计', icon: <BarChart3 className="w-5 h-5" />, match: ['stats'] },
  { view: 'settings', label: '设置', icon: <SettingsIcon className="w-5 h-5" />, match: ['settings'] },
];

function ToastHost() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 z-[80] toast-host-safe flex flex-col items-center gap-2 px-4 w-full max-w-md pointer-events-none"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismissToast(t.id)}
          className="animate-toast pointer-events-auto max-w-full rounded-xl px-4 py-2.5 text-sm bg-surface border border-line shadow-pop flex items-center gap-2 text-left"
        >
          {t.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-ok" />
          ) : t.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-bad" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-primary" />
          )}
          <span className="break-words text-ink">{t.text}</span>
        </button>
      ))}
    </div>
  );
}

function ConfirmHost() {
  const { confirmState, closeConfirm } = useApp();
  if (!confirmState) return null;
  const { opts } = confirmState;
  return (
    <Modal
      open
      onClose={() => closeConfirm(false)}
      title={opts.title}
      maxWidth={430}
      footer={
        <>
          <button className="btn" onClick={() => closeConfirm(false)}>
            {opts.cancelText || '取消'}
          </button>
          <button
            className={cx('btn', opts.danger ? 'btn-danger-solid' : 'btn-primary')}
            onClick={() => closeConfirm(true)}
          >
            {opts.confirmText || '确认'}
          </button>
        </>
      }
    >
      {opts.message && <div className="text-sm text-muted leading-relaxed">{opts.message}</div>}
    </Modal>
  );
}

function BootSplash() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-muted">
      <div className="seal w-14 h-14 text-2xl">题</div>
      <div className="font-display text-2xl font-extrabold text-ink tracking-tight">刷题舱</div>
      <div className="flex items-center gap-2 text-sm">
        <Spinner /> 正在启动…
      </div>
    </div>
  );
}

function BootError({ msg }: { msg: string }) {
  const app = useApp();
  const hasSaved = getToken() !== '';
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="card p-6 max-w-md w-full text-center space-y-3">
        <TriangleAlert className="w-8 h-8 text-bad mx-auto" />
        <div className="font-semibold">无法连接电脑端服务</div>
        <div className="text-sm text-muted leading-relaxed break-words">{msg}</div>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
            <RefreshCw className="w-3.5 h-3.5" /> 重试
          </button>
          {hasSaved && (
            <button className="btn btn-sm" onClick={() => app.disconnect()}>
              <WifiOff className="w-3.5 h-3.5" /> 返回连接中心（切换设备）
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function MainLayout() {
  const app = useApp();
  const { view, navigate, banks, activeBankId, setActiveBank, pendingCount, flushPending, sseConnected, isLocal, me } = app;

  let content: React.ReactNode = null;
  if (view === 'practice') {
    if (app.bank && app.bank.id === activeBankId) {
      content = <PracticeView key={activeBankId} preset={app.viewParam} />;
    } else if (app.bootError) {
      content = <div className="card p-8 text-center text-sm text-muted">题库加载失败：{app.bootError}</div>;
    } else {
      content = <QuestionSkeleton />;
    }
  } else if (view === 'banks') {
    content = <BanksView />;
  } else if (view === 'bank') {
    content = <BankDetail id={app.viewParam || activeBankId} />;
  } else if (view === 'import') {
    content = <ImportView presetBankId={app.viewParam} />;
  } else if (view === 'stats') {
    content = <StatsView />;
  } else if (view === 'settings') {
    content = <SettingsView />;
  }

  const bankSelect = (
    <select
      name="bank-switch"
      aria-label="切换当前题库"
      className="input !py-1.5 !px-2 text-xs"
      value={activeBankId}
      onChange={(e) => setActiveBank(e.target.value)}
      disabled={!banks.length}
      title="切换当前题库"
    >
      {banks.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="min-h-screen">
      <a href="#main-content" className="skip-link">
        跳到主要内容
      </a>
      {/* 桌面侧边栏 */}
      <aside className="hidden md:flex flex-col fixed inset-y-0 left-0 bg-surface border-r border-line z-30 app-sidebar-safe">
        <div className="flex items-center gap-2.5 px-2 mb-6">
          <div className="seal w-9 h-9 text-lg shrink-0">题</div>
          <div className="min-w-0">
            <div className="font-display font-extrabold text-[18px] leading-tight tracking-tight">刷题舱</div>
            <div className="text-[10px] text-muted tracking-[0.16em] uppercase mt-0.5">QuizDeck · {isLocal ? '主机' : '移动端'}</div>
          </div>
        </div>
        <nav className="space-y-1">
          {NAV.map((item) => {
            const active = item.match.includes(view);
            return (
              <button
                key={item.view}
                onClick={() => navigate(item.view)}
                className={cx(
                  'w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors cursor-pointer',
                  active
                    ? 'bg-ink text-surface font-semibold shadow-card'
                    : 'text-muted hover:bg-surface2 hover:text-ink'
                )}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto space-y-3">
          <div className="rounded-xl border border-line bg-surface2 p-3">
            <div className="text-[11px] text-muted mb-1.5">当前题库</div>
            <div className="mb-2">{bankSelect}</div>
            <div className="text-[11px] text-muted flex items-center justify-between gap-2">
              <span>{app.bank ? `${app.bank.questions.length} 题` : '加载中…'}</span>
              <span className={cx('inline-flex items-center gap-1', sseConnected ? 'text-okink' : 'text-muted')}>
                <span className={cx('w-1.5 h-1.5 rounded-full', sseConnected ? 'bg-ok' : 'bg-linestrong')} />
                {sseConnected ? '已连接' : '离线'}
              </span>
            </div>
          </div>
          <div className="text-[10px] text-muted px-1 leading-relaxed">
            {isLocal ? '离线可用 · 数据保存在本机 · 手机关局域网扫码连接' : `已连接：${me?.serverName || '电脑主机'} · 数据保存在电脑端`}
          </div>
        </div>
      </aside>

      {/* 主区域 */}
      <div className="app-shell-offset min-h-screen flex flex-col">
        {/* 移动端顶栏 */}
        <header className="md:hidden sticky top-0 z-30 bg-bg/92 backdrop-blur border-b border-line px-4 pb-2.5 app-header-safe flex items-center gap-2.5">
          <div className="seal w-8 h-8 text-base shrink-0">题</div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[16px] font-extrabold leading-tight tracking-tight">刷题舱</div>
            <div className="text-[11px] text-muted truncate">
              {isLocal ? '电脑主机' : me?.serverName ? `已连接：${me.serverName}` : ''}
            </div>
          </div>
          <div className="max-w-[46%]">{bankSelect}</div>
        </header>

        {/* 离线暂存提示 */}
        {pendingCount > 0 && (
          <div className="sticky sticky-below-header z-40 px-3 md:px-6 md:max-w-4xl md:mx-auto md:w-full">
            <div className="bg-warnsoft border border-warn/40 md:rounded-xl text-warnink px-4 py-2 text-xs flex items-center justify-between gap-2 shadow-card">
              <span className="flex items-center gap-1.5 leading-snug">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                与电脑端连接中断：已在本机暂存 {pendingCount} 条答题记录，重连后自动同步
              </span>
              <button className="btn btn-sm shrink-0" onClick={() => void flushPending()}>
                <RefreshCw className="w-3 h-3" /> 重试
              </button>
            </div>
          </div>
        )}

        <main id="main-content" className="flex-1 w-full max-w-4xl xl:max-w-[1120px] mx-auto px-3.5 sm:px-6 py-4 md:py-7 main-mobile-pb app-main-safe">
          <div key={`${view}|${app.viewParam || ''}`} className="animate-screen">
            {content}
          </div>
        </main>
      </div>

      {/* 移动端底部导航 */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/92 backdrop-blur-xl border-t border-line pb-safe shadow-[0_-10px_28px_-22px_rgba(0,0,0,0.35)]">
        <div className="flex items-stretch">
          {NAV.map((item) => {
            const active = item.match.includes(view);
            return (
              <button
                key={item.view}
                onClick={() => navigate(item.view)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 min-h-[56px] text-[11px] transition-all duration-150 cursor-pointer active:scale-[0.93] select-none',
                  active ? 'text-primaryink font-bold' : 'text-muted font-medium'
                )}
              >
                <span
                  className={cx(
                    'absolute top-0 h-[3px] w-8 rounded-b-full bg-primary transition-all duration-300 ease-out',
                    active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                  )}
                />
                <span
                  className={cx(
                    'flex items-center justify-center w-11 h-7 rounded-full transition-all duration-200',
                    active ? 'bg-primarysoft' : 'bg-transparent'
                  )}
                >
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function Shell() {
  const app = useApp();
  if (!app.booted) return <BootSplash />;
  if (app.bootError) return <BootError msg={app.bootError} />;
  if (app.needPair) return <PairScreen />;
  if (!app.me) return <BootSplash />;
  if (!app.me.isLocal && !app.me.deviceId) return <PairScreen />;
  return <MainLayout />;
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
      <ToastHost />
      <ConfirmHost />
    </AppProvider>
  );
}
