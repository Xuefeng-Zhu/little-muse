import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Email = { subject?: string; from_addr?: string; ts?: number; body?: string };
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

export function InboxScreen() {
  const [emails, setEmails] = React.useState<Email[]>([]);
  const [approvals, setApprovals] = React.useState<Approval[]>([]);
  const [outbox, setOutbox] = React.useState<Outbox[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [kind, setKind] = React.useState('email_draft');
  const [title, setTitle] = React.useState('');
  const [payloadRaw, setPayloadRaw] = React.useState('');
  const [detailEmail, setDetailEmail] = React.useState<Email | null>(null);
  const [detailApproval, setDetailApproval] = React.useState<Approval | null>(null);
  const [proposeOpen, setProposeOpen] = React.useState(false);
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

  const propose = async () => {
    let payload: Record<string, unknown> = {};
    const raw = payloadRaw.trim();
    if (raw) { try { payload = JSON.parse(raw); } catch { alert('Invalid JSON payload'); return; } }
    const r = await api.proposeApproval(kind, title.trim(), payload) as { error?: string };
    if (r.error) { alert(r.error); return; }
    setTitle(''); setPayloadRaw(''); setProposeOpen(false); await load();
  };

  const pending = approvals.filter((a) => a.status === 'pending');

  const listPane = (
    <>
      {pending.length > 0 && (
        <>
          <SectionLabel>Needs you</SectionLabel>
          <ListGroup><div id="approval-list" style={{ display: 'contents' }}>
            {pending.map((a) => (
              <div key={a.id} className="list-row" role="button" tabIndex={0} onClick={() => setDetailApproval(a)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailApproval(a); } }} style={{ cursor: 'pointer' }}>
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
              <div key={idx} className="list-row" role="button" tabIndex={0} onClick={() => setDetailEmail(e)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setDetailEmail(e); } }} style={{ cursor: 'pointer', minHeight: 64 }}>
                <span className="list-leading" aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 20, background: 'var(--surface2)', fontWeight: 700, fontSize: 16 }}>{initialOf(e.from_addr)}</span>
                <span className="list-main">
                  <span className="list-title" style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                    <span>{e.from_addr || 'Someone'}</span>
                    <span style={{ fontWeight: 400, color: 'var(--secondary)', fontSize: 13, marginLeft: 'auto' }}>{timeShort(e.ts)}</span>
                  </span>
                  <span style={{ fontWeight: 600, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.subject || '(no subject)'}</span>
                  <span className="list-sub">{e.body || ''}</span>
                </span>
                <span className="status-dot" style={{ background: 'var(--blue)' }} aria-label="Unread" />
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
    <div className="empty">Select a message to read.</div>
  );

  return (
    <div className="page-scroll">
      <PageHeader title="Inbox" subtitle={loading && !emails.length ? undefined : `${emails.length} message${emails.length === 1 ? '' : 's'}${pending.length ? ` · ${pending.length} waiting` : ''}`} actionLabel="+" onAction={() => setProposeOpen(true)} />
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

      <Sheet open={proposeOpen} onClose={() => setProposeOpen(false)} label="Propose an action">
        <SheetHeader title="Propose an action" onClose={() => setProposeOpen(false)} onSave={() => void propose()} />
        <label className="form-label" htmlFor="ap-kind">Kind</label>
        <select id="ap-kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Approval kind">
          <option value="email_draft">Email draft</option><option value="reminder">Reminder</option><option value="task">Task</option><option value="memory_write">Memory change</option><option value="memory_remember">Remember a fact</option>
        </select>
        <label className="form-label" htmlFor="ap-title">Title</label>
        <input id="ap-title" type="text" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Approval title" />
        <label className="form-label" htmlFor="ap-payload">Payload (JSON)</label>
        <textarea id="ap-payload" rows={4} placeholder='{"to":"…","subject":"…","body":"…"} for email_draft' value={payloadRaw} onChange={(e) => setPayloadRaw(e.target.value)} aria-label="Approval payload" />
      </Sheet>
    </div>
  );
}

function EmailBody({ email, onDraft, onRemind, onAsk, onClose }: { email: Email; onDraft: () => void; onRemind: () => void; onAsk: () => void; onClose?: () => void }) {
  return (
    <div>
      {onClose && <SheetHeader title="Message" onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{email.subject || '(no subject)'}</h2>
      <p className="small">{email.from_addr || ''}{email.ts ? ` · ${new Date(email.ts * 1000).toLocaleString()}` : ''}</p>
      <pre style={{ marginTop: 12, whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.5 }}>{email.body || '(empty body)'}</pre>
      <div className="actions" style={{ marginTop: 16 }}>
        <button className="go go-sm" onClick={onDraft}>Draft reply</button>
        <button className="secondary" onClick={onRemind}>Remind me</button>
        <button className="secondary" onClick={onAsk}>Ask Little Muse</button>
      </div>
    </div>
  );
}

function ApprovalBody({ approval, onChange, onRefresh, onHappy, onClose }: { approval: Approval; onChange: () => Promise<void>; onRefresh: () => Promise<void>; onHappy: () => void; onClose?: () => void }) {
  return (
    <div>
      {onClose && <SheetHeader title="Approval" onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>#{approval.id} {approval.kind}: {approval.title}</h2>
      <span className="pill pending">{approval.status}</span>
      <pre style={{ marginTop: 12 }}>{JSON.stringify(approval.payload, null, 2)}</pre>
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
