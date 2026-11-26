import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Email = { subject?: string; from_addr?: string; ts?: number; body?: string };
type Approval = { id: number; kind: string; title: string; status: string; payload: Record<string, unknown>; note?: string };
type Outbox = { to: string; subject: string; via: string };

export function InboxScreen() {
  const [emails, setEmails] = React.useState<Email[]>([]);
  const [approvals, setApprovals] = React.useState<Approval[]>([]);
  const [outbox, setOutbox] = React.useState<Outbox[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [kind, setKind] = React.useState('email_draft');
  const [title, setTitle] = React.useState('');
  const [payloadRaw, setPayloadRaw] = React.useState('');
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
    setTitle(''); setPayloadRaw(''); await load();
  };

  if (loading && !emails.length && !approvals.length) {
    return <div className="page-scroll"><PageHeader title="Inbox" /><Skeleton lines={3} /></div>;
  }

  return (
    <div className="page-scroll">
      <PageHeader title="Inbox" />
      <div id="inbox-list">
        {emails.length ? emails.map((e, idx) => (
          <Card key={idx} className="inbox-card">
            <div className="inbox-subject">{e.subject || '(no subject)'}</div>
            <div className="small inbox-meta">{e.from_addr || ''}{e.ts ? ` · ${new Date(e.ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</div>
            <div className="inbox-body small">{e.body || ''}</div>
            <div className="actions inbox-actions">
              <button className="secondary pill-btn" onClick={() => draftReply(e)}>Draft reply</button>
              <button className="secondary pill-btn" onClick={() => void remind(e)}>Remind me</button>
            </div>
          </Card>
        )) : <EmptyState message="No messages." />}
      </div>

      <Card className="approval-queue">
        <h3 className="card-title"><span className="dot dot-blue" aria-hidden="true" /> Approval queue</h3>
        <div className="small">Review and approve before anything changes</div>
        <div id="approval-list" style={{ marginTop: 8 }}>
          {approvals.length ? approvals.map((a) => (
            <div key={a.id} className="approval-card">
              <strong>#{a.id} {a.kind}: {a.title}</strong> <span className="pill pending">{a.status}</span>
              <pre>{JSON.stringify(a.payload, null, 2)}</pre>
              {a.status === 'pending' ? (
                <div className="actions">
                  <button className="secondary" onClick={() => {
                    const raw = window.prompt('Payload JSON:', JSON.stringify(a.payload));
                    if (!raw) return;
                    let parsed; try { parsed = JSON.parse(raw); } catch { alert('Invalid JSON'); return; }
                    void api.editApproval(a.id, parsed).then(load);
                  }}>Edit</button>
                  <button className="go" onClick={() => void api.approveApproval(a.id).then(async () => { triggerHappy(); await load(); await refreshAll(); })}>Accept</button>
                  <button className="secondary" onClick={() => void api.declineApproval(a.id).then(load)}>Decline</button>
                </div>
              ) : a.note ? <div className="small">{a.note}</div> : null}
            </div>
          )) : <div className="empty">No approvals yet.</div>}
        </div>
      </Card>

      <Card>
        <h3 className="card-title">Propose an action</h3>
        <div className="row"><select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Approval kind">
          <option value="email_draft">Email draft</option><option value="reminder">Reminder</option><option value="task">Task</option><option value="memory_write">Memory change</option><option value="memory_remember">Remember a fact</option>
        </select></div>
        <div className="row"><input type="text" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Approval title" /></div>
        <div className="row"><textarea rows={4} placeholder='Payload JSON, e.g. {"to":"…","subject":"…","body":"…"} for email_draft' value={payloadRaw} onChange={(e) => setPayloadRaw(e.target.value)} aria-label="Approval payload" /></div>
        <div className="row"><button className="go" onClick={() => void propose()}>Propose</button></div>
      </Card>

      <Card>
        <h3 className="card-title">Outbox (demo mode: nothing is really sent)</h3>
        <div id="outbox-list">
          {outbox.length ? outbox.map((m, i) => <div key={i} className="outbox-row">To {String(m.to || '')} — {String(m.subject || '')} (via {String(m.via || '')})</div>) : <div className="small">Nothing sent yet.</div>}
        </div>
      </Card>
    </div>
  );
}
