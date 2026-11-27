import React from 'react';
import { Sheet, SegmentedControl, Skeleton, EmptyState } from './ui';
import { useAppStore } from '../store/store';
import { Avatar } from '../avatar/Avatar';
import * as api from '../api';
import { timeOf } from '../utils/md';

type ScheduleItem = { id: number; kind: string; title: string; status: string; schedule_kind: string; next_run: number };
type Ev = { ts: number; kind: string; summary: string };
type Approval = { id: number; kind: string; title: string; status: string; payload: Record<string, unknown> };
type Connector = { name: string; enabled: boolean; key_env: string; key_present: boolean; via_gateway: boolean; gateway_base_url: string | null };
type Email = { subject?: string; from_addr?: string; ts?: number; body?: string };

function timeShort(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const today = new Date().toDateString() === d.toDateString();
  if (today) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function StatusSheet() {
  const open = useAppStore((s) => s.statusOpen);
  const setOpen = useAppStore((s) => s.setStatusOpen);
  const tab = useAppStore((s) => s.statusTab);
  const setTab = useAppStore((s) => s.setStatusTab);
  const focus = useAppStore((s) => s.statusFocus);
  const setAvatarPickerOpen = useAppStore((s) => s.setAvatarPickerOpen);
  const profile = useAppStore((s) => s.profile);
  const streaming = useAppStore((s) => s.streaming);
  const [connected, setConnected] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    api.getHealth().then((h) => { if (alive) setConnected(h.provider === 'gateway' && h.gateway_available); }).catch(() => { if (alive) setConnected(false); });
    return () => { alive = false; };
  }, [open]);

  const share = async () => {
    const text = `Little Muse — ${connected ? 'Connected' : 'Offline mode'}`;
    try { if (navigator.share) await navigator.share({ title: 'Little Muse status', text, url: window.location.href }); else await navigator.clipboard.writeText(window.location.href); } catch { /* dismissed */ }
    useAppStore.getState().pushToast('Shared');
  };

  const onTab = (v: string) => setTab(v as typeof tab);

  return (
    <Sheet open={open} onClose={() => setOpen(false)} label="Status" wrapClassName="status-sheet-wrap">
      <div className="status-head">
        <button className="icon-btn status-circle-btn" onClick={() => setOpen(false)} aria-label="Close status" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        <button className="icon-btn status-circle-btn" onClick={() => void share()} aria-label="Share status" title="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0-4 4m4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" /></svg></button>
      </div>
      <div className="status-hero">
        <div className="status-av-wrap">
          <Avatar size="lg" />
          <button className="edit-badge" onClick={() => { setOpen(false); setAvatarPickerOpen(true); }} aria-label="Edit avatar" title="Edit avatar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3.5 20.5 7 8 19.5 4 20l.5-4L17 3.5Z" /></svg></button>
        </div>
        <div className="status-hero-name">{profile.name}</div>
        <div className="status-hero-status"><span className={`bolt-badge${connected === false ? ' offline' : ''}`} aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" /></svg></span><span>{connected == null ? '…' : connected ? 'Connected' : 'Offline mode'}</span></div>
        <div className="small">{streaming ? 'Working…' : ''}</div>
      </div>
      <SegmentedControl label="Status sections" value={tab} onChange={onTab} panelId="status-panel" options={[
        { value: 'activity', label: 'Activity', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg> },
        { value: 'approvals', label: 'Approvals', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3Z" /><path d="m9 12 2 2 4-4" /></svg> },
        { value: 'connectors', label: 'Connectors', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M9 20h6M12 16v4" /></svg> },
        { value: 'memory', label: 'Memory', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 7.5A3.5 3.5 0 0 1 13.5 4 3.5 3.5 0 0 1 17 7.5" /><path d="M6.5 7A7 7 0 0 1 12 3.5a7 7 0 0 1 8 7c0 3.2-.7 5.6-2 7.5" /><path d="M4.5 13.5c.8 2.8 2.2 5 4.2 6.5" /><path d="M9 9.5a3 3 0 0 1 6 0v1.5c0 2.8-.8 5.5-2.5 8" /></svg> },
        { value: 'inbox', label: 'Inbox', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg> },
      ]} />
      <div role="tabpanel" id="status-panel" aria-label="Status details">
        {tab === 'activity' && <ActivityPanel focus={focus} />}
        {tab === 'approvals' && <ApprovalsPanel />}
        {tab === 'connectors' && <ConnectionsPanel />}
        {tab === 'memory' && <MemoryPanel />}
        {tab === 'inbox' && <InboxPanel />}
      </div>
      <div className="status-foot small">Status is built from your real Timeline, reminders, approvals, and memory.</div>
    </Sheet>
  );
}

function ActivityPanel({ focus }: { focus: string | null }) {
  const [tasks, setTasks] = React.useState<ScheduleItem[]>([]);
  const [events, setEvents] = React.useState<Ev[]>([]);
  const [cp, setCp] = React.useState<{ id: number; label: string; ts: number } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [msg, setMsg] = React.useState('');
  const [nl, setNl] = React.useState('');
  const [kind, setKind] = React.useState('reminder');
  const [sched, setSched] = React.useState('once');
  const [when, setWhen] = React.useState('');
  const [tasksOpen, setTasksOpen] = React.useState(focus !== 'timeline');
  const [todayOpen, setTodayOpen] = React.useState(true);
  const active = tasks.filter((t) => t.status === 'active');
  const schedRef = React.useRef<HTMLDivElement>(null);
  const tlRef = React.useRef<HTMLDivElement>(null);
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { await api.tickSchedule().catch(() => null); } catch { /* ignore */ }
    try { const s = await api.listSchedule(); setTasks(s.items || []); } catch { setTasks([]); }
    try { const tl = await api.getTimeline(40); setEvents(tl.events || []); setCp(tl.checkpoint ?? null); } catch { setEvents([]); }
    setLoading(false);
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => {
    const scroll = (el: HTMLElement | null) => { if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' }); };
    if (focus === 'scheduled') { setTasksOpen(true); scroll(schedRef.current); }
    if (focus === 'timeline') { setTodayOpen(true); scroll(tlRef.current); }
  }, [focus]);

  const create = async () => {
    const text = nl.trim();
    if (!text) return;
    const r = await api.createSchedule({ kind, title: text, body: '', schedule_kind: sched, run_at: when ? new Date(when).toISOString() : null, time_of_day: null, weekday: null, cron: null }) as { error?: string };
    if (r.error) { setMsg(String(r.error)); return; }
    setNl(''); setWhen(''); setMsg(''); pushToast('Scheduled task created.'); await load();
  };
  const cancel = async (id: number) => { try { await api.cancelSchedule(id); await load(); } catch { /* ignore */ } };
  const snapshot = async () => { try { await api.makeCheckpoint(); pushToast('Snapshot saved.'); await load(); } catch { /* ignore */ } };
  const undo = async () => { try { const d = await api.undoTimeline(); setMsg(d.error ? String(d.error) : `Restored checkpoint #${d.restored?.id}.`); await load(); } catch { /* ignore */ } };
  const canUndo = !!(cp && events.length);

  return (
    <div>
      <div ref={schedRef} id="status-scheduled">
        <button className="collapsible-head" aria-expanded={tasksOpen} onClick={() => setTasksOpen(!tasksOpen)}>
          <span>{active.length} scheduled task{active.length === 1 ? '' : 's'}</span>
          <svg className="chev" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: tasksOpen ? '' : 'rotate(180deg)' }}><path d="m6 15 6-6 6 6" /></svg>
        </button>
        {tasksOpen && (
          <div>
            {loading && !tasks.length ? <Skeleton lines={1} /> : active.length === 0 ? <EmptyState message="No scheduled tasks yet." /> : active.map((t) => (
              <div key={t.id} className="activity-row">
                <span className="activity-icon" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.6M3 4v5h5M12 7v5l3 3" /></svg></span>
                <span className="activity-text"><span className="activity-title">{t.title}</span><span className="activity-desc">Scheduled {t.kind} · {t.schedule_kind}</span></span>
                <button className="secondary" aria-label={`Cancel ${t.title}`} onClick={() => void cancel(t.id)}>Cancel</button>
              </div>
            ))}
            <div className="sched-create">
              <label className="form-label" htmlFor="status-sched-text">New scheduled task</label>
              <input id="status-sched-text" type="text" placeholder="Remind me to pick up the cake tomorrow at 5pm" value={nl} onChange={(e) => setNl(e.target.value)} aria-label="New scheduled task" />
              <div className="row">
                <select aria-label="Task type" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="reminder">Reminder</option><option value="task">Recurring task</option><option value="automation">Automation</option>
                </select>
                <select aria-label="Schedule type" value={sched} onChange={(e) => setSched(e.target.value)}>
                  <option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="cron">Cron</option>
                </select>
              </div>
              <div className="actions">
                <button className="go go-sm" onClick={() => void create()}>Create</button>
              </div>
            </div>
          </div>
        )}
      </div>
      <div ref={tlRef} id="status-timeline">
        <button className="collapsible-head" aria-expanded={todayOpen} onClick={() => setTodayOpen(!todayOpen)}>
          <span>Today · Timeline</span>
          <svg className="chev" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: todayOpen ? '' : 'rotate(180deg)' }}><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {todayOpen && (
          <div>
            <div className="actions">
              <button className="secondary" onClick={() => void snapshot()}>Snapshot data</button>
              {canUndo && <button className="secondary" onClick={() => void undo()}>Undo last change</button>}
            </div>
            {cp && <div className="small">Latest checkpoint #{cp.id}: {cp.label}</div>}
            {loading && !events.length ? <Skeleton lines={2} /> : events.length === 0 ? <EmptyState message="Nothing running right now" /> : events.map((e, idx) => (
              <div key={idx} className="activity-row">
                <span className="activity-icon" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg></span>
                <span className="activity-text"><span className="activity-title">{e.kind}</span><span className="activity-desc">{e.summary}</span><span className="activity-time">{timeOf(e.ts)}</span></span>
                {/fail|refus|late|error/i.test(e.summary) && <span className="unread-dot" aria-label="Needs attention" />}
              </div>
            ))}
          </div>
        )}
      </div>
      {msg && <div className="small">{msg}</div>}
    </div>
  );
}

function ApprovalsPanel() {
  const [items, setItems] = React.useState<Approval[]>([]);
  const [loading, setLoading] = React.useState(true);
  const triggerHappy = useAppStore((s) => s.triggerHappy);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const pushToast = useAppStore((s) => s.pushToast);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.getInbox(); setItems(d.approvals || []); } catch { setItems([]); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const pending = items.filter((a) => a.status === 'pending');
  return (
    <div>
      {loading && !items.length ? <Skeleton lines={2} /> : pending.length === 0 ? <EmptyState message="No approvals waiting." /> : pending.map((a) => (
        <div key={a.id} className="approval-card">
          <strong>#{a.id} {a.kind}: {a.title}</strong> <span className="pill">{a.status}</span>
          <pre>{JSON.stringify(a.payload, null, 2)}</pre>
          <div className="actions">
            <button className="go" onClick={() => void api.approveApproval(a.id).then(async () => { triggerHappy(); pushToast('Approved'); await load(); await refreshAll(); })}>Accept</button>
            <button className="secondary" onClick={() => void api.declineApproval(a.id).then(async () => { await load(); await refreshAll(); })}>Decline</button>
            <button className="secondary" onClick={() => { const raw = window.prompt('Payload JSON:', JSON.stringify(a.payload)); if (!raw) return; try { const parsed = JSON.parse(raw) as Record<string, unknown>; void api.editApproval(a.id, parsed).then(async () => { await load(); await refreshAll(); }); } catch { window.alert('Invalid JSON'); } }}>Edit</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ConnectionsPanel() {
  const [items, setItems] = React.useState<Connector[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const pushToast = useAppStore((s) => s.pushToast);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listConnectors(); setItems(d.connectors || []); } catch { setItems([]); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const refresh = async () => { setRefreshing(true); try { await api.refreshConnectors(); pushToast('Connections refreshed.'); await load(); } finally { setRefreshing(false); } };
  return (
    <div>
      <div className="actions"><button className="link-btn" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? 'Refreshing…' : 'Refresh connections'}</button></div>
      {loading && !items.length ? <Skeleton lines={2} /> : items.length === 0 ? <EmptyState message="No connectors configured." /> : items.map((c) => {
        const open = expanded === c.name;
        return (
          <div key={c.name} className="conn-row-block">
            <button className="activity-row" aria-expanded={open} onClick={() => setExpanded(open ? null : c.name)} style={{ width: '100%', cursor: 'pointer', textAlign: 'left' }}>
              <span className="activity-text"><span className="activity-title">{c.name}</span><span className="activity-desc">{c.via_gateway ? 'Connected via Fly gateway' : c.enabled ? 'Connected' : 'Not connected'}</span></span>
              {(c.via_gateway || c.enabled) ? <span className="pill pill-connected">Connected</span> : <span className="pill pill-off">Off</span>}
            </button>
            {open && <div className="conn-detail">Key from <code>{c.key_env}</code> · {c.key_present ? 'key present' : 'no key'}{c.gateway_base_url ? <><br />Gateway: <code>{c.gateway_base_url}</code></> : null}</div>}
          </div>
        );
      })}
    </div>
  );
}

function MemoryPanel() {
  const [files, setFiles] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [content, setContent] = React.useState('');
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<{ path: string; snippet: string }[]>([]);
  const [fact, setFact] = React.useState('');
  const [editMode, setEditMode] = React.useState(false);
  const [editText, setEditText] = React.useState('');
  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listMemoryFiles(); setFiles(d.files || []); } catch { setFiles([]); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const openFile = async (path: string) => {
    setSelected(path); setEditMode(false);
    try { const d = await api.getMemoryFile(path); setContent(d.content || ''); setEditText(d.content || ''); } catch { setContent(''); }
  };
  const search = async () => { const query = q.trim(); if (!query) return; try { const d = await api.searchMemory(query); setResults(d.results || []); } catch { setResults([]); } };
  const saveFact = async () => { const f = fact.trim(); if (!f) return; await api.rememberFact(f); setFact(''); await load(); };
  const saveEdit = async () => { if (!selected) return; const r = await api.writeMemory(selected, editText) as { error?: string }; if (r.error) { window.alert(r.error); return; } setEditMode(false); setContent(editText); await load(); };
  return (
    <div>
      <div className="pill-input" style={{ marginBottom: 12 }}>
        <input type="text" placeholder="Search memory…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search memory" onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
      </div>
      {results.length > 0 && results.map((r, i) => (
        <button key={i} className="activity-row" onClick={() => void openFile(r.path)} style={{ width: '100%', cursor: 'pointer', textAlign: 'left' }}><span className="activity-text"><span className="activity-title">{r.path}</span><span className="activity-desc">{r.snippet}</span></span></button>
      ))}
      {loading && !files.length ? <Skeleton lines={3} /> : files.length === 0 ? <EmptyState message="No memory files." /> : files.map((f) => (
        <button key={f} className={`activity-row${f === selected ? ' running' : ''}`} aria-expanded={selected === f} onClick={() => void openFile(f)} style={{ width: '100%', cursor: 'pointer', textAlign: 'left' }}><span className="activity-text"><span className="activity-title">{f}</span></span></button>
      ))}
      {selected && (
        <div className="mem-view-wrap">
          <div className="row">
            <span className="small" style={{ flex: 1 }}>{selected}</span>
            {!editMode && <button className="secondary" onClick={() => { setEditText(content); setEditMode(true); }}>Edit</button>}
            {editMode && <button className="go go-sm" onClick={() => void saveEdit()}>Save</button>}
            {editMode && <button className="secondary" onClick={() => setEditMode(false)}>Cancel</button>}
          </div>
          {editMode ? <textarea rows={6} value={editText} onChange={(e) => setEditText(e.target.value)} aria-label="Edit memory file" style={{ marginTop: 8 }} /> : <pre className="mem-view" style={{ marginTop: 8 }}>{content || 'Select a file to view.'}</pre>}
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <input type="text" placeholder="Remember a fact…" value={fact} onChange={(e) => setFact(e.target.value)} aria-label="Fact to remember" />
        <button className="go go-sm" onClick={() => void saveFact()}>Save</button>
      </div>
    </div>
  );
}

function InboxPanel() {
  const [emails, setEmails] = React.useState<Email[]>([]);
  const [outbox, setOutbox] = React.useState<{ to: string; subject: string; via: string }[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [detail, setDetail] = React.useState<Email | null>(null);
  const [agentmail, setAgentmail] = React.useState<{ email?: string | null } | null>(null);
  const setOpen = useAppStore((s) => s.setStatusOpen);
  const pushToast = useAppStore((s) => s.pushToast);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.getInbox(); setEmails(d.emails || []); setOutbox((d.outbox || []) as { to: string; subject: string; via: string }[]); } catch { setEmails([]); setOutbox([]); }
    try { const h = await api.getHome() as { agentmail?: { email?: string | null } }; setAgentmail(h.agentmail || null); } catch { setAgentmail(null); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const draftReply = (e: Email) => {
    setOpen(false);
    window.location.hash = '#/chat';
    try { sessionStorage.setItem('lm-discuss', `Re: ${e.subject || 'message'} — `); } catch { /* ignore */ }
    setTimeout(() => { try { const inp = document.getElementById('chat-input') as HTMLInputElement | null; if (inp) { inp.value = `Re: ${e.subject || 'message'} — `; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); } } catch { /* ignore */ } }, 80);
  };
  const remind = async (e: Email) => { const r = await api.createSchedule({ kind: 'reminder', title: `Reply: ${e.subject || 'message'}`, body: String(e.body || '').slice(0, 500), schedule_kind: 'once' }) as unknown as { error?: string }; pushToast(r.error ? 'Failed' : 'Reminder set'); };
  return (
    <div>
      {agentmail?.email && (
        <div className="conn-detail" data-testid="status-inbox" style={{ marginBottom: 8 }}>
          <span className="small">Forward anything to <code>{agentmail.email}</code></span>
          <button className="secondary" style={{ marginLeft: 8 }} onClick={() => void navigator.clipboard?.writeText(agentmail.email || '')} aria-label="Copy Little Muse inbox address">Copy</button>
        </div>
      )}
      {loading && !emails.length ? <Skeleton lines={3} /> : emails.length === 0 ? <EmptyState message="No messages." /> : emails.map((e, idx) => (
        <div key={idx}>
          <button className="activity-row" aria-expanded={detail === e} onClick={() => setDetail(detail === e ? null : e)} style={{ width: '100%', cursor: 'pointer', textAlign: 'left' }}>
            <span className="activity-text"><span className="activity-title">{e.subject || '(no subject)'}</span><span className="activity-desc">{e.from_addr ?? ''}</span></span>
            <span className="activity-time">{timeShort(e.ts)}</span>
          </button>
          {detail === e && (
            <div className="conn-detail">
              <div className="email-body" data-testid="email-body" style={{ fontSize: 14 }}>{e.body || '(empty body)'}</div>
              <div className="actions">
                <button className="go go-sm" onClick={() => draftReply(e)}>Draft reply</button>
                <button className="secondary" onClick={() => void remind(e)}>Remind me</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {outbox.length > 0 && <div className="small" style={{ marginTop: 8 }}>Outbox: {outbox.length} message{outbox.length === 1 ? '' : 's'} sent.</div>}
    </div>
  );
}
