import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader } from '../components/ui';
import { IconCake, IconReceipt, IconCalendar, IconMeal, IconPlane, IconHome, IconGift, IconMoney, IconBook, IconMoon, IconActivity } from '../components/icons';
import * as api from '../api';
import { useAppStore } from '../store/store';

const HEROES = [
  { icon: <IconCake />, title: 'I can line up a birthday plan', body: 'Tell me who and when — I’ll pull options together for you to approve.' },
  { icon: <IconReceipt />, title: 'I can track costs in a ledger', body: 'I pull replies from email and hand you a running ledger.' },
  { icon: <IconCalendar />, title: 'I can block focus time', body: 'I match open promises against your calendar and draft time blocks.' },
];

const TILES = [
  { icon: <IconMeal />, label: 'Plan a family meal week' },
  { icon: <IconPlane />, label: 'Track flight prices' },
  { icon: <IconHome />, label: 'Household task list' },
  { icon: <IconGift />, label: 'Party planner' },
  { icon: <IconMoney />, label: 'Budget check-in' },
  { icon: <IconBook />, label: 'Reading list tracker' },
  { icon: <IconMoon />, label: 'Sleep routine plan' },
  { icon: <IconActivity />, label: 'Training plan' },
];

type Idea = { id: number; title: string; body: string; kind: string; status: string };

export function IdeasScreen({ bare = false }: { bare?: boolean }) {
  const [ideas, setIdeas] = React.useState<Idea[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [kind, setKind] = React.useState('reminder');
  const [menuFor, setMenuFor] = React.useState<Idea | null>(null);
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listIdeas(); setIdeas(d.ideas || []); } catch { setIdeas([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const open = ideas.filter((i) => i.status === 'open');

  const accept = async (id: number) => { try { await api.acceptIdea(id); pushToast('Idea accepted.'); await load(); } catch { /* ignore */ } };
  const dismiss = async (id: number) => { try { await api.dismissIdea(id); await load(); } catch { /* ignore */ } };

  const create = async () => {
    const t = title.trim(); if (!t) return;
    const r = await api.createIdea(t, body.trim(), kind) as { error?: string };
    if (r.error) { pushToast(r.error); return; }
    setTitle(''); setBody(''); setCreateOpen(false); await load();
  };

  const addFromTile = (label: string) => { setTitle(label); setCreateOpen(true); };

  const pane = (
    <>
      {!bare && <PageHeader title="Ideas" subtitle="Suggestions based on what I know" actionLabel="+" onAction={() => setCreateOpen(true)} />}

      <div className="ideas-wrap" data-testid="ideas-wrap">
      <SectionLabel>You can…</SectionLabel>
      <div className="ideas-car" data-testid="ideas-grid" role="list" aria-label="Suggested starters" tabIndex={0} /* eslint-disable-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable requires it */>
        {HEROES.map((h) => (
          <div key={h.title} className="idea-hero idea-hero-fixed" role="listitem">
            <span className="idea-emoji" aria-hidden="true">{h.icon}</span>
            <div style={{ minWidth: 0 }}>
              <strong style={{ display: 'block' }}>{h.title}</strong>
              <span className="small idea-body-clamp" style={{ display: 'block' }}>{h.body}</span>
            </div>
          </div>
        ))}
      </div>

      <SectionLabel>Your ideas</SectionLabel>
      {loading && !ideas.length ? <Skeleton lines={2} /> : !open.length ? (
        <ListGroup><div style={{ padding: 4 }}><EmptyState message="No ideas yet." actionLabel="New idea" onAction={() => setCreateOpen(true)} /></div></ListGroup>
      ) : (
        <ListGroup>
          {open.map((i) => (
            <div
              key={i.id}
              className="list-row"
              onTouchStart={(e) => {
                const x = e.touches[0]?.clientX ?? 0;
                const timer = window.setTimeout(() => setMenuFor(i), 500);
                (e.currentTarget as HTMLElement & { _lp?: number; _x?: number })._lp = timer;
                (e.currentTarget as HTMLElement & { _x?: number })._x = x;
              }}
              onTouchEnd={(e) => {
                const el = e.currentTarget as HTMLElement & { _lp?: number; _x?: number };
                if (el._lp) window.clearTimeout(el._lp);
                const start = el._x ?? 0;
                const end = e.changedTouches[0]?.clientX ?? start;
                if (end - start < -80) void dismiss(i.id);
              }}
              onTouchMove={(e) => { const el = e.currentTarget as HTMLElement & { _lp?: number }; if (el._lp) window.clearTimeout(el._lp); }}
            >
              <span className="list-main">
                <span className="idea-title-full">{i.title}</span>
                {i.body && <span className="list-sub">{i.body}</span>}
                {i.kind && <span className="idea-tag">{i.kind.charAt(0).toUpperCase() + i.kind.slice(1)}</span>}
              </span>
              <button className="go idea-add" aria-label={`Add ${i.title}`} onClick={() => void accept(i.id)}>Add</button>
              <span className="menu-wrap">
                <button className="idea-more" aria-label={`Options for ${i.title}`} title="Dismiss" aria-haspopup="menu" onClick={() => setMenuFor(menuFor?.id === i.id ? null : i)}>…</button>
                {menuFor?.id === i.id && (
                  <span className="menu-pop" role="menu">
                    <button className="menu-pop-item" role="menuitem" onClick={() => { void dismiss(i.id); setMenuFor(null); }}>Dismiss</button>
                  </span>
                )}
              </span>
            </div>
          ))}
        </ListGroup>
      )}

      <SectionLabel>Try asking</SectionLabel>
      <div className="tiles" aria-label="Example requests">
        {TILES.map((t) => (
          <button key={t.label} className="tile" onClick={() => addFromTile(t.label)}>
            <span className="tile-emoji" aria-hidden="true">{t.icon}</span><span>{t.label}</span>
          </button>
        ))}
      </div>
      </div>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} label="New idea">
        <SheetHeader title="New idea" onClose={() => setCreateOpen(false)} onSave={() => void create()} />
        <label className="form-label" htmlFor="idea-title">Title</label>
        <input id="idea-title" type="text" placeholder="e.g. Batch Saturday breakfasts" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Idea title" />
        <label className="form-label" htmlFor="idea-body">Why it helps</label>
        <input id="idea-body" type="text" placeholder="Why it helps…" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Idea description" />
        <label className="form-label" htmlFor="idea-kind">Kind</label>
        <select id="idea-kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Idea kind">
          <option value="reminder">Reminder</option><option value="task">Task</option><option value="approval">Approval</option><option value="memory">Memory</option>
        </select>
      </Sheet>
    </>
  );
  if (bare) return pane;
  return <div className="page-scroll">{pane}</div>;
}
