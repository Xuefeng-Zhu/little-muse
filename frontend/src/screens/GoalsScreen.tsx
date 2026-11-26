import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';

type Goal = { id: number; title: string; description: string; progress: number; status: string; milestones: { id: number; title: string; done: boolean }[] };

export function GoalsScreen() {
  const [goals, setGoals] = React.useState<Goal[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [expanded, setExpanded] = React.useState(false);
  const [expandedId, setExpandedId] = React.useState<number | null>(null);
  const [showForm, setShowForm] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [desc, setDesc] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listGoals(); setGoals(d.goals || []); } catch { setGoals([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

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
    const r = await api.createGoal(t, desc.trim()) as { error?: string };
    if (r.error) return;
    setTitle(''); setDesc(''); setShowForm(false); await load();
  };

  const sections = [
    { key: 'tracking', dot: 'dot-green', label: 'Tracking', color: 'label-green', items: goals.filter((g) => g.status !== 'done') },
    { key: 'done', dot: 'dot-blue', label: 'Goals', color: 'label-blue', items: goals.filter((g) => g.status === 'done') },
  ];

  return (
    <div className="page-scroll">
      <PageHeader title="Goals" />
      <Card>
        <div id="goal-list">
          {loading && !goals.length ? <Skeleton lines={3} /> : !goals.length ? (
            <EmptyState message="No goals yet — set one below." />
          ) : sections.map((sec) => {
            if (!sec.items.length) return null;
            const VISIBLE = 3;
            const visible = sec.key === 'tracking' && !expanded ? sec.items.slice(0, VISIBLE) : sec.items;
            return (
              <React.Fragment key={sec.key}>
                <div className="goal-section-head"><span className={`dot ${sec.dot}`} aria-hidden="true" /><span className={sec.color}>{sec.label}</span></div>
                {visible.map((g) => {
                  const done = g.progress >= 100;
                  const next = (g.milestones || []).find((m) => !m.done);
                  const isOpen = expandedId === g.id;
                  return (
                    <div key={g.id}>
                      <div className="goal-row" onClick={() => setExpandedId(isOpen ? null : g.id)} role="button" aria-expanded={isOpen} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setExpandedId(isOpen ? null : g.id); }}>
                        <button className="goal-check" role="checkbox" aria-checked={done} aria-label={`${done ? 'Reopen ' : 'Complete '}${g.title}`} onClick={(e) => { e.stopPropagation(); void toggle(g); }}>
                          {done ? '✓' : ''}
                        </button>
                        <div className="goal-main">
                          <div className="goal-title">{g.title}</div>
                          <div className="goal-desc">{next ? `Next: ${next.title}` : g.description || `${g.progress}% complete`}</div>
                          <div className="goalbar"><div style={{ width: `${g.progress}%` }} /></div>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="milestone-list">
                          {(g.milestones || []).map((m) => (
                            <div key={m.id} className={`milestone-item${m.done ? ' done' : ''}`}>
                              <button className="milestone-check" role="checkbox" aria-checked={m.done} aria-label={`${m.done ? 'Reopen ' : 'Complete '}${m.title}`} onClick={() => void toggleMilestone(g, m)}>{m.done ? '✓' : ''}</button>
                              <span className="milestone-label">{m.title}</span>
                            </div>
                          ))}
                          <MilestoneAdder goalId={g.id} onAdded={load} />
                        </div>
                      )}
                    </div>
                  );
                })}
                {sec.key === 'tracking' && sec.items.length > VISIBLE && (
                  <button className="more-row" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    <span aria-hidden="true">⠿</span> Show {expanded ? 'fewer' : `${sec.items.length - VISIBLE} more`}
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </div>
        <div className="sep" />
        <button className="new-goal-toggle" aria-expanded={showForm} aria-controls="goal-new-form" onClick={() => setShowForm(!showForm)}>+ New goal</button>
        {showForm && (
          <div className="new-goal-form" id="goal-new-form">
            <div className="row"><input type="text" placeholder="Goal title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Goal title" /></div>
            <div className="row"><input type="text" placeholder="Optional description" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Goal description" /></div>
            <div className="row"><button className="go" onClick={() => void addGoal()}>Add goal</button></div>
          </div>
        )}
      </Card>
    </div>
  );
}

function MilestoneAdder({ goalId, onAdded }: { goalId: number; onAdded: () => Promise<void> }) {
  const [t, setT] = React.useState('');
  return (
    <div className="row">
      <input type="text" placeholder="Milestone…" value={t} onChange={(e) => setT(e.target.value)} aria-label="New milestone" />
      <button className="secondary" onClick={async () => { if (!t.trim()) return; await api.addMilestone(goalId, t.trim()); setT(''); await onAdded(); }}>Add</button>
    </div>
  );
}
