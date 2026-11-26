import React from 'react';
import { useAppStore } from '../store/store';

export function Container({ children }: { children: React.ReactNode }) {
  return <div className="container">{children}</div>;
}
export function PageHeader({ title }: { title: string }) {
  return <h2 className="tab-title">{title}</h2>;
}
export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Row({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`row ${className}`}>{children}</div>;
}
export function Pill({ children, variant }: { children: React.ReactNode; variant?: string }) {
  return <span className={`pill ${variant ?? ''}`}>{children}</span>;
}
export function SegmentedControl({ options, value, onChange, label, small }: { options: { value: string; label?: string; icon?: React.ReactNode }[]; value: string; onChange: (v: string) => void; label: string; small?: boolean }) {
  return (
    <div className={`seg ${small ? 'seg-sm' : ''}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" data-value={o.value} aria-selected={value === o.value} aria-checked={value === o.value} aria-label={o.label ?? o.value} onClick={() => onChange(o.value)}>
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}
export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: React.ReactNode; label: string }) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-wrap" role="dialog" aria-modal="true" aria-label={label} data-testid="sheet">
      <div className="sheet-scrim" data-close onClick={onClose} />
      <section className="sheet-card">
        <div className="drag-handle" aria-hidden="true" />
        {children}
      </section>
    </div>
  );
}
export function ToastHost() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  return (
    <div className="toast-wrap" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" role="status">
          {t.text} <button className="link-btn" onClick={() => dismiss(t.id)} aria-label="Dismiss">Dismiss</button>
        </div>
      ))}
    </div>
  );
}
export function Skeleton({ lines = 1 }: { lines?: number }) {
  return <div aria-hidden="true">{Array.from({ length: lines }).map((_, i) => <div key={i} className="skeleton" />)}</div>;
}
export function EmptyState({ message, icon }: { message: string; icon?: React.ReactNode }) {
  return (
    <div className="empty-state">
      {icon ?? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13" /></svg>}
      <p>{message}</p>
    </div>
  );
}
