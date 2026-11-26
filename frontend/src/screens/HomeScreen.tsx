import React from 'react';
import { Skeleton, SectionLabel, ListGroup, ListRow } from '../components/ui';
import { fmtMoney } from '../store/store';
import { Avatar } from '../avatar/Avatar';
import * as api from '../api';

type HomeData = {
  briefing?: { text?: string } | null;
  due_now?: { id: number; title: string; kind: string; next_run: number }[];
  due_today?: { id: number; title: string; kind: string; next_run: number }[];
  approvals?: { pending_count: number };
  feed?: { title: string }[];
  goals?: { id: number; title: string; progress: number }[];
  budget?: { spent: number; abs_cap?: number; hard_stop?: number; projected_days: number | null; cache_hit_pct: number };
};

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function HomeScreen() {
  const [data, setData] = React.useState<HomeData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const go = React.useCallback((r: string) => { window.location.hash = `#/${r}`; }, []);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const d = await api.getHome() as HomeData;
        if (alive) setData(d);
      } catch { if (alive) setData(null); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, []);

  if (loading && !data) {
    return (
      <div className="page-scroll">
        <h1 className="tab-title">{greeting()}</h1>
        <Skeleton lines={3} />
      </div>
    );
  }

  const briefingText = (data?.briefing?.text || '').replace(/\s*\(mock briefing\)/gi, '').trim();
  const due = data?.due_now?.length ? data.due_now : data?.due_today || [];
  const todayRows = due.slice(0, 3);
  const pending = data?.approvals?.pending_count ?? 0;
  const feed = (data?.feed || []).slice(0, 2);
  const goals = data?.goals || [];
  const b = data?.budget || { spent: 0, abs_cap: 0, hard_stop: 0, projected_days: null, cache_hit_pct: 0 };
  const cap = b.abs_cap || b.hard_stop || 0;
  const pct = cap ? Math.min(100, (100 * b.spent) / cap) : 0;
  const dateStr = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div className="page-head-text">
          <h1 className="tab-title">{greeting()}</h1>
          <p className="page-subtitle">{dateStr}</p>
        </div>
        <div className="page-head-actions"><Avatar size="sm" /></div>
      </div>

      {(briefingText || todayRows.length > 0) && (
        <>
          <SectionLabel>Today</SectionLabel>
          <ListGroup>
            {briefingText && <div style={{ padding: '14px 16px', fontSize: 16, lineHeight: 1.45 }}>{briefingText}</div>}
            {todayRows.map((i) => (
              <ListRow
                key={i.id}
                leading={<span className="dot dot-green" aria-hidden="true" />}
                title={i.title}
                subtitle={i.kind}
                trailing={<span>{i.next_run ? new Date(i.next_run * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</span>}
                onClick={() => go('reminders')}
              />
            ))}
          </ListGroup>
        </>
      )}

      {pending > 0 && (
        <>
          <SectionLabel right={<button className="link-btn" onClick={() => go('inbox')}>View inbox</button>}>Needs you</SectionLabel>
          <ListGroup>
            <ListRow
              leading={<span className="dot dot-blue" aria-hidden="true" />}
              title={`${pending} approval${pending === 1 ? '' : 's'} waiting`}
              subtitle="Review before anything changes"
              onClick={() => go('inbox')}
            />
          </ListGroup>
        </>
      )}

      {goals.length > 0 && (
        <>
          <SectionLabel right={<button className="link-btn" onClick={() => go('goals')}>All goals</button>}>Goals</SectionLabel>
          <ListGroup>
            {goals.slice(0, 3).map((g) => (
              <ListRow
                key={g.id}
                leading={<span className="list-trailing" style={{ fontWeight: 600 }}>{g.progress}%</span>}
                title={g.title}
                trailing={<span className="goalbar" style={{ width: 72, margin: 0 }}><span style={{ width: `${g.progress}%`, display: 'block', height: '100%', background: 'var(--green)', borderRadius: 2 }} /></span>}
                onClick={() => go('goals')}
              />
            ))}
          </ListGroup>
        </>
      )}

      {feed.length > 0 && (
        <>
          <SectionLabel right={<button className="link-btn" onClick={() => go('feed')}>All feed</button>}>Latest from Feed</SectionLabel>
          <ListGroup>
            {feed.map((f, idx) => (
              <ListRow key={idx} title={f.title} onClick={() => go('feed')} />
            ))}
          </ListGroup>
        </>
      )}

      <SectionLabel>Budget</SectionLabel>
      <ListGroup>
        <ListRow
          title={`${fmtMoney(b.spent)} of ${fmtMoney(cap)}`}
          subtitle={`${Number(b.cache_hit_pct || 0).toFixed(0)}% cached`}
          trailing={
            <span className="budget-ring" aria-hidden="true" style={{ marginLeft: 0 }}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><circle className="ring-bg" cx="12" cy="12" r="9" /><circle className="ring-fg" cx="12" cy="12" r="9" strokeDasharray="56.55" strokeDashoffset={String(56.55 * (1 - pct / 100))} /></svg>
            </span>
          }
          onClick={() => go('budget')}
        />
      </ListGroup>
    </div>
  );
}
