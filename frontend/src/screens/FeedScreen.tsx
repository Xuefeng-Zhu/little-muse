import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Item = { id?: number; title: string; source: string; body: string };

function loadVotes(): Record<string, 'up' | 'down' | null> {
  try { return JSON.parse(localStorage.getItem('lm-feed-votes') || '{}'); } catch { return {}; }
}
function saveVotes(v: Record<string, 'up' | 'down' | null>) {
  try { localStorage.setItem('lm-feed-votes', JSON.stringify(v)); } catch { /* ignore */ }
}

export function FeedScreen() {
  const [items, setItems] = React.useState<Item[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [gen, setGen] = React.useState(false);
  const [prompt, setPrompt] = React.useState('');
  const [votes, setVotes] = React.useState(() => loadVotes());
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.listFeed();
      setItems(d.items || []);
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
    // Open chat with the item title prefilled
    try {
      const chats = await api.listChats();
      let id = useAppStore.getState().currentChatId;
      if (id == null && chats.chats.length) { id = chats.chats[0]?.id ?? null; if (id != null) useAppStore.getState().setCurrentChatId(id); }
      window.location.hash = '#/chat';
      // set input after navigation
      setTimeout(() => {
        const inp = document.getElementById('chat-input') as HTMLInputElement | null;
        if (inp) { inp.value = `About this feed item — ${item.title}: `; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); }
      }, 50);
      // Also stash in store? fallback: use sessionStorage
      try { sessionStorage.setItem('lm-discuss', `About this feed item — ${item.title}: `); } catch { /* ignore */ }
    } catch { window.location.hash = '#/chat'; }
  };

  return (
    <div className="page-scroll">
      <PageHeader title="Feed" />
      <Card className="prompt-card">
        <div className="feed-gen-row">
          <div className="composer-field">
            <input type="text" placeholder="Create a feed about my interests…" aria-label="Feed prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void handleGenerate(); }} />
          </div>
          <button className="go" disabled={gen} onClick={() => void handleGenerate()}>{gen ? 'Generating…' : 'Generate today’s digest'}</button>
        </div>
        <div className="small" style={{ marginTop: 8 }}>{items.length ? `${items.length} items` : ''}</div>
        <div className="feed-list">
          {loading && !items.length ? <Skeleton lines={3} /> : !items.length ? (
            <EmptyState message="No feed yet — tap Generate to build today’s digest." />
          ) : items.map((f, idx) => {
            const key = String(f.id || f.title || idx);
            return (
              <div key={key} className="feed-card">
                <div className="feed-card-head"><strong>{f.title}</strong> <span className="pill">{f.source}</span></div>
                <div className="small" style={{ marginTop: 6 }}>{f.body}</div>
                <div className="feed-card-actions">
                  <button className="vote-btn" aria-pressed={votes[key] === 'up'} aria-label="Mark helpful" onClick={() => toggle(key, 'up')}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v12H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h3Zm0 0 4-7c1.5 0 2.5 1.2 2.3 2.7L12.6 9H19a2 2 0 0 1 2 2.4l-1 7.5A2 2 0 0 1 18 21H7"/></svg><span>Helpful</span>
                  </button>
                  <button className="vote-btn" aria-pressed={votes[key] === 'down'} aria-label="Mark not helpful" onClick={() => toggle(key, 'down')}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 14V2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3Zm0 0-4 7c-1.5 0-2.5-1.2-2.3-2.7l.7-3.3H5a2 2 0 0 1-2-2.4l1-7.5A2 2 0 0 1 6 3h11"/></svg><span>Not helpful</span>
                  </button>
                  <button className="vote-btn" onClick={() => void discuss(f)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z"/></svg><span>Discuss</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
