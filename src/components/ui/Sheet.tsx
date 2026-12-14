"use client";

// Side sheet (CellDrop v2): panels slide in from the right over a light scrim
// instead of opening as pop-ups. Esc or the scrim closes it.
import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export function Sheet({
  title,
  subtitle,
  icon,
  onClose,
  children,
  footer,
  width = 'md',
  className = '',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'md' | 'lg' | 'xl';
  className?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const w = width === 'xl' ? 'max-w-[960px]' : width === 'lg' ? 'max-w-[720px]' : 'max-w-[480px]';

  return (
    <div className="fixed inset-0 z-[150] no-print" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-surface-inverse/30 animate-[fadeIn_150ms_ease-out]" onClick={onClose} />
      <div className={`absolute inset-y-0 right-0 w-full ${w} bg-white sm:rounded-l-3xl shadow-2xl flex flex-col animate-[sheetIn_200ms_ease-out] ${className}`}>
        <div className="flex items-start gap-3 px-6 pt-5 pb-4 border-b border-slate-200 shrink-0">
          {icon && <span className="h-11 w-11 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">{icon}</span>}
          <div className="flex-1 min-w-0 pt-0.5">
            <h2 className="text-[22px] leading-7 font-semibold text-slate-900 truncate">{title}</h2>
            {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="icon-btn -mr-2" aria-label="Close" title="Close (Esc)">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-200 flex items-center gap-3 shrink-0">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Header for full-screen tools (CellDrop v2 screen header): back, icon tile +
 * title, optional centred controls, actions on the right.
 */
export function ScreenHeader({
  title,
  subtitle,
  icon,
  onBack,
  backLabel = 'Back',
  center,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  onBack: () => void;
  backLabel?: string;
  center?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="bg-white border-b border-slate-200 shrink-0 no-print">
      <div className="min-h-16 px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button onClick={onBack} className="icon-btn -ml-2" aria-label={backLabel} title={backLabel}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div className="flex items-center gap-3 min-w-0 mr-auto">
          {icon && <span className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">{icon}</span>}
          <div className="min-w-0">
            <h1 className="text-[20px] leading-6 font-medium text-slate-900 truncate">{title}</h1>
            {subtitle && <p className="text-[13px] text-slate-500 truncate">{subtitle}</p>}
          </div>
        </div>
        {center && <div className="order-last w-full lg:order-none lg:w-auto flex justify-center">{center}</div>}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
