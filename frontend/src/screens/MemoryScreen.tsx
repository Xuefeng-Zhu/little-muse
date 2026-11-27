import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader } from '../components/ui';
import * as api from '../api';
import { Md } from '../utils/md';

function humanName(path: string): string {
  if (path === 'USER.md') return 'About the Lins';
  const m = path.match(/^daily\/(\d{4})-(\d{2})-(\d{2})\.md$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const base = path.split('/').pop()?.replace(/\.md$/i, '') || path;
  const words = base.split(/[-_\s]+/).filter(Boolean);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || base;
}

function groupFiles(files: string[]): { key: string; label: string; items: string[] }[] {
  const g: Record<string, string[]> = { USER: [], people: [], places: [], topics: [], daily: [], other: [] };
  for (const f of files) {
    if (f === 'USER.md') (g['USER'] ?? []).push(f);
    else if (f.startsWith('people/')) (g['people'] ?? []).push(f);
    else if (f.startsWith('places/')) (g['places'] ?? []).push(f);
    else if (f.startsWith('topics/')) (g['topics'] ?? []).push(f);
    else if (f.startsWith('daily/')) (g['daily'] ?? []).push(f);
    else (g['other'] ?? []).push(f);
  }
  const order = [
    ['USER', 'Profile'],
    ['people', 'People'],
    ['places', 'Places'],
    ['topics', 'Topics'],
    ['daily', 'Daily'],
    ['other', 'Other'],
  ] as const;
  return order.map(([k, label]) => ({ key: k, label, items: g[k] ?? [] })).filter((s) => s.items.length);
}

export function MemoryScreen() {
  const [files, setFiles] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [content, setContent] = React.useState('');
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<{ path: string; snippet: string }[]>([]);
  const [fact, setFact] = React.useState('');
  const [wfPath, setWfPath] = React.useState('');
  const [wfContent, setWfContent] = React.useState('');
  const [editMode, setEditMode] = React.useState(false);
  const [editText, setEditText] = React.useState('');
  const [writeOpen, setWriteOpen] = React.useState(false);
  const [previews, setPreviews] = React.useState<Record<string, string>>({});

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.listMemoryFiles();
      const list = d.files || [];
      setFiles(list);
      // One-line previews, best effort (never blocks the list).
      void Promise.all(list.map(async (f: string) => {
        try {
          const c = await api.getMemoryFile(f);
          const text = (c.content || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))[0] || '';
          return [f, text] as const;
        } catch { return [f, ''] as const; }
      })).then((pairs) => setPreviews(Object.fromEntries(pairs)));
    } catch { setFiles([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated with the first file.
  React.useEffect(() => {
    if (loading || selected || !files.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    const first = files[0] as string;
    setSelected(first); setEditMode(false);
    api.getMemoryFile(first).then((d) => { setContent(d.content || ''); setEditText(d.content || ''); }).catch(() => setContent(''));
  }, [loading, files, selected]);

  const openFile = async (path: string) => {
    setSelected(path); setEditMode(false);
    try { const d = await api.getMemoryFile(path); setContent(d.content || ''); setEditText(d.content || ''); } catch { setContent(''); }
  };

  const search = async () => {
    const query = q.trim(); if (!query) return;
    try { const d = await api.searchMemory(query); setResults(d.results || []); } catch { setResults([]); }
  };

  const saveFact = async () => {
    const f = fact.trim(); if (!f) return;
    await api.rememberFact(f); setFact(''); await load();
  };

  const writeFile = async () => {
    const p = wfPath.trim(); if (!p) return;
    const r = await api.writeMemory(p, wfContent) as { error?: string };
    if (r.error) { alert(r.error); return; }
    setWfContent(''); setWriteOpen(false); await load();
  };

  const saveEdit = async () => {
    if (!selected) return;
    const r = await api.writeMemory(selected, editText) as { error?: string; approval_id?: number };
    if (r.error) { alert(r.error); return; }
    setEditMode(false); setContent(editText); await load();
  };

  const groups = React.useMemo(() => groupFiles(files), [files]);

  const listPane = (
    <>
      <div className="pill-input" style={{ marginBottom: 12 }}>
        <input type="text" placeholder="Search memory…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search memory" onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
      </div>
      {results.length > 0 && (
        <ListGroup>
          {results.map((r, i) => (
            <div key={i} className="list-row" role="button" tabIndex={0} onClick={() => void openFile(r.path)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openFile(r.path); } }} style={{ cursor: 'pointer' }}>
              <span className="list-main"><span className="list-title">{humanName(r.path)}</span><span className="list-sub">{r.snippet}</span></span>
            </div>
          ))}
        </ListGroup>
      )}
      {loading && !files.length ? <Skeleton lines={4} /> : groups.length === 0 ? (
        <ListGroup><div style={{ padding: 4 }}><EmptyState message="No memory files." actionLabel="Remember a fact" onAction={() => setWriteOpen(true)} /></div></ListGroup>
      ) : groups.map((g) => (
        <React.Fragment key={g.key}>
          <SectionLabel right={<span>{g.items.length}</span>}>{g.label}</SectionLabel>
          <ListGroup>
            {g.items.map((f) => (
              <div key={f} className={`list-row${f === selected ? ' active is-selected' : ''}`} role="button" tabIndex={0} onClick={() => void openFile(f)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openFile(f); } }} style={{ cursor: 'pointer' }}>
                <span className="list-main"><span className="list-title">{humanName(f)}</span>{previews[f] && <span className="list-sub">{previews[f]}</span>}</span>
                <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
              </div>
            ))}
          </ListGroup>
        </React.Fragment>
      ))}
    </>
  );

  const pane = selected ? (
    <MemoryBody path={selected} content={content} editMode={editMode} editText={editText} onEditChange={setEditText} onEdit={() => { setEditText(content); setEditMode(true); }} onSave={() => void saveEdit()} onCancel={() => setEditMode(false)} />
  ) : <EmptyState message={files.length ? 'Select a file to view.' : 'No memory yet.'} actionLabel={files.length ? undefined : 'Remember a fact'} onAction={files.length ? undefined : () => setWriteOpen(true)} />;

  return (
    <div className="page-scroll">
      <PageHeader title="Memory" wide actionLabel="+" onAction={() => setWriteOpen(true)} menu={[
        { label: 'Remember a fact', onClick: () => setWriteOpen(true) },
        { label: 'Write a file', onClick: () => setWriteOpen(true) },
      ]} />
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">{pane}</div>
      </div>

      <Sheet open={!!selected} onClose={() => setSelected(null)} label="Memory file" wrapClassName="detail-sheet-wrap">
        {selected && <MemoryBody path={selected} content={content} editMode={editMode} editText={editText} onEditChange={setEditText} onEdit={() => { setEditText(content); setEditMode(true); }} onSave={() => void saveEdit()} onCancel={() => setEditMode(false)} onClose={() => setSelected(null)} />}
      </Sheet>

      <Sheet open={writeOpen} onClose={() => setWriteOpen(false)} label="Write memory">
        <SheetHeader title="Write memory" onClose={() => setWriteOpen(false)} onSave={() => void writeFile()} />
        <label className="form-label" htmlFor="mem-fact">Remember a fact</label>
        <div className="row">
          <input id="mem-fact" type="text" placeholder="e.g. Mia loves bananas" value={fact} onChange={(e) => setFact(e.target.value)} aria-label="Fact to remember" />
          <button className="go go-sm" onClick={() => void saveFact()}>Save</button>
        </div>
        <label className="form-label" htmlFor="mem-path">File path</label>
        <input id="mem-path" type="text" placeholder="topics/note.md" value={wfPath} onChange={(e) => setWfPath(e.target.value)} aria-label="Memory path" />
        <label className="form-label" htmlFor="mem-content">Content</label>
        <textarea id="mem-content" rows={3} placeholder="Markdown content…" value={wfContent} onChange={(e) => setWfContent(e.target.value)} aria-label="Memory content" />
      </Sheet>
    </div>
  );
}

function MemoryBody({ path, content, editMode, editText, onEditChange, onEdit, onSave, onCancel, onClose }: {
  path: string; content: string; editMode: boolean; editText: string;
  onEditChange: (t: string) => void; onEdit: () => void; onSave: () => void; onCancel: () => void; onClose?: () => void;
}) {
  return (
    <div>
      {onClose && <SheetHeader title={path} onClose={onClose} />}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {!onClose && <span className="small">{path}</span>}
        <span style={{ flex: 1 }} />
        {!editMode && <button className="secondary" onClick={onEdit}>Edit</button>}
        {editMode && <button className="go go-sm" onClick={onSave}>Save</button>}
        {editMode && <button className="secondary" onClick={onCancel}>Cancel</button>}
      </div>
      {editMode ? (
        <textarea rows={8} value={editText} onChange={(e) => onEditChange(e.target.value)} aria-label="Edit memory file" style={{ marginTop: 8 }} />
      ) : (
        <div style={{ marginTop: 8, fontSize: 15, lineHeight: 1.55 }}><Md text={content || 'Select a file to view.'} /></div>
      )}
      <p className="small" style={{ marginTop: 8 }}>Edits go through the approval flow.</p>
    </div>
  );
}
