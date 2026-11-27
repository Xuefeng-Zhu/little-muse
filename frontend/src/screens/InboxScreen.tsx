import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Email = { subject?: string; from_addr?: string; ts?: number; body?: string; source?: string; agentmail_id?: string | null };
type Approval = { id: number; kind: string; title: string; status: string; payload: Record<string, unknown>; note?: string };
type Outbox = { to: string; subject: string; via: string };

function timeShort(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const today = new Date().toDateString() === d.toDateString();
  if (today) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function initialOf(addr?: string): string {
  if (!addr) return '?';
  const name = addr.split('@')[0] || '?';
  return name.charAt(0).toUpperCase();
}

function friendlySender(from?: string): string {
  if (!from) return 'Someone';
  const raw = from.trim();
  // "Display Name <addr@example.com>" — use the display name.
  const angle = raw.match(/^(.+?)\s*<\S+@[^>]+>$/);
  const angleName = angle?.[1];
  if (angleName) return angleName.replace(/^["']|["']$/g, '').trim();
  // "Name <...>" variants and quoted addresses
  const local = (raw.split('@')[0] ?? raw).replace(/^["']|["']$/g, '').trim() || raw;
  const words = local.replace(/[_+.]+/g, '-').split(/[-_.]+/).filter(Boolean);
  if (words.length && words.every((w) => /^\d+$/.test(w))) return raw;
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ') || raw;
}

export function InboxScreen() {
  const [emails, setEmails] = React.useState<Email[]>([]);
  const [approvals, setApprovals] = React.useState<Approval[]>([]);
  const [outbox, setOutbox] = React.useState<Outbox[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [detailEmail, setDetailEmail] = React.useState<Email | null>(null);
  const [detailApproval, setDetailApproval] = React.useState<Approval | null>(null);
  const pushToast = useAppStore((s) => s.pushToast);
  const triggerHappy = useAppStore((s) => s.triggerHappy);
  const refreshAll = useAppStore((s) => s.refreshAll);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.getInbox();
      setEmails(d.emails || []);
      setApprovals(d.approvals || []);
      setOutbox((d.outbox || []) as Outbox[]);
    } catch { setEmails([]); setApprovals([]); setOutbox([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated — select the first actionable item.
  React.useEffect(() => {
    if (loading || detailEmail || detailApproval) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    const firstPending = approvals.find((a) => a.status === 'pending');
    if (firstPending) { setDetailApproval(firstPending); return; }
    if (emails.length) setDetailEmail(emails[0] as Email);
  }, [loading, approvals, emails, detailEmail, detailApproval]);

  const [refreshing, setRefreshing] = React.useState(false);
  const refreshNow = async () => {
    setRefreshing(true);
    try { await api.agentmailPoll(); } catch { /* poll is best-effort */ }
    await load();
    setRefreshing(false);
    pushToast('Inbox refreshed.');
  };

  const draftReply = (e: Email) => {
    window.location.hash = '#/chat';
    setTimeout(() => {
      const inp = document.getElementById('chat-input') as HTMLInputElement | null;
      if (inp) { inp.value = `Re: ${e.subject || 'message'} — `; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); }
    }, 60);
  };

  const remind = async (e: Email) => {
    const r = await api.createSchedule({ kind: 'reminder', title: `Reply: ${e.subject || 'message'}`, body: String(e.body || '').slice(0, 500), schedule_kind: 'once' }) as unknown as { error?: string };
    pushToast(r.error ? 'Failed' : 'Reminder set');
  };


  const pending = approvals.filter((a) => a.status === 'pending');

  const listPane = (
    <>
      {pending.length > 0 && (
        <>
          <SectionLabel>Needs you</SectionLabel>
          <ListGroup><div id="approval-list" style={{ display: 'contents' }}>
            {pending.map((a) => (
              <div key={a.id} className={`list-row${detailApproval?.id === a.id ? ' is-selected' : ''}`} role="button" tabIndex={0} onClick={() => { setDetailApproval(a); setDetailEmail(null); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailApproval(a); setDetailEmail(null); } }} style={{ cursor: 'pointer' }}>
                <span className="list-leading" aria-hidden="true"><span className="dot dot-blue" /></span>
                <span className="list-main">
                  <span className="list-title">#{a.id} {a.kind}: {a.title}</span>
                  <span className="list-sub">{a.status}</span>
                </span>
                <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
              </div>
            ))}
          </div></ListGroup>
        </>
      )}

      <SectionLabel>Messages</SectionLabel>
      <div id="inbox-list">
        {loading && !emails.length ? <Skeleton lines={3} /> : !emails.length ? (
          <ListGroup><div style={{ padding: 4 }}><EmptyState message="No messages." /></div></ListGroup>
        ) : (
          <ListGroup>
            {emails.map((e, idx) => (
              <div key={idx} className={`list-row${detailEmail === e ? ' is-selected' : ''}`} role="button" tabIndex={0} onClick={() => { setDetailEmail(e); setDetailApproval(null); }} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setDetailEmail(e); setDetailApproval(null); } }} style={{ cursor: 'pointer', minHeight: 64 }}>
                <span className="list-leading" aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 20, background: 'var(--surface2)', fontWeight: 700, fontSize: 16 }}>{initialOf(friendlySender(e.from_addr))}</span>
                <span className="list-main">
                  <span className="inbox-top">
                    <span className="inbox-sender" title={e.from_addr || ''}>{friendlySender(e.from_addr)}</span>
                  </span>
                  <span className="inbox-subject">{e.subject || '(no subject)'}</span>
                  <span className="inbox-preview">{(e.body || '').replace(/\s+/g, ' ').trim()}</span>
                </span>
                <span className="inbox-right">
                  <span className="inbox-time">{timeShort(e.ts)}</span>
                  {e.source === 'agentmail' && <span className="pill pill-agentmail">AgentMail</span>}
                  <span className="inbox-dot" aria-label="Unread" />
                </span>
              </div>
            ))}
          </ListGroup>
        )}
      </div>

      {outbox.length > 0 && (
        <>
          <SectionLabel>Outbox</SectionLabel>
          <ListGroup>
            <div id="outbox-list">
              {outbox.map((m, i) => (
                <div key={i} className="list-row"><span className="list-main"><span className="list-title">To {String(m.to || '')}</span><span className="list-sub">{String(m.subject || '')} · via {String(m.via || '')}</span></span></div>
              ))}
            </div>
          </ListGroup>
        </>
      )}
    </>
  );

  const detailPane = detailEmail ? (
    <EmailBody email={detailEmail} onDraft={() => draftReply(detailEmail)} onRemind={() => void remind(detailEmail)} onAsk={() => { window.location.hash = '#/chat'; }} />
  ) : detailApproval ? (
    <ApprovalBody approval={detailApproval} onChange={load} onRefresh={refreshAll} onHappy={triggerHappy} />
  ) : (
    <EmptyState message={emails.length || pending.length ? 'Select a message to read.' : 'Nothing needs you right now.'} actionLabel={emails.length || pending.length ? undefined : 'Open chat'} onAction={emails.length || pending.length ? undefined : () => { window.location.hash = '#/chat'; }} />
  );

  return (
    <div className="page-scroll">
      <PageHeader title="Inbox" wide subtitle={loading && !emails.length ? undefined : `${emails.length} message${emails.length === 1 ? '' : 's'}${pending.length ? ` · ${pending.length} waiting` : ''}`} />
      <div className="actions" style={{ padding: '0 16px 8px' }}>
        <button className="secondary" data-testid="inbox-refresh" disabled={refreshing} onClick={() => void refreshNow()}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">{detailPane}</div>
      </div>

      <Sheet open={!!detailEmail} onClose={() => setDetailEmail(null)} label="Message detail" wrapClassName="detail-sheet-wrap">
        {detailEmail && <EmailBody email={detailEmail} onDraft={() => draftReply(detailEmail)} onRemind={() => void remind(detailEmail)} onAsk={() => { window.location.hash = '#/chat'; }} onClose={() => setDetailEmail(null)} />}
      </Sheet>
      <Sheet open={!!detailApproval} onClose={() => setDetailApproval(null)} label="Approval detail" wrapClassName="detail-sheet-wrap">
        {detailApproval && <ApprovalBody approval={detailApproval} onChange={load} onRefresh={refreshAll} onHappy={triggerHappy} onClose={() => setDetailApproval(null)} />}
      </Sheet>

    </div>
  );
}

function EmailBody({ email, onDraft, onRemind, onAsk, onClose }: { email: Email; onDraft: () => void; onRemind: () => void; onAsk: () => void; onClose?: () => void }) {
  return (
    <div>
      {onClose && <SheetHeader title="Message" onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{email.subject || '(no subject)'}</h2>
      <p className="small">{email.from_addr || ''}{email.ts ? ` · ${new Date(email.ts * 1000).toLocaleString()}` : ''}{email.source ? ` · ${email.source === 'agentmail' ? 'via AgentMail' : 'Demo'}` : ''}</p>
      <div className="email-body" data-testid="email-body">{email.body || '(empty body)'}</div>
      <div className="actions" style={{ marginTop: 16 }}>
        <button className="go go-sm" onClick={onDraft}>Draft reply</button>
        <button className="secondary" onClick={onRemind}>Remind me</button>
        <button className="secondary" onClick={onAsk}>Ask Little Muse</button>
      </div>
    </div>
  );
}

function ApprovalBody({ approval, onChange, onRefresh, onHappy, onClose }: { approval: Approval; onChange: () => Promise<void>; onRefresh: () => Promise<void>; onHappy: () => void; onClose?: () => void }) {
  const p = approval.payload as { to?: string; subject?: string; body?: string; from?: string; inbox_id?: string };
  const isMail = approval.kind === 'email_draft' && (p.to != null || p.subject != null);
  return (
    <div>
      {onClose && <SheetHeader title="Approval" onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>#{approval.id} {approval.kind}: {approval.title}</h2>
      <span className="pill pending">{approval.status}</span>
      {isMail ? (
        <div style={{ marginTop: 12 }} data-testid="approval-mail">
          <div className="small">From: Little Muse{approval.payload.inbox_id ? ` (${approval.payload.inbox_id})` : ''}</div>
          <div className="small">To: {p.to || ''}</div>
          <div className="small">Subject: {p.subject || ''}</div>
          <div className="email-body" style={{ marginTop: 8 }}>{p.body || '(empty body)'}</div>
        </div>
      ) : (
        <pre style={{ marginTop: 12 }}>{JSON.stringify(approval.payload, null, 2)}</pre>
      )}
      {approval.status === 'pending' ? (
        <div className="actions">
          <button className="go" onClick={() => void api.approveApproval(approval.id).then(async () => { onHappy(); await onChange(); await onRefresh(); })}>Approve</button>
          <button className="secondary" onClick={() => void api.declineApproval(approval.id).then(async () => { await onChange(); await onRefresh(); })}>Decline</button>
          <button className="secondary" onClick={() => {
            const raw = window.prompt('Payload JSON:', JSON.stringify(approval.payload));
            if (!raw) return;
            let parsed: Record<string, unknown>; try { parsed = JSON.parse(raw) as Record<string, unknown>; } catch { alert('Invalid JSON'); return; }
            void api.editApproval(approval.id, parsed).then(onChange);
          }}>Edit</button>
        </div>
      ) : approval.note ? <div className="small">{approval.note}</div> : null}
    </div>
  );
}
