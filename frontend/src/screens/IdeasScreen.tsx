import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

const HEROES = [
  { emoji: '🎂', title: 'I can line up a birthday plan', body: 'Tell me who and when — I’ll pull options together for you to approve.' },
  { emoji: '🧾', title: 'I can track costs in a ledger', body: 'I pull replies from email and hand you a running ledger.' },
  { emoji: '🗓️', title: 'I can block focus time', body: 'I match open promises against your calendar and draft time blocks.' },
];

const TILES = [
  { emoji: '🍝', label: 'Plan a family meal week' },
  { emoji: '✈️', label: 'Track flight prices' },
  { emoji: '🏠', label: 'Household task list' },
  { emoji: '🎉', label: 'Party planner' },
  { emoji: '💰', label: 'Budget check-in' },
  { emoji: '📚', label: 'Reading list tracker' },
  { emoji: '⛹️', label: 'Sleep routine plan' },
  { emoji: '🏃', label: 'Training plan' },
];

type Idea = { id: number; title: string; body: string; kind: string; status: string };

export function IdeasScreen() {
  const [ideas, setIdeas] = React.useState<Idea[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [kind, setKind] = React.useState('reminder');
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listIdeas(); setIdeas(d.ideas || []); } catch { setIdeas([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const open = ideas.filter((i) => i.status === 'open');
  const done = ideas.filter((i) => i.status !== 'open');

  const accept = async (id: number) => { try { await api.acceptIdea(id); pushToast('Idea accepted.'); await load(); } catch { /* ignore */ } };
  const dismiss = async (id: number) => { try { await api.dismissIdea(id); await load(); } catch { /* ignore */ } };

  const create = async () => {
    const t = title.trim(); if (!t) return;
    const r = await api.createIdea(t, body.trim(), kind) as { error?: string };
    if (r.error) { pushToast(r.error); return; }
    setTitle(''); setBody(''); await load();
  };

  return (
    <div className="page-scroll">
      <PageHeader title="Ideas" />
      <h3 className="section-label">You can…</h3>
      <div className="ideas-suggest" role="list" aria-label="Suggested starters">
        {HEROES.map((h) => (
          <div key={h.title} className="idea-hero" role="listitem">
            <span className="idea-emoji" aria-hidden="true">{h.emoji}</span>
            <div><strong>{h.title}</strong><span className="small">{h.body}</span></div>
          </div>
        ))}
      </div>

      <Card>
        <h3 className="card-title"><span className="dot dot-blue" aria-hidden="true" /> Your ideas</h3>
        <div className="small">Suggestions based on what I know</div>
        <div className="idea-list">
          {loading && !ideas.length ? <Skeleton lines={2} /> : !open.length && !done.length ? (
            <EmptyState message="No ideas yet — the agent will suggest some from memory." />
          ) : (
            <>
              {!open.length && <div className="empty">No open ideas — later ones appear below.</div>}
              {open.map((i) => (
                <div key={i.id} className="idea-row">
                  <div className="idea-head"><span className="idea-title">{i.title}</span><span className="idea-kind">{i.kind}</span></div>
                  <div className="idea-body">{i.body}</div>
                  <div className="actions idea-actions">
                    <button className="go" onClick={() => void accept(i.id)}>Accept</button>
                    <button className="secondary" onClick={() => void dismiss(i.id)}>Dismiss</button>
                  </div>
                </div>
              ))}
              {done.map((i) => (
                <div key={i.id} className="idea-done">{i.status === 'accepted' ? '✓ ' : '✕ '}{i.title}</div>
              ))}
            </>
          )}
        </div>
      </Card>

      <Card>
        <h3 className="card-title">New idea</h3>
        <div className="row"><input type="text" placeholder="e.g. Batch Saturday breakfasts" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Idea title" /></div>
        <div className="row"><input type="text" placeholder="Why it helps…" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Idea description" /></div>
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Idea kind">
            <option value="reminder">Reminder</option><option value="task">Task</option><option value="approval">Approval</option><option value="memory">Memory</option>
          </select>
          <button className="go" onClick={() => void create()}>Add</button>
        </div>
      </Card>

      <h3 className="section-label">Try asking</h3>
      <div className="tiles" role="list" aria-label="Example requests">
        {TILES.map((t) => (
          <button key={t.label} className="tile" role="listitem" onClick={() => { setTitle(t.label); }}>
            <span className="tile-emoji" aria-hidden="true">{t.emoji}</span><span>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
