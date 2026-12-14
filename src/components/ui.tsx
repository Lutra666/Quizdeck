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
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px] animate-fade"
        onClick={dismissible ? onClose : undefined}
      />
      <div
        className="modal-panel relative w-full bg-surface border border-line shadow-pop flex flex-col sm:rounded-2xl sm:rounded-t-2xl animate-pop"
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
