import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader, ListRow } from '../components/ui';
import * as api from '../api';

type Item = { id: number; kind: string; title: string; status: string; schedule_kind: string; next_run: number };
type Delivery = { ts: number; kind: string; title: string; note?: string; late?: boolean };

function timeShort(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const today = new Date().toDateString() === d.toDateString();
  if (today) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function fmtNextRun(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const dayMs = 24 * 3600 * 1000;
  const diffDays = Math.round((startOf(d).getTime() - startOf(now).getTime()) / dayMs);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (diffDays <= 0) return `Today ${t}`;
  if (diffDays === 1) return `Tomorrow ${t}`;
  if (diffDays < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
}

export function RemindersScreen() {
  const [items, setItems] = React.useState<Item[]>([]);
  const [deliveries, setDeliveries] = React.useState<Delivery[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [detail, setDetail] = React.useState<Item | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [nl, setNl] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [kind, setKind] = React.useState('reminder');
  const [sched, setSched] = React.useState('once');
  const [when, setWhen] = React.useState('');
  const [time, setTime] = React.useState('');
  const [weekday, setWeekday] = React.useState('');
  const [cron, setCron] = React.useState('');
  const [deliveriesCollapsed, setDeliveriesCollapsed] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      await api.tickSchedule().catch(() => null);
      const [d, s] = await Promise.all([
        api.listReminders().catch(() => ({ deliveries: [] })),
        api.listSchedule().catch(() => ({ items: [] })),
      ]);
      setDeliveries((d as { deliveries: Delivery[] }).deliveries || []);
      setItems((s as { items: Item[] }).items || []);
    } finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated with the first reminder.
  React.useEffect(() => {
    if (loading || detail || !items.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    setDetail(items[0] as Item);
  }, [loading, items, detail]);

  React.useEffect(() => {
    if (detail) {
      const found = items.find((i) => i.id === detail.id);
      if (found) setDetail(found);
    }
  }, [items, detail?.id]);

  const createFromNl = async () => {
    const text = nl.trim() || title.trim();
    if (!text) return;
    // Natural-language path: existing endpoint parses the title/body; we also
    // allow a manual time picker to set run_at.
    const r = await api.createSchedule({
      kind, title: text, body: body.trim(), schedule_kind: sched,
      run_at: when ? new Date(when).toISOString() : null,
      time_of_day: time.trim() || null,
      weekday: weekday.trim() ? Number(weekday) : null,
      cron: cron.trim() || null,
    }) as { error?: string };
    if (r.error) { alert(r.error); return; }
    setNl(''); setTitle(''); setBody(''); setWhen(''); setTime(''); setWeekday(''); setCron('');
    setCreateOpen(false);
    await load();
  };

  const now = Date.now() / 1000;
  // Each item lives in exactly one section: automations first, then recurring
  // (daily/weekly/cron), then one-off reminders by due date (Today/Upcoming).
  const automations = items.filter((i) => i.status === 'active' && i.kind === 'automation');
  const autoIds = new Set(automations.map((i) => i.id));
  const recurring = items.filter((i) => i.status === 'active' && !autoIds.has(i.id) && ['daily', 'weekly', 'cron'].includes(i.schedule_kind));
  const recIds = new Set(recurring.map((i) => i.id));
  const once = items.filter((i) => i.status === 'active' && !autoIds.has(i.id) && !recIds.has(i.id));
  const todayItems = once.filter((i) => i.next_run && (i.next_run - now) < 24 * 3600 && (i.next_run - now) >= 0);
  const upcoming = once.filter((i) => ((i.next_run - now) >= 24 * 3600 || !i.next_run));
  const inactive = items.filter((i) => i.status !== 'active');

  const renderRows = (list: Item[]) => list.length ? (
    <ListGroup>
      <div id={list === todayItems ? 'rem-list' : undefined}>
        {list.map((i) => (
          <ListRow
            key={i.id}
            title={i.title}
            subtitle={fmtNextRun(i.next_run) || `${i.kind} · ${i.schedule_kind}`}
            trailing={<span className={`pill${i.status !== 'active' ? ' pill-off' : ''}`}>{i.status}</span>}
            onClick={() => setDetail(i)}
          />
        ))}
      </div>
    </ListGroup>
  ) : <ListGroup><div style={{ padding: 4 }}><EmptyState message="Nothing here yet." /></div></ListGroup>;

  const listPane = (
    <>
      {loading && !items.length ? <Skeleton lines={3} /> : (
        <>
          <SectionLabel>Today</SectionLabel>
          {renderRows(todayItems)}
          <SectionLabel>Upcoming</SectionLabel>
          {renderRows(upcoming)}
          {recurring.length > 0 && (<><SectionLabel>Recurring</SectionLabel>{renderRows(recurring)}</>)}
          {automations.length > 0 && (<><SectionLabel>Automations</SectionLabel>{renderRows(automations)}</>)}
          {inactive.length > 0 && (<><SectionLabel>Done</SectionLabel>{renderRows(inactive)}</>)}
          <button className="dash-toggle" aria-expanded={!deliveriesCollapsed} onClick={() => setDeliveriesCollapsed((c) => !c)}>
            <span>Recent deliveries{deliveries.length ? ` · ${deliveries.length}` : ''}</span>
            <span aria-hidden="true">{deliveriesCollapsed ? 'Show' : 'Hide'}</span>
          </button>
          {!deliveriesCollapsed && (
          <ListGroup>
            <div id="rem-deliveries">
              {deliveries.length ? deliveries.map((x, idx) => (
                <div key={idx} className="list-row">
                  <span className="list-main">
                    <span className="list-title">{x.title}</span>
                    <span className="list-sub">{x.kind} · {x.note || ''}</span>
                  </span>
                  <span className="list-trailing">{timeShort(x.ts)}{x.late && <span className="pill late">late</span>}</span>
                </div>
              )) : <div className="small" style={{ padding: 12 }}>No deliveries yet.</div>}
            </div>
          </ListGroup>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="page-scroll">
      <PageHeader title="Reminders" wide subtitle={items.length ? `${items.filter((i) => i.status === 'active').length} active` : undefined} actionLabel="+" onAction={() => setCreateOpen(true)} />
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">
          {detail ? <ReminderBody item={detail} onChange={load} /> : <EmptyState message={items.length ? 'Select a reminder to see details.' : 'No reminders yet.'} actionLabel={items.length ? undefined : 'New reminder'} onAction={items.length ? undefined : () => setCreateOpen(true)} />}
        </div>
      </div>

      <Sheet open={!!detail} onClose={() => setDetail(null)} label="Reminder detail" wrapClassName="detail-sheet-wrap">
        {detail && <ReminderBody item={detail} onChange={load} onClose={() => setDetail(null)} />}
      </Sheet>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} label="New reminder">
        <SheetHeader title="New reminder" onClose={() => setCreateOpen(false)} onSave={() => void createFromNl()} />
        <label className="form-label" htmlFor="rem-nl">Remind me to…</label>
        <input id="rem-nl" type="text" placeholder="e.g. Remind me to pick up the cake tomorrow at 5pm" value={nl} onChange={(e) => setNl(e.target.value)} aria-label="Natural language reminder" />
        <label className="form-label" htmlFor="rem-title">Title</label>
        <input id="rem-title" type="text" placeholder="Title (e.g. Pick up the cake)" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Reminder title" />
        <label className="form-label" htmlFor="rem-body">Message</label>
        <input id="rem-body" type="text" placeholder="Message or automation prompt" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Reminder body" />
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="reminder">Reminder</option><option value="task">Recurring task</option><option value="automation">Automation</option>
          </select>
          <select value={sched} onChange={(e) => setSched(e.target.value)} aria-label="Schedule">
            <option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="cron">Cron</option>
          </select>
        </div>
        <label className="form-label" htmlFor="rem-when">First run</label>
        <input id="rem-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="First run" />
        <div className="row">
          <input type="text" placeholder="Time of day HH:MM (daily/weekly)" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time of day" />
          <input type="text" placeholder="Weekday 0-6 Mon=0 (weekly)" value={weekday} onChange={(e) => setWeekday(e.target.value)} aria-label="Weekday" />
        </div>
        <input type="text" placeholder="Cron, e.g. 0 9 * * 1 (Mondays 9am)" value={cron} onChange={(e) => setCron(e.target.value)} aria-label="Cron" style={{ marginTop: 8 }} />
      </Sheet>
    </div>
  );
}

function ReminderBody({ item, onChange, onClose }: { item: Item; onChange: () => Promise<void>; onClose?: () => void }) {
  return (
    <div>
      {onClose && <SheetHeader title="Reminder" onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{item.title}</h2>
      <p className="small">#{item.id} · {item.kind} · {item.schedule_kind} · {item.status}</p>
      <p className="small">Next: {item.next_run ? new Date(item.next_run * 1000).toLocaleString() : '—'}</p>
      {item.status === 'active' && (
        <div className="actions">
          <button className="secondary" onClick={() => void api.cancelSchedule(item.id).then(onChange)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
