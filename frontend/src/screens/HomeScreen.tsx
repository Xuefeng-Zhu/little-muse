import React from 'react';
import { Card, PageHeader, Skeleton } from '../components/ui';
import { fmtMoney, fmtRunway } from '../store/store';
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
        <PageHeader title="Home" />
        <Skeleton lines={3} />
      </div>
    );
  }

  const briefingText = (data?.briefing?.text || 'A quiet household day.').replace(/\s*\(mock briefing\)/gi, '').trim() || 'A quiet household day.';
  const due = data?.due_now?.length ? data.due_now : data?.due_today || [];
  const pending = data?.approvals?.pending_count ?? 0;
  const feed = data?.feed || [];
  const goals = data?.goals || [];
  const b = data?.budget || { spent: 0, abs_cap: 0, hard_stop: 0, projected_days: null, cache_hit_pct: 0 };
  const pct = b.hard_stop ? Math.min(100, (100 * b.spent) / b.hard_stop) : 0;

  return (
    <div className="page-scroll">
      <PageHeader title="Home" />
      <div className="briefing-card"><Card className="briefing"><div style={{ fontSize: 18, lineHeight: 1.5 }}>{briefingText}</div></Card></div>
      <div className="home-grid">
        <Card>
          <h3 className="card-title">Today</h3>
          <div className="card-body">
            {due.length ? due.map((i) => (
              <div key={i.id} className="home-row"><span className="home-row-title">{i.title}</span><span className="small">{i.kind}</span></div>
            )) : <div className="empty">Nothing due — enjoy the quiet.</div>}
          </div>
        </Card>
        <Card>
          <h3 className="card-title">Needs your call</h3>
          <div className="card-body">
            {pending > 0 ? (
              <div>{pending} waiting in the <button className="link-btn" style={{ display: 'inline', padding: 0 }} onClick={() => go('inbox')}>Inbox</button></div>
            ) : <div className="empty">No approvals waiting.</div>}
          </div>
        </Card>
        <Card>
          <h3 className="card-title">Latest feed</h3>
          <div className="card-body">
            {feed.length ? feed.slice(0, 3).map((f, idx) => (
              <div key={idx} className="home-row"><span className="home-row-title">{f.title}</span></div>
            )) : <div className="empty">No feed yet — generate one in the Feed tab.</div>}
            {feed.length > 0 && <button className="link-btn" onClick={() => go('feed')}>View feed →</button>}
          </div>
        </Card>
        <Card>
          <h3 className="card-title">Goals</h3>
          <div className="card-body">
            {goals.length ? goals.map((g) => (
              <div key={g.id}>
                <div className="home-goal-row"><span className="home-goal-name">{g.title}</span><span className="home-goal-pct">{g.progress}%</span></div>
                <div className="goalbar"><div style={{ width: `${g.progress}%` }} /></div>
              </div>
            )) : <div className="empty">No goals yet.</div>}
            {goals.length > 0 && <button className="link-btn" onClick={() => go('goals')}>View goals →</button>}
          </div>
        </Card>
        <Card>
          <h3 className="card-title">Budget</h3>
          <div className="card-body">
            <div className="home-budget-line">{fmtMoney(b.spent)} of {fmtMoney(b.abs_cap || b.hard_stop || 0)} used</div>
            <div className="bar"><div style={{ width: `${pct}%` }} /></div>
            <div className="small">Runway {fmtRunway(b.projected_days)} · Cache {Number(b.cache_hit_pct || 0).toFixed(0)}%</div>
            <button className="link-btn" onClick={() => go('budget')}>Details →</button>
          </div>
        </Card>
        <Card>
          <h3 className="card-title">Quick actions</h3>
          <div className="actions">
            <button className="go" onClick={() => go('chat')}>Chat</button>
            <button className="secondary" onClick={() => go('feed')}>Feed</button>
            <button className="secondary" onClick={() => go('ideas')}>Ideas</button>
            <button className="secondary" onClick={() => go('goals')}>Goals</button>
          </div>
        </Card>
      </div>
    </div>
  );
}
