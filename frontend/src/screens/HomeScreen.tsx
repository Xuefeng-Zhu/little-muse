import React from 'react';
import { Skeleton, SectionLabel, ListGroup, ListRow } from '../components/ui';
import { fmtMoney, useAppStore } from '../store/store';

function useAppStatus() {
  const status = useAppStore((s) => s.status);
  const streaming = useAppStore((s) => s.streaming);
  return { text: streaming ? 'Working…' : status.text, working: streaming || status.statusKind === 'running' };
}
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
  agentmail?: { configured?: boolean; email?: string | null };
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
  const [ask, setAsk] = React.useState('');
  const status = useAppStatus();
  const openStatusTab = useAppStore((s) => s.openStatusTab);
  const setDiscoverTab = useAppStore((s) => s.setDiscoverTab);
  const setSettingsSection = useAppStore((s) => s.setSettingsSection);
  const go = React.useCallback((r: string) => {
    if (r === 'reminders') { openStatusTab('activity', 'scheduled'); return; }
    if (r === 'feed') { setDiscoverTab('feed'); window.location.hash = '#/discover/feed'; return; }
    if (r === 'inbox') { openStatusTab('inbox'); return; }
    if (r === 'budget') { setSettingsSection('Budget'); window.location.hash = '#/settings'; return; }
    window.location.hash = `#/${r}`;
  }, [openStatusTab, setDiscoverTab, setSettingsSection]);
  const askChat = React.useCallback(() => {
    const text = ask.trim();
    if (!text) return;
    try { sessionStorage.setItem('lm-discuss', text); } catch { /* ignore */ }
    go('chat');
    setAsk('');
  }, [ask, go]);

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
      {briefingText && <p className="briefing-line" data-testid="home-briefing">{briefingText}</p>}

      <div className="home-dash" data-testid="home-dash">
        <div className="home-main">
          {todayRows.length > 0 && (
            <section className="home-today" aria-label="Today">
              <SectionLabel>Today</SectionLabel>
              <ListGroup>
                {todayRows.map((i) => (
                  <ListRow
                    key={i.id}
                    leading={<span className="dot dot-green" aria-hidden="true" />}
                    title={i.title}
                    subtitle={i.kind}
                    trailing={<span className="today-time">{i.next_run ? new Date(i.next_run * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</span>}
                    onClick={() => go('reminders')}
                  />
                ))}
              </ListGroup>
            </section>
          )}

          {goals.length > 0 && (
            <section className="home-goals" aria-label="Goals">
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
            </section>
          )}

          {feed.length > 0 && (
            <section className="home-feed" aria-label="Latest from Feed">
              <SectionLabel right={<button className="link-btn" onClick={() => go('feed')}>All feed</button>}>Latest from Feed</SectionLabel>
              <ListGroup>
                {feed.map((f, idx) => (
                  <ListRow key={idx} title={f.title} onClick={() => go('feed')} />
                ))}
              </ListGroup>
            </section>
          )}
        </div>

        <div className="home-side" data-testid="home-side">
          <section className="card home-ava-card" aria-label="Little Muse" data-testid="home-agent-card">
            <Avatar size="sm" />
            <span className="agent-text">
              <span className="agent-name">Little Muse</span>
              <span className="agent-status"><span className={`status-dot${status.working ? ' working' : ''}`} aria-hidden="true" /><span>{status.text}</span></span>
            </span>
          </section>
          {data?.agentmail?.configured && data.agentmail.email && (
            <section className="card home-inbox" aria-label="Little Muse inbox" data-testid="home-inbox">
              <span className="small">Forward anything to <code data-testid="home-inbox-email">{data.agentmail.email}</code></span>
              <button className="secondary" onClick={() => void navigator.clipboard?.writeText(data.agentmail?.email || '')} aria-label="Copy Little Muse inbox address">Copy</button>
            </section>
          )}
          <form className="home-ask" data-testid="home-ask" onSubmit={(e) => { e.preventDefault(); askChat(); }}>
            <input type="text" placeholder="Ask Little Muse…" aria-label="Ask Little Muse" value={ask} onChange={(e) => setAsk(e.target.value)} />
            <button type="submit" className="go home-ask-send" data-testid="home-ask-send" disabled={!ask.trim()}>Ask</button>
          </form>

          {pending > 0 && (
            <section className="home-needs" aria-label="Needs you">
              <SectionLabel right={<button className="link-btn" onClick={() => go('inbox')}>View inbox</button>}>Needs you</SectionLabel>
              <ListGroup>
                <ListRow
                  leading={<span className="dot dot-blue" aria-hidden="true" />}
                  title={`${pending} approval${pending === 1 ? '' : 's'} waiting`}
                  subtitle="Review before anything changes"
                  onClick={() => go('inbox')}
                />
              </ListGroup>
            </section>
          )}

          <section className="home-budget" aria-label="Budget">
            <SectionLabel>Budget</SectionLabel>
            <ListGroup>
              <ListRow
                title={`${fmtMoney(b.spent)} of ${fmtMoney(cap)}`}
                subtitle={`${Number(b.cache_hit_pct || 0).toFixed(0)}% cached`}
                trailing={
                  <span className="budget-ring-sm" data-testid="home-budget-ring" role="img" aria-label={`Budget ${pct.toFixed(0)}% used`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle className="ring-bg" cx="12" cy="12" r="9" /><circle className="ring-fg" cx="12" cy="12" r="9" strokeDasharray="56.55" strokeDashoffset={String(56.55 * (1 - pct / 100))} /></svg>
                  </span>
                }
                onClick={() => go('budget')}
              />
            </ListGroup>
          </section>
        </div>
      </div>
    </div>
  );
}
