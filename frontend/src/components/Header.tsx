import { Avatar } from '../avatar/Avatar';
import { useAppStore } from '../store/store';

export function Header({ onOpenStatus }: { onOpenStatus: () => void }) {
  const profile = useAppStore((s) => s.profile);
  const status = useAppStore((s) => s.status);
  const streaming = useAppStore((s) => s.streaming);
  const text = streaming ? 'Working…' : status.text;
  const working = streaming || status.statusKind === 'running';
  return (
    <header className="agent-header">
      <button className="agent-header-btn" aria-haspopup="dialog" aria-label={`${profile.name} ${text} — Open status panel`} onClick={onOpenStatus}>
        <Avatar size="md" />
        <span className="agent-text">
          <span className="agent-name">{profile.name}</span>
          <span className="agent-status" role="status" aria-live="polite" aria-atomic="true"><span className={`status-dot${working ? ' working' : ''}`} aria-hidden="true" /><span key={status.statusKind + '|' + (streaming ? 's' : 'n')}>{text}</span></span>
        </span>
      </button>
    </header>
  );
}
