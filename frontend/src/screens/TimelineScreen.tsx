import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Ev = { ts: number; kind: string; summary: string };

export function TimelineScreen() {
  const [events, setEvents] = React.useState<Ev[]>([]);
  const [cp, setCp] = React.useState<{ id: number; label: string; ts: number } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [status, setStatus] = React.useState('');
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.getTimeline(100);
      setEvents(d.events || []);
      setCp(d.checkpoint ?? null);
      setStatus(d.checkpoint ? `Latest checkpoint #${d.checkpoint.id}: ${d.checkpoint.label} (${new Date(d.checkpoint.ts * 1000).toISOString().slice(0, 19).replace('T', ' ')})` : 'No checkpoints yet.');
    } catch { setEvents([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const checkpoint = async () => { await api.makeCheckpoint(); pushToast('Snapshot saved.'); await load(); };
  const undo = async () => {
    const d = await api.undoTimeline();
    setStatus(d.error ? String(d.error) : `Restored checkpoint #${d.restored?.id}.`);
    await load();
  };

  const canUndo = !!(cp && events.length);

  return (
    <div className="page-scroll">
      <PageHeader title="Timeline" />
      <Card>
        <div className="actions">
          <button className="go" onClick={() => void checkpoint()}>Snapshot data</button>
          <button className="secondary" onClick={() => void undo()} disabled={!canUndo}>Undo last change</button>
        </div>
        <div className="small" style={{ marginTop: 8 }}>{status}</div>
        {loading && !events.length ? <Skeleton lines={4} /> : !events.length ? (
          <EmptyState message="No events yet." />
        ) : (
          <div className="tl-wrap">
            {events.map((e, idx) => (
              <div key={`${e.ts}-${idx}`} className="tl-item">
                <span className="tl-dot" aria-hidden="true" />
                <div className="tl-time">{new Date(e.ts * 1000).toISOString().slice(0, 19).replace('T', ' ')} · {e.kind}</div>
                <div className="tl-summary">{e.summary}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
