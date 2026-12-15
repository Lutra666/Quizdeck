import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, Inbox } from 'lucide-react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('animate-spin', className || 'w-4 h-4')} />;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 560,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: number;
  dismissible?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusTimer = window.setTimeout(() => {
      if (!panel) return;
      const first = panel.querySelector<HTMLElement>(
        'input, select, textarea, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      (first || panel).focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panel) {
        const nodes = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (!nodes.length) {
          e.preventDefault();
          panel.focus();
          return;
        }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || active === panel)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      try {
        prevFocus?.focus?.();
      } catch {
        /* ignore */
      }
    };
  }, [open, dismissible, onClose]);

  const dragRef = useRef<{ y: number } | null>(null);
  const onSheetTouchStart = (e: React.TouchEvent) => {
    dragRef.current = { y: e.touches[0].clientY };
  };
  const onSheetTouchEnd = (e: React.TouchEvent) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start || !dismissible) return;
    const dy = e.changedTouches[0].clientY - start.y;
    if (dy > 56) onClose();
  };

  if (!open) return null;
  return createPortal(
    <div className="modal-overlay-safe fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px] animate-fade"
        onClick={dismissible ? onClose : undefined}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="modal-panel relative w-full bg-surface border border-line shadow-pop flex flex-col sm:rounded-2xl sm:rounded-t-2xl animate-pop outline-none"
        style={{ maxWidth, maxHeight: '88vh' }}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="shrink-0 sm:contents"
          onTouchStart={onSheetTouchStart}
          onTouchEnd={onSheetTouchEnd}
        >
          <div className="sheet-grabber sm:hidden" aria-hidden="true" />
          {(title || dismissible) && (
            <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-line shrink-0">
              <div className="min-w-0">
                {title && <div className="font-display text-base font-bold leading-snug">{title}</div>}
                {subtitle && <div className="text-xs text-muted mt-0.5">{subtitle}</div>}
              </div>
              {dismissible && (
                <button
                  className="btn btn-ghost btn-sm !px-2 !py-2 -mr-1.5 -mt-1 shrink-0"
                  onClick={onClose}
                  aria-label="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1 min-h-0">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-line flex justify-end gap-2 flex-wrap shrink-0">{footer}</div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function ProgressRing({
  value,
  size = 132,
  stroke = 11,
  color = 'var(--primary)',
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton rounded-md', className)} aria-hidden="true" />;
}

/** 刷题加载骨架：结构与题卡一致，减少加载时的布局跳动 */
export function QuestionSkeleton() {
  return (
    <div className="space-y-3.5" role="status" aria-label="正在加载题目">
      <div className="card p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-12 rounded-md" />
            <Skeleton className="h-5 w-20 rounded-md" />
          </div>
          <Skeleton className="h-7 w-16 rounded-lg" />
        </div>
        <Skeleton className="h-1.5 w-full rounded-full" />
        <div className="space-y-2 pt-1">
          <Skeleton className="h-5 w-11/12" />
          <Skeleton className="h-5 w-2/3" />
        </div>
        <div className="space-y-2.5 pt-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        <Skeleton className="h-[46px] flex-1 sm:w-[96px] sm:flex-none rounded-lg" />
        <Skeleton className="h-[46px] flex-1 sm:w-[104px] sm:flex-none rounded-lg" />
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  desc,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="w-12 h-12 rounded-2xl bg-primarysoft text-primary flex items-center justify-center mb-3">
        {icon || <Inbox className="w-6 h-6" />}
      </div>
      <div className="font-semibold">{title}</div>
      {desc && <div className="text-sm text-muted mt-1 max-w-sm">{desc}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <div className="text-xs font-semibold text-muted mb-1.5">{label}</div>
      {children}
      {hint && <div className="text-[11px] text-muted mt-1 leading-relaxed">{hint}</div>}
    </label>
  );
}

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative w-10 h-6 rounded-full transition-colors shrink-0 disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-linestrong'
      )}
      aria-pressed={checked}
    >
      <span
        className={cx(
          'absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all',
          checked ? 'left-[18px]' : 'left-0.5'
        )}
      />
    </button>
  );
}
