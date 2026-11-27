import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader, Button } from '../components/ui';
import * as api from '../api';

type Goal = { id: number; title: string; description: string; progress: number; status: string; milestones: { id: number; title: string; done: boolean }[] };

const CATEGORIES = ['Health', 'Relationships', 'Finance', 'Career', 'Interests', 'Productivity', 'Other'];

export function GoalsScreen() {
  const [goals, setGoals] = React.useState<Goal[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [expanded, setExpanded] = React.useState(false);
  const [detail, setDetail] = React.useState<Goal | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [desc, setDesc] = React.useState('');
  const [category, setCategory] = React.useState('Health');

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listGoals(); setGoals(d.goals || []); } catch { setGoals([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated with the first goal.
  React.useEffect(() => {
    if (loading || detail || !goals.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    setDetail(goals[0] as Goal);
  }, [loading, goals, detail]);

  React.useEffect(() => {
    if (detail) {
      const g = goals.find((x) => x.id === detail.id);
      if (g) setDetail(g);
    }
  }, [goals, detail?.id]);

  const toggle = async (g: Goal) => {
    await api.setGoalProgress(g.id, g.progress >= 100 ? 0 : 100);
    await load();
  };

  const toggleMilestone = async (g: Goal, m: { id: number; done: boolean }) => {
    if (m.done) await api.milestoneReopen(g.id, m.id); else await api.milestoneDone(g.id, m.id);
    await load();
  };

  const addGoal = async () => {
    const t = title.trim(); if (!t) return;
    const prefix = category && category !== 'Other' ? `[${category}] ` : '';
    const r = await api.createGoal(prefix + t, desc.trim()) as { error?: string };
    if (r.error) return;
    setTitle(''); setDesc(''); setCreateOpen(false); await load();
  };

  const tracking = goals.filter((g) => g.status !== 'done');
  const done = goals.filter((g) => g.status === 'done');

  const renderRows = (items: Goal[]) => items.map((g) => {
    const isDone = g.progress >= 100;
    const next = (g.milestones || []).find((m) => !m.done);
    return (
      <div key={g.id} className={`list-row${detail?.id === g.id ? ' is-selected' : ''}`}>
        <button className={`row-check${isDone ? ' checked' : ''}`} role="checkbox" aria-checked={isDone} aria-label={`${isDone ? 'Reopen ' : 'Complete '}${g.title}`} onClick={() => void toggle(g)}>
          {isDone ? '✓' : ''}
        </button>
        <span className="list-main">
          <button type="button" className="list-title list-title-btn" aria-label={`Open ${g.title}`} onClick={() => setDetail(g)}>{g.title}</button>
          <span className="list-sub">{next ? `Next: ${next.title}` : g.description || `${g.progress}% complete`}</span>
          <span className="goalbar" style={{ marginTop: 6 }}><div style={{ width: `${g.progress}%` }} /></span>
        </span>
      </div>
    );
  });

  return (
    <div className="page-scroll">
      <PageHeader title="Goals" subtitle={goals.length ? `${tracking.length} active · ${done.length} done` : undefined} actionLabel="+" onAction={() => setCreateOpen(true)} />

      <div className="two-pane">
        <div className="two-pane-list" id="goal-list">
          {loading && !goals.length ? <Skeleton lines={3} /> : !goals.length ? (
            <ListGroup><div style={{ padding: 4 }}><EmptyState message="No goals yet." actionLabel="New goal" onAction={() => setCreateOpen(true)} /></div></ListGroup>
          ) : (
            <>
              {tracking.length > 0 && (
                <>
                  <SectionLabel>Tracking</SectionLabel>
                  <ListGroup>{renderRows(expanded ? tracking : tracking.slice(0, 3))}</ListGroup>
                  {tracking.length > 3 && (
                    <button className="more-row" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                      {expanded ? 'Show fewer' : `Show ${tracking.length - 3} more`}
                    </button>
                  )}
                </>
              )}
              {done.length > 0 && (
                <>
                  <SectionLabel>Goals</SectionLabel>
                  <ListGroup>{renderRows(done)}</ListGroup>
                </>
              )}
            </>
          )}
        </div>
        <div className="two-pane-detail">
          {detail ? <GoalDetailBody goal={detail} onChange={load} onToggleMilestone={toggleMilestone} onDeleted={() => { setDetail(null); void load(); }} /> : <EmptyState message={goals.length ? 'Select a goal to view.' : 'No goals yet.'} actionLabel={goals.length ? undefined : 'New goal'} onAction={goals.length ? undefined : () => setCreateOpen(true)} />}
        </div>
      </div>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} label="New goal">
        <SheetHeader title="New goal" onClose={() => setCreateOpen(false)} onSave={() => void addGoal()} />
        <span className="form-label" id="goal-cat-label">Category</span>
        <div className="chip-row" role="radiogroup" aria-labelledby="goal-cat-label">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" className="chip" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
        <label className="form-label" htmlFor="goal-title">Title</label>
        <input id="goal-title" type="text" placeholder="Goal title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Goal title" />
        <label className="form-label" htmlFor="goal-desc">Description</label>
        <input id="goal-desc" type="text" placeholder="Optional description" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Goal description" />
      </Sheet>

      <GoalDetail goal={detail} onClose={() => setDetail(null)} onChange={load} onToggleMilestone={toggleMilestone} onDeleted={() => { setDetail(null); void load(); }} />
    </div>
  );
}

function GoalDetail({ goal, onClose, onChange, onToggleMilestone, onDeleted }: { goal: Goal | null; onClose: () => void; onChange: () => Promise<void>; onToggleMilestone: (g: Goal, m: { id: number; done: boolean }) => Promise<void>; onDeleted: () => void }) {
  if (!goal) return <Sheet open={false} onClose={onClose} label="Goal detail">{null}</Sheet>;
  return (
    <Sheet open={!!goal} onClose={onClose} label={`Goal ${goal.title}`} wrapClassName="detail-sheet-wrap">
      <SheetHeader title={goal.title} onClose={onClose} />
      <GoalDetailBody goal={goal} onChange={onChange} onToggleMilestone={onToggleMilestone} onDeleted={onDeleted} />
    </Sheet>
  );
}

function GoalDetailBody({ goal, onChange, onToggleMilestone, onDeleted }: { goal: Goal; onChange: () => Promise<void>; onToggleMilestone: (g: Goal, m: { id: number; done: boolean }) => Promise<void>; onDeleted: () => void }) {
  const [msTitle, setMsTitle] = React.useState('');
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  React.useEffect(() => { setConfirmDelete(false); }, [goal?.id]);
  const [progress, setProgress] = React.useState(0);
  React.useEffect(() => { if (goal) setProgress(goal.progress); }, [goal?.id, goal?.progress]);
  const calc = goal.milestones?.length ? Math.round(((goal.milestones.filter((m) => m.done).length) / goal.milestones.length) * 100) : goal.progress;
  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{goal.title}</h2>
      <p className="small">{goal.description || 'No description.'}</p>
      <div className="form-label">Progress · {goal.progress}%</div>
      <div className="goalbar"><div style={{ width: `${goal.progress}%` }} /></div>
      <div className="form-label">Milestones{goal.milestones?.length ? ` · ${calc}%` : ''}</div>
      <ListGroup>
        {(goal.milestones || []).map((m) => (
          <div key={m.id} className="list-row" style={{ minHeight: 48 }}>
            <button className={`row-check${m.done ? ' checked' : ''}`} role="checkbox" aria-checked={m.done} aria-label={`${m.done ? 'Reopen ' : 'Complete '}${m.title}`} onClick={() => void onToggleMilestone(goal, m)}>{m.done ? '✓' : ''}</button>
            <span className="list-main"><span className="list-title" style={{ fontWeight: m.done ? 400 : 600, textDecoration: m.done ? 'line-through' : 'none' }}>{m.title}</span></span>
          </div>
        ))}
        {(goal.milestones || []).length === 0 && <div className="small" style={{ padding: 12 }}>No milestones yet.</div>}
      </ListGroup>
      <div className="row">
        <input type="text" placeholder="New milestone…" value={msTitle} onChange={(e) => setMsTitle(e.target.value)} aria-label="New milestone" />
        <button className="go go-sm" onClick={async () => { if (!msTitle.trim()) return; await api.addMilestone(goal.id, msTitle.trim()); setMsTitle(''); await onChange(); }}>Add</button>
      </div>
      <label className="form-label" htmlFor="goal-prog">Set progress</label>
      <div className="prog-row">
        <input id="goal-prog" className="prog-slider" type="range" min={0} max={100} value={progress} onChange={(e) => setProgress(Number(e.target.value))} aria-label="Progress" style={{ '--fill': `${progress}%` } as React.CSSProperties} />
        <span>{progress}%</span>
        <Button variant="primary" size="sm" onClick={async () => { await api.setGoalProgress(goal.id, progress); await onChange(); }}>Set</Button>
      </div>
      <div className="goal-delete-zone">
        {confirmDelete ? (
          <div className="goal-delete-confirm">
            <span className="small">Delete this goal for good?</span>
            <Button variant="destructive" size="sm" ariaLabel="Confirm delete" onClick={async () => { try { await api.deleteGoal(goal.id); onDeleted(); } catch { /* error handler */ } }}>Confirm delete</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          </div>
        ) : (
          <Button variant="destructive" ariaLabel="Delete goal" onClick={() => setConfirmDelete(true)}>Delete goal</Button>
        )}
      </div>
    </div>
  );
}
