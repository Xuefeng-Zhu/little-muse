import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';

function groupFiles(files: string[]): { label: string; items: string[] }[] {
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
    ['USER', 'USER'],
    ['people', 'People'],
    ['places', 'Places'],
    ['topics', 'Topics'],
    ['daily', 'Daily'],
    ['other', 'Other'],
  ] as const;
  return order.map(([k, label]) => ({ label, items: g[k] ?? [] })).filter((s) => s.items.length);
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

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listMemoryFiles(); setFiles(d.files || []); } catch { setFiles([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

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
    setWfContent(''); await load();
  };

  const saveEdit = async () => {
    if (!selected) return;
    // Old app required approval for memory_write; writeMemory may propose approval in some flows.
    // We call write directly (old app did POST /api/memory/write).
    const r = await api.writeMemory(selected, editText) as { error?: string; approval_id?: number };
    if (r.error) { alert(r.error); return; }
    setEditMode(false); setContent(editText); await load();
  };

  const groups = React.useMemo(() => groupFiles(files), [files]);

  return (
    <div className="page-scroll">
      <PageHeader title="Memory" />
      <div className="mem">
        <Card>
          <h3 className="card-title">Files</h3>
          {loading && !files.length ? <Skeleton lines={4} /> : (
            <ul className="file-list">
              {groups.length === 0 && <EmptyState message="No memory files." />}
              {groups.map((g) => (
                <React.Fragment key={g.label}>
                  <li style={{ fontWeight: 600, cursor: 'default' }}>{g.label}</li>
                  {g.items.map((f) => (
                    <li key={f} className={f === selected ? 'active' : ''} onClick={() => void openFile(f)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') void openFile(f); }}>
                      {f}
                    </li>
                  ))}
                </React.Fragment>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="row no-top">
            <input type="text" placeholder="Search memory…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search memory" onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
            <button className="go" onClick={() => void search()}>Search</button>
          </div>
          <div className="mem-results">
            {results.map((r, i) => <div key={i} onClick={() => void openFile(r.path)} style={{ cursor: 'pointer' }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') void openFile(r.path); }}><span>[{r.path}]</span> {r.snippet}</div>)}
            {q && results.length === 0 && <div className="small">No matches.</div>}
          </div>
          {selected && (
            <div>
              <div className="row">
                <span className="small">{selected}</span>
                <span style={{ flex: 1 }} />
                {!editMode && <button className="secondary" onClick={() => { setEditText(content); setEditMode(true); }}>Edit</button>}
                {editMode && <button className="go" onClick={() => void saveEdit()}>Save</button>}
                {editMode && <button className="secondary" onClick={() => setEditMode(false)}>Cancel</button>}
              </div>
              {editMode ? (
                <textarea rows={8} value={editText} onChange={(e) => setEditText(e.target.value)} aria-label="Edit memory file" />
              ) : (
                <pre className="mem-view">{content || 'Select a file to view.'}</pre>
              )}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <h3 className="card-title">Remember a fact</h3>
        <div className="row"><input type="text" placeholder="e.g. Mia loves bananas" value={fact} onChange={(e) => setFact(e.target.value)} aria-label="Fact to remember" /><button className="go" onClick={() => void saveFact()}>Save</button></div>
      </Card>

      <Card>
        <h3 className="card-title">Write a memory file</h3>
        <div className="row"><input type="text" placeholder="topics/note.md" value={wfPath} onChange={(e) => setWfPath(e.target.value)} aria-label="Memory path" /></div>
        <div className="row"><textarea rows={3} placeholder="Markdown content…" value={wfContent} onChange={(e) => setWfContent(e.target.value)} aria-label="Memory content" /></div>
        <div className="row"><button className="go" onClick={() => void writeFile()}>Write file</button></div>
      </Card>
    </div>
  );
}
