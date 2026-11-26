import React from 'react';
import { useAppStore } from '../store/store';

export function Container({ children }: { children: React.ReactNode }) {
  return <div className="container">{children}</div>;
}

export function PageHeader({ title, subtitle, actionLabel, onAction, actionBusy, menu, children }: {
  title: string; subtitle?: string; actionLabel?: string; onAction?: () => void; actionBusy?: boolean;
  menu?: { label: string; onClick: () => void }[];
  children?: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1 className="tab-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
        {children && <div className="page-head-extra">{children}</div>}
      </div>
      <div className="page-head-actions">
        {onAction && actionLabel && (
          <button className="head-action" onClick={onAction} aria-label={actionLabel} title={actionLabel} disabled={actionBusy}>
            {actionBusy ? <span className="spinner" aria-hidden="true" /> : actionLabel}
          </button>
        )}
        {menu && menu.length > 0 && (
          <span className="menu-wrap">
            <button className="head-action head-action-plain" aria-label="More actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>…</button>
            {menuOpen && (
              <span className="menu-pop" role="menu">
                {menu.map((m) => (
                  <button key={m.label} role="menuitem" className="menu-pop-item" onClick={() => { setMenuOpen(false); m.onClick(); }}>{m.label}</button>
                ))}
              </span>
            )}
          </span>
        )}
      </div>
    </header>
  );
}

export function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <h2 className="section-label">
      <span>{children}</span>
      {right && <span className="section-label-right">{right}</span>}
    </h2>
  );
}

export function ListGroup({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <section className="list-group" aria-label={label}>
      {children}
    </section>
  );
}

export function ListRow({ leading, title, subtitle, trailing, onClick, checked, disabled, asButton = true }: {
  leading?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode; trailing?: React.ReactNode;
  onClick?: () => void; checked?: boolean; disabled?: boolean; asButton?: boolean;
}) {
  const inner = (
    <>
      {leading && <span className="list-leading">{leading}</span>}
      <span className="list-main">
        <span className="list-title">{title}</span>
        {subtitle && <span className="list-sub">{subtitle}</span>}
      </span>
      {trailing && <span className="list-trailing">{trailing}</span>}
      {onClick && <span className="list-chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>}
    </>
  );
  if (asButton && onClick) {
    return (
      <button className="list-row" onClick={onClick} disabled={disabled}>
        {checked != null && <span className={`row-check${checked ? ' checked' : ''}`} aria-hidden="true">{checked ? '✓' : ''}</span>}
        {inner}
      </button>
    );
  }
  return (
    <div className="list-row" style={onClick ? undefined : undefined}>
      {checked != null && <span className={`row-check${checked ? ' checked' : ''}`} aria-hidden="true">{checked ? '✓' : ''}</span>}
      {inner}
    </div>
  );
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
export function Sheet({ open, onClose, children, label, wrapClassName }: { open: boolean; onClose: () => void; children: React.ReactNode; label: string; wrapClassName?: string }) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={`sheet-wrap ${wrapClassName ?? ''}`} role="dialog" aria-modal="true" aria-label={label} data-testid="sheet">
      <div className="sheet-scrim" data-close onClick={onClose} />
      <section className="sheet-card">
        <div className="drag-handle" aria-hidden="true" />
        {children}
      </section>
    </div>
  );
}
export function SheetHeader({ title, onClose, onSave, saveLabel = 'Save', busy }: { title: string; onClose: () => void; onSave?: () => void; saveLabel?: string; busy?: boolean }) {
  return (
    <div className="sheet-head">
      <h2>{title}</h2>
      <div className="sheet-head-actions">
        <button className="link-btn" onClick={onClose}>Cancel</button>
        {onSave && <button className="go go-sm" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : saveLabel}</button>}
      </div>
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
export function EmptyState({ message, icon, actionLabel, onAction }: { message: string; icon?: React.ReactNode; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="empty-compact">
      {icon ?? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13" /></svg>}
      <p>{message}</p>
      {actionLabel && onAction && <button className="go go-sm" onClick={onAction}>{actionLabel}</button>}
    </div>
  );
}
export function TwoPane({ list, pane }: { list: React.ReactNode; pane: React.ReactNode }) {
  return (
    <div className="two-pane">
      <div className="two-pane-list">{list}</div>
      <div className="two-pane-detail">{pane}</div>
    </div>
  );
}
