import React from 'react';
import { PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Item = { id?: number; title: string; source: string; body: string; extra?: Record<string, unknown> };

function loadVotes(): Record<string, 'up' | 'down' | null> {
  try { return JSON.parse(localStorage.getItem('lm-feed-votes') || '{}'); } catch { return {}; }
}
function saveVotes(v: Record<string, 'up' | 'down' | null>) {
  try { localStorage.setItem('lm-feed-votes', JSON.stringify(v)); } catch { /* ignore */ }
}

function feedTime(f: Item): string {
  const ex = f.extra as { ts?: number; date?: string } | undefined;
  const ts = (f as unknown as { ts?: number }).ts ?? ex?.ts;
  if (typeof ts === 'number' && ts > 0) return new Date(ts * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' });
  if (ex?.date) return String(ex.date);
  return '';
}

function feedDomain(body: string): string | null {
  const t = (body || '').trim();
  const m = t.match(/^https?:\/\/([^/\s]+)/i);
  if (m && m[1]) {
    try { return new URL(t).hostname.replace(/^www\./, ''); } catch { return m[1].replace(/^www\./, ''); }
  }
  return null;
}

function friendlySource(source: string): string {
  if (source === 'exa') return 'via Exa';
  if (source === 'web_search') return 'via web search';
  if (source === 'local') return 'On-device';
  return source;
}

export function FeedScreen({ bare = false }: { bare?: boolean }) {
  const [items, setItems] = React.useState<Item[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [gen, setGen] = React.useState(false);
  const [interests, setInterests] = React.useState('');
  const [votes, setVotes] = React.useState(() => loadVotes());
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.listFeed();
      setItems((d.items || []) as Item[]);
    } catch { setItems([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const handleGenerate = async () => {
    setGen(true);
    try { await api.generateFeed(); pushToast('Digest generated.'); await load(); } catch { /* error handler */ }
    finally { setGen(false); }
  };

  const toggle = (key: string, kind: 'up' | 'down') => {
    setVotes((prev) => {
      const next = { ...prev };
      next[key] = next[key] === kind ? null : kind;
      saveVotes(next);
      return next;
    });
  };

  const discuss = async (item: Item) => {
    try {
      const chats = await api.listChats();
      let id = useAppStore.getState().currentChatId;
      if (id == null && chats.chats.length) { id = chats.chats[0]?.id ?? null; if (id != null) useAppStore.getState().setCurrentChatId(id); }
      window.location.hash = '#/chat';
      try { sessionStorage.setItem('lm-discuss', `About this feed item — ${item.title}: `); } catch { /* ignore */ }
    } catch { window.location.hash = '#/chat'; }
  };

  const body = (
    <>
      {!bare && <PageHeader title="Feed" subtitle={items.length ? `${items.length} items` : 'Today’s digest'} actionLabel="↻" onAction={() => void handleGenerate()} actionBusy={gen} />}

      <div className="feed-wrap" style={{ maxWidth: 'var(--content-max)', margin: '0 auto', width: '100%' }}>
        <form
          className="pill-input"
          onSubmit={(e) => { e.preventDefault(); if (interests.trim()) pushToast('Interests saved'); }}
        >
          <input
            type="text"
            placeholder="Create a feed about my interests…"
            aria-label="Feed interests"
            value={interests}
            onChange={(e) => setInterests(e.target.value)}
          />
        </form>

        <div className="feed-grid" style={{ marginTop: 16 }}>
          {loading && !items.length ? <Skeleton lines={3} /> : !items.length ? (
            <EmptyState
              message="No feed yet."
              actionLabel={gen ? 'Generating…' : 'Generate digest'}
              onAction={() => void handleGenerate()}
            />
          ) : items.map((f, idx) => {
            const key = String(f.id || f.title || idx);
            const when = feedTime(f);
            const domain = feedDomain(f.body || '');
            // Raw URLs become a small domain source line; text bodies become a
            // 2-line snippet. With neither, the title stands alone.
            const snippet = domain ? '' : (f.body || '').trim();
            const sourceBits = [domain, f.source ? friendlySource(f.source) : '', when].filter(Boolean);
            return (
              <article key={key} className="feed-item">
                <div className="feed-item-title">{f.title}</div>
                {sourceBits.length > 0 && <div className="feed-source">{sourceBits.join(' · ')}</div>}
                {snippet && <p className="feed-snippet">{snippet}</p>}
                <div className="feed-item-actions">
                  <button className="feed-action-btn" aria-pressed={votes[key] === 'up'} aria-label="Mark helpful" title="Helpful" onClick={() => toggle(key, 'up')}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v12H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h3Zm0 0 4-7c1.5 0 2.5 1.2 2.3 2.7L12.6 9H19a2 2 0 0 1 2 2.4l-1 7.5A2 2 0 0 1 18 21H7"/></svg>
                  </button>
                  <button className="feed-action-btn" aria-pressed={votes[key] === 'down'} aria-label="Mark not helpful" title="Not helpful" onClick={() => toggle(key, 'down')}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 14V2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3Zm0 0-4 7c-1.5 0-2.5-1.2-2.3-2.7l.7-3.3H5a2 2 0 0 1-2-2.4l1-7.5A2 2 0 0 1 6 3h11"/></svg>
                  </button>
                  <button className="feed-action-btn" aria-label="Discuss" title="Discuss" onClick={() => void discuss(f)}>💬</button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </>
  );
  if (bare) return body;
  return <div className="page-scroll">{body}</div>;
}
