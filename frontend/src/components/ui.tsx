import React from 'react';
import { useAppStore } from '../store/store';

/* One Button: primary (filled brand blue), secondary (gray fill),
   ghost, destructive (red on light-red tint). sm = 36px, md = 40px.
   Legacy classes (button.go / button.secondary) carry the same look. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md';

export function Button(props: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  href?: string;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void | Promise<void>;
  type?: 'button' | 'submit';
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  download?: boolean;
  target?: string;
  rel?: string;
  testId?: string;
}) {
  const { variant = 'secondary', size = 'md', href, className = '', children, onClick, type = 'button', disabled, ariaLabel, title, download, target, rel, testId } = props;
  const cls = `btn btn-${variant} btn-${size}${className ? ' ' + className : ''}`;
  if (href) {
    return (
      <a className={cls} href={href} onClick={onClick ? () => void onClick() : undefined} aria-label={ariaLabel} title={title} download={download} target={target} rel={rel} data-testid={testId}>
        {children}
      </a>
    );
  }
  return (
    <button className={cls} type={type} onClick={onClick ? () => void onClick() : undefined} disabled={disabled} aria-label={ariaLabel} title={title} data-testid={testId}>
      {children}
    </button>
  );
}

export function Container({ children }: { children: React.ReactNode }) {
  return <div className="container">{children}</div>;
}

export function PageHeader({ title, subtitle, actionLabel, actionIcon, onAction, actionBusy, menu, children, wide }: {
  title: string; subtitle?: string; actionLabel?: string; actionIcon?: React.ReactNode; onAction?: () => void; actionBusy?: boolean;
  menu?: { label: string; onClick: () => void }[];
  children?: React.ReactNode;
  wide?: boolean;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  return (
    <header className={`page-head${wide ? ' page-head-wide' : ''}`}>
      <div className="page-head-text">
        <h1 className="tab-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
        {children && <div className="page-head-extra">{children}</div>}
      </div>
      <div className="page-head-actions">
        {onAction && actionLabel && (
          <button className="head-action" onClick={onAction} aria-label={actionLabel} title={actionLabel} disabled={actionBusy}>
            {actionBusy ? <span className="spinner" aria-hidden="true" /> : actionIcon ?? actionLabel}
          </button>
        )}
        {menu && menu.length > 0 && (
          <span className="menu-wrap">
            <button className="head-action head-action-plain" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>…</button>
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
      {onClick && <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>}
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
export function SegmentedControl({ options, value, onChange, label, small, panelId }: { options: { value: string; label?: string; icon?: React.ReactNode }[]; value: string; onChange: (v: string) => void; label: string; small?: boolean; panelId?: string }) {
  const btnRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, idx: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next != null) {
      e.preventDefault();
      const opt = options[next];
      if (opt) onChange(opt.value);
      btnRefs.current[next]?.focus();
    }
  };
  return (
    <div className={`seg ${small ? 'seg-sm' : ''}`} role="tablist" aria-label={label}>
      {options.map((o, idx) => {
        const sel = value === o.value;
        const name = o.label ?? o.value;
        return (
          <button key={o.value} ref={(el) => { btnRefs.current[idx] = el; }} type="button" role="tab" data-value={o.value} aria-selected={sel} aria-controls={panelId} tabIndex={sel ? 0 : -1} aria-label={name} title={name} onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, idx)}>
            {o.icon ?? o.label}
          </button>
        );
      })}
    </div>
  );
}
function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

export function Sheet({ open, onClose, children, label, wrapClassName }: { open: boolean; onClose: () => void; children: React.ReactNode; label: string; wrapClassName?: string }) {
  const cardRef = React.useRef<HTMLElement>(null);
  const prevFocus = React.useRef<Element | null>(null);

  React.useEffect(() => {
    if (!open) return;
    prevFocus.current = document.activeElement;
    const card = cardRef.current;
    const focusables = card ? getFocusable(card) : [];
    (focusables[0] ?? card)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !card) return;
      const items = getFocusable(card);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const el = prevFocus.current as HTMLElement | null;
      el?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className={`sheet-wrap ${wrapClassName ?? ''}`} role="dialog" aria-modal="true" aria-label={label} data-testid="sheet">
      <button type="button" className="sheet-scrim" data-close aria-label="Close dialog" onClick={onClose} />
      <section className="sheet-card" ref={cardRef} tabIndex={-1}>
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
