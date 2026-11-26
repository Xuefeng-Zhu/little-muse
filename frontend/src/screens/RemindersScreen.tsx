import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';

type Item = { id: number; kind: string; title: string; status: string; schedule_kind: string; next_run: number };
type Delivery = { ts: number; kind: string; title: string; note?: string; late?: boolean };

export function RemindersScreen() {
  const [items, setItems] = React.useState<Item[]>([]);
  const [deliveries, setDeliveries] = React.useState<Delivery[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [kind, setKind] = React.useState('reminder');
  const [sched, setSched] = React.useState('once');
  const [when, setWhen] = React.useState('');
  const [time, setTime] = React.useState('');
  const [weekday, setWeekday] = React.useState('');
  const [cron, setCron] = React.useState('');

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

  const create = async () => {
    const t = title.trim(); if (!t) return;
    const r = await api.createSchedule({
      kind, title, body: body.trim(), schedule_kind: sched,
      run_at: sched === 'once' && when ? new Date(when).toISOString() : null,
      time_of_day: time.trim() || null,
      weekday: weekday.trim() ? Number(weekday) : null,
      cron: cron.trim() || null,
    }) as { error?: string };
    if (r.error) { alert(r.error); return; }
    setTitle(''); setBody(''); setWhen(''); setTime(''); setWeekday(''); setCron('');
    await load();
  };

  return (
    <div className="page-scroll">
      <PageHeader title="Reminders" />
      <Card>
        <h3 className="card-title">New reminder / task / automation</h3>
        <div className="row"><input type="text" placeholder="Title (e.g. Pick up the cake)" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Reminder title" /></div>
        <div className="row"><input type="text" placeholder="Message or automation prompt" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Reminder body" /></div>
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="reminder">Reminder</option><option value="task">Recurring task</option><option value="automation">Automation</option>
          </select>
          <select value={sched} onChange={(e) => setSched(e.target.value)} aria-label="Schedule">
            <option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="cron">Cron</option>
          </select>
        </div>
        <div className="row"><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="First run" /></div>
        <div className="row"><input type="text" placeholder="Time of day HH:MM (daily/weekly)" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time of day" /></div>
        <div className="row"><input type="text" placeholder="Weekday 0-6 Mon=0 (weekly)" value={weekday} onChange={(e) => setWeekday(e.target.value)} aria-label="Weekday" /></div>
        <div className="row"><input type="text" placeholder="Cron, e.g. 0 9 * * 1 (Mondays 9am)" value={cron} onChange={(e) => setCron(e.target.value)} aria-label="Cron" /></div>
        <div className="row"><button className="go" onClick={() => void create()}>Create</button></div>
      </Card>
      <Card>
        <h3 className="card-title"><span className="dot dot-green" aria-hidden="true" /> Active</h3>
        <div id="rem-list">
          {loading && !items.length ? <Skeleton lines={2} /> : !items.length ? (
            <EmptyState message="No reminders yet — create one above." />
          ) : items.map((i) => (
            <div key={i.id} className="rem-row">
              <span>#{i.id} [{i.kind}/{i.schedule_kind}] </span><strong>{i.title}</strong>
              <span className="pill">{i.status}</span>
              <span className="pill">next {new Date(i.next_run * 1000).toISOString().slice(0, 16).replace('T', ' ')}</span>
              {i.status === 'active' && <button className="secondary" onClick={() => void api.cancelSchedule(i.id).then(load)}>Cancel</button>}
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h3 className="card-title">Recent deliveries</h3>
        <div id="rem-deliveries">
          {deliveries.length ? deliveries.map((x, idx) => (
            <div key={idx} className="outbox-row">{new Date(x.ts * 1000).toISOString().slice(0, 19).replace('T', ' ')} · {x.kind} · {x.title} · {x.note || ''}{x.late && <span className="pill late">late</span>}</div>
          )) : <div className="small">No deliveries yet.</div>}
        </div>
      </Card>
    </div>
  );
}
