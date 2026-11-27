import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Ev = { ts: number; kind: string; summary: string };

function dayLabel(ts: number): string {
  const d = new Date(ts * 1000);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'Today';
  const y = new Date(today.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}
function timeShort(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function TimelineScreen() {
  const [events, setEvents] = React.useState<Ev[]>([]);
  const [cp, setCp] = React.useState<{ id: number; label: string; ts: number } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [status, setStatus] = React.useState('');
  const [, setBusy] = React.useState(false);
  const [selKey, setSelKey] = React.useState<string | null>(null);
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.getTimeline(100);
      setEvents(d.events || []);
      setCp(d.checkpoint ?? null);
      setStatus(d.checkpoint ? `Latest checkpoint #${d.checkpoint.id}: ${d.checkpoint.label}` : 'No checkpoints yet.');
    } catch { setEvents([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated with the latest event.
  React.useEffect(() => {
    if (loading || selKey || !events.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    const first = events[0] as Ev;
    setSelKey(`${first.ts}-0`);
  }, [loading, events, selKey]);

  const checkpoint = async () => { setBusy(true); try { await api.makeCheckpoint(); pushToast('Snapshot saved.'); await load(); } finally { setBusy(false); } };
  const undo = async () => {
    const d = await api.undoTimeline();
    setStatus(d.error ? String(d.error) : `Restored checkpoint #${d.restored?.id}.`);
    await load();
  };

  const canUndo = !!(cp && events.length);

  const groups: { label: string; items: Ev[] }[] = [];
  for (const e of events) {
    const last = groups[groups.length - 1];
    if (last && last.label === dayLabel(e.ts)) last.items.push(e);
    else groups.push({ label: dayLabel(e.ts), items: [e] });
  }

  const selectedEv = React.useMemo(() => {
    for (const g of groups) {
      for (let idx = 0; idx < g.items.length; idx++) {
        if (`${g.items[idx]?.ts}-${idx}` === selKey) return g.items[idx] as Ev;
      }
    }
    return null;
  }, [groups, selKey]);

  const listPane = (
    <>
      {loading && !events.length ? <Skeleton lines={4} /> : !events.length ? (
        <ListGroup><div style={{ padding: 4 }}><EmptyState message="No events yet." actionLabel="Snapshot data" onAction={() => void checkpoint()} /></div></ListGroup>
      ) : (
        <>
          {canUndo && (
            <div style={{ maxWidth: 'var(--content-max)', margin: '0 auto 8px', width: '100%', textAlign: 'right' }}>
              <button className="link-btn" onClick={() => void undo()}>Undo last change</button>
            </div>
          )}
          {groups.map((g) => (
            <React.Fragment key={g.label}>
              <SectionLabel>{g.label}</SectionLabel>
              <ListGroup>
                {g.items.map((e, idx) => {
                  const key = `${e.ts}-${idx}`;
                  return (
                  <div key={key} className={`list-row${selKey === key ? ' is-selected' : ''}`} role="button" tabIndex={0} onClick={() => setSelKey(key)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSelKey(key); } }} style={{ minHeight: 56, cursor: 'pointer' }}>
                    <span className="list-leading" aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--blue)', margin: '0 13px' }} />
                    <span className="list-main">
                      <span className="list-title" style={{ fontWeight: 500, fontSize: 15 }}>{e.summary}</span>
                      <span className="list-sub">{e.kind}</span>
                    </span>
                    <span className="list-trailing">{timeShort(e.ts)}</span>
                    {canUndo && idx === 0 && groups.indexOf(g) === 0 && (
                      <button className="link-btn" style={{ flex: 'none' }} onClick={(ev) => { ev.stopPropagation(); void undo(); }}>Undo</button>
                    )}
                  </div>
                  );
                })}
              </ListGroup>
            </React.Fragment>
          ))}
        </>
      )}
    </>
  );

  const detailPane = selectedEv ? (
    <div>
      <p style={{ fontSize: 17, lineHeight: 1.5, margin: '0 0 8px' }}>{selectedEv.summary}</p>
      <p className="small">{selectedEv.kind} · {new Date(selectedEv.ts * 1000).toLocaleString()}</p>
      {cp && <p className="small" style={{ marginTop: 12 }}>Latest checkpoint #{cp.id}: {cp.label}{cp.ts ? ` · ${new Date(cp.ts * 1000).toLocaleString()}` : ''}</p>}
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="secondary" onClick={() => void checkpoint()}>Snapshot data</button>
        {canUndo && <button className="secondary" onClick={() => void undo()}>Undo last change</button>}
      </div>
    </div>
  ) : (
    <EmptyState message={events.length ? 'Select an event to view.' : 'No events yet.'} actionLabel={events.length ? undefined : 'Snapshot data'} onAction={events.length ? undefined : () => void checkpoint()} />
  );

  return (
    <div className="page-scroll">
      <PageHeader title="Timeline" subtitle={status || undefined} />
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">{detailPane}</div>
      </div>
    </div>
  );
}
