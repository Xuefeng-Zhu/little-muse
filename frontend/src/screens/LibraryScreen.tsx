import React from 'react';
import { Card, PageHeader, SegmentedControl, Skeleton } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type Artifact = { id: number; title: string; kind: string; public: boolean; created_at: number };
type FileItem = { name: string; chunks: number; size: number };

export function LibraryScreen() {
  const [tab, setTab] = React.useState<'artifacts' | 'media'>('artifacts');
  const [arts, setArts] = React.useState<Artifact[]>([]);
  const [files, setFiles] = React.useState<FileItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [formTitle, setFormTitle] = React.useState('');
  const [formKind, setFormKind] = React.useState('pdf');
  const [formPrompt, setFormPrompt] = React.useState('');
  const [preview, setPreview] = React.useState<React.ReactNode>(null);
  const [previewOpenId, setPreviewOpenId] = React.useState<number | null>(null);
  const [fileQ, setFileQ] = React.useState('');
  const [fileResults, setFileResults] = React.useState<{ citation: string; snippet: string }[]>([]);
  const [fileMsg, setFileMsg] = React.useState('');
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const pushToast = useAppStore((s) => s.pushToast);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [a, f] = await Promise.all([
        api.listArtifacts().catch(() => ({ artifacts: [] })),
        api.listFiles().catch(() => ({ files: [] })),
      ]);
    setArts((a as { artifacts: Artifact[] }).artifacts || []);
    setFiles((f as { files: FileItem[] }).files || []);
    } finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const r = await api.createArtifact(formTitle.trim(), formKind, formPrompt.trim()) as { error?: string };
    if (r.error) { pushToast(r.error); return; }
    setFormTitle(''); setFormPrompt(''); pushToast('Artifact created.'); await load();
  };

  const doPreview = async (a: Artifact) => {
    if (previewOpenId === a.id) { setPreview(null); setPreviewOpenId(null); return; }
    setPreviewOpenId(a.id);
    if (a.kind === 'html' || a.kind === 'pdf') {
      setPreview(<iframe src={`/api/artifacts/${a.id}/preview`} style={{ width: '100%', height: 480, border: '1px solid var(--line)', borderRadius: 12 }} title={`Preview ${a.title}`} />);
    } else {
      try {
        const j = await api.getArtifactPreview(a.id) as unknown as { outline?: unknown };
        setPreview(<pre style={{ whiteSpace: 'pre-wrap', background: 'var(--surface2)', borderRadius: 12, padding: 12 }}>{JSON.stringify(j.outline ?? j, null, 2)}</pre>);
      } catch { setPreview(<div className="empty">Preview unavailable.</div>); }
    }
  };

  const share = async (a: Artifact) => {
    const r = await api.shareArtifact(a.id, !a.public) as { shared?: boolean; error?: string };
    pushToast(r.error ?? (r.shared ? 'Shared' : 'Sharing needs an approval card (see Inbox).'));
    await load();
  };

  const upload = async () => {
    const f = fileInputRef.current?.files?.[0]; if (!f) return;
    const r = await api.uploadFile(f);
    setFileMsg(r.error ? r.error : `Uploaded ${r.name}`);
    await load();
  };

  const search = async () => {
    const q = fileQ.trim(); if (!q) return;
    try { const d = await api.searchFiles(q); setFileResults(d.results || []); } catch { setFileResults([]); }
  };

  return (
    <div className="page-scroll">
      <PageHeader title="Library" />
      <SegmentedControl label="Library sections" value={tab} onChange={(v) => setTab(v as 'artifacts' | 'media')} options={[
        { value: 'artifacts', label: 'Artifacts' }, { value: 'media', label: 'Media' },
      ]} />

      {tab === 'artifacts' && (
        <>
          <Card>
            <h3 className="card-title">New artifact</h3>
            <div className="row"><input type="text" placeholder="Title" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} aria-label="Artifact title" /></div>
            <div className="row"><select value={formKind} onChange={(e) => setFormKind(e.target.value)} aria-label="Artifact kind">
              <option value="pdf">PDF</option><option value="docx">DOCX</option><option value="xlsx">XLSX</option><option value="pptx">PPTX</option><option value="html">HTML Page (private)</option>
            </select></div>
            <div className="row"><textarea rows={3} placeholder="What should the document say?" value={formPrompt} onChange={(e) => setFormPrompt(e.target.value)} aria-label="Artifact prompt" /></div>
            <div className="row"><button className="go" onClick={() => void create()}>Create artifact</button></div>
          </Card>
          <Card>
            <h3 className="card-title">Created</h3>
            <div className="lib-list">
              {loading && !arts.length ? <Skeleton lines={3} /> : !arts.length ? (
                <div className="lib-empty">Nothing created yet — Documents, dashboards, and other creations will appear here.</div>
              ) : arts.map((a) => {
                const meta = a.created_at ? new Date(a.created_at * 1000).toLocaleDateString() : '';
                return (
                  <div key={a.id} className="lib-row">
                    <button className="lib-head" aria-expanded={previewOpenId === a.id} onClick={() => void doPreview(a)}>
                      <span className="file-type-icon" aria-hidden="true">{{ pdf: 'PDF', docx: 'DOC', xlsx: 'XLS', pptx: 'PPT', html: 'HTML' }[a.kind] || 'DOC'}</span>
                      <span className="lib-main"><span className="lib-name">{a.title || `Artifact #${a.id}`}</span><span className="lib-sub small">{(a.kind || '').toUpperCase()}{meta ? ` · ${meta}` : ''}{a.public ? ' · public' : ' · private'}</span></span>
                      <span className="lib-chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>
                    </button>
                    {previewOpenId === a.id && (
                      <div className="lib-detail">
                        <div className="actions">
                          <a className="go" href={`/api/artifacts/${a.id}/download`} download>Download</a>
                          <button className="secondary" onClick={() => void share(a)}>{a.public ? 'Make private' : 'Share publicly…'}</button>
                        </div>
                        <div style={{ marginTop: 8 }}>{preview}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {tab === 'media' && (
        <Card>
          <h3 className="card-title">Ask my files</h3>
          <div className="small">Upload files to ask about them</div>
          <div className="row"><input type="file" accept=".pdf,.docx,.txt,.md" ref={fileInputRef} aria-label="File to upload" /><button className="go" onClick={() => void upload()}>Upload</button></div>
          <div className="small">{fileMsg}</div>
          <div className="lib-list">
            {loading && !files.length ? <Skeleton lines={2} /> : !files.length ? (
              <div className="lib-empty">Nothing uploaded yet — PDFs, docs, and notes you add will appear here.</div>
            ) : files.map((f) => (
              <div key={f.name} className="lib-row file-row">
                <span className="file-type-icon" aria-hidden="true">FILE</span>
                <span className="lib-main"><span className="lib-name">{f.name}</span><span className="lib-sub small">{f.chunks} chunk(s) · {f.size} bytes</span></span>
              </div>
            ))}
          </div>
          <div className="row"><input type="text" placeholder="Search my files…" value={fileQ} onChange={(e) => setFileQ(e.target.value)} aria-label="Search files" onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} /><button className="go" onClick={() => void search()}>Search</button></div>
          <div className="lib-list">
            {fileResults.map((r, i) => <div key={i}><strong>[{r.citation}]</strong> {r.snippet}</div>)}
            {fileResults.length === 0 && fileQ && <div className="small">No matches.</div>}
          </div>
        </Card>
      )}
    </div>
  );
}
