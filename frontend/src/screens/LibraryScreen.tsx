import React from 'react';
import { PageHeader, SegmentedControl, Skeleton, ListGroup, Sheet, SheetHeader, Button } from '../components/ui';
import { IconUpload, IconDownload, IconClose } from '../components/icons';
import * as api from '../api';
import { useAppStore } from '../store/store';

const EXAMPLES: { title: string; kind: string; prompt: string }[] = [
  { title: 'Weekly meal plan', kind: 'pdf', prompt: 'A peanut-free 7-day family dinner plan for Alex, Jordan and toddler Mia, with a Sunday shopping list by market aisle.' },
  { title: 'Packing list', kind: 'docx', prompt: 'A family weekend packing checklist for two adults and a toddler, grouped by person, with peanut-free snack reminders.' },
  { title: 'Budget sheet', kind: 'xlsx', prompt: 'A monthly household budget sheet with categories for daycare, groceries, bills and savings, plus a running total.' },
];

type Artifact = { id: number; title: string; kind: string; public: boolean; created_at: number };
type FileItem = { name: string; chunks: number; size: number };

export function LibraryScreen() {
  const [tab, setTab] = React.useState<'artifacts' | 'media'>('artifacts');
  const [arts, setArts] = React.useState<Artifact[]>([]);
  const [files, setFiles] = React.useState<FileItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [formTitle, setFormTitle] = React.useState('');
  const [formKind, setFormKind] = React.useState('pdf');
  const [formPrompt, setFormPrompt] = React.useState('');
  const [detail, setDetail] = React.useState<Artifact | null>(null);
  const [preview, setPreview] = React.useState<React.ReactNode>(null);
  const [fileQ, setFileQ] = React.useState('');
  const [fileResults, setFileResults] = React.useState<{ citation: string; snippet: string }[]>([]);
  const [fileMsg, setFileMsg] = React.useState('');
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [chosenFile, setChosenFile] = React.useState<File | null>(null);
  const [dropOver, setDropOver] = React.useState(false);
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

  // Desktop: keep the detail pane populated with the first artifact.
  React.useEffect(() => {
    if (loading || detail || tab !== 'artifacts' || !arts.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    const a = arts[0] as Artifact;
    setDetail(a);
    setPreview(null);
    if (a.kind === 'html' || a.kind === 'pdf') {
      setPreview(<iframe src={`/api/artifacts/${a.id}/preview`} style={{ width: '100%', height: 420, border: '1px solid var(--line)', borderRadius: 12 }} title={`Preview ${a.title}`} />);
    } else {
      api.getArtifactPreview(a.id).then((j) => { const outline = (j as { outline?: unknown }).outline ?? j; setPreview(<pre style={{ whiteSpace: 'pre-wrap', background: 'var(--surface2)', borderRadius: 12, padding: 12 }}>{JSON.stringify(outline, null, 2)}</pre>); }).catch(() => setPreview(<div className="empty">Preview unavailable.</div>));
    }
  }, [loading, arts, detail, tab]);

  const create = async () => {
    const r = await api.createArtifact(formTitle.trim(), formKind, formPrompt.trim()) as { error?: string };
    if (r.error) { pushToast(r.error); return; }
    setFormTitle(''); setFormPrompt(''); setCreateOpen(false); pushToast('Artifact created.'); await load();
  };

  const openDetail = async (a: Artifact) => {
    setDetail(a);
    setPreview(null);
    if (a.kind === 'html' || a.kind === 'pdf') {
      setPreview(<iframe src={`/api/artifacts/${a.id}/preview`} style={{ width: '100%', height: 420, border: '1px solid var(--line)', borderRadius: 12 }} title={`Preview ${a.title}`} />);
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
    if (detail?.id === a.id) setDetail({ ...a, public: !a.public });
    await load();
  };

  const upload = async () => {
    const f = chosenFile; if (!f) return;
    const r = await api.uploadFile(f);
    setFileMsg(r.error ? r.error : `Uploaded ${r.name}`);
    if (!r.error) { setChosenFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }
    await load();
  };

  const search = async () => {
    const q = fileQ.trim(); if (!q) return;
    try { const d = await api.searchFiles(q); setFileResults(d.results || []); } catch { setFileResults([]); }
  };

  const mediaItems = tab === 'media' ? files : [];

  const listPane = (
    <>
      <SegmentedControl label="Library sections" value={tab} onChange={(v) => setTab(v as 'artifacts' | 'media')} options={[
        { value: 'artifacts', label: 'Artifacts' }, { value: 'media', label: 'Media' },
      ]} />
      {tab === 'media' && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="pill-input">
            <input type="text" placeholder="Search my files…" value={fileQ} onChange={(e) => setFileQ(e.target.value)} aria-label="Search files" onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
          </div>
          <div
            className={`dropzone${dropOver ? ' over' : ''}`}
            data-testid="media-dropzone"
            onDragOver={(e) => { e.preventDefault(); setDropOver(true); }}
            onDragLeave={() => setDropOver(false)}
            onDrop={(e) => { e.preventDefault(); setDropOver(false); const f = e.dataTransfer.files?.[0]; if (f) setChosenFile(f); }}
          >
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md"
              ref={fileInputRef}
              className="visually-hidden"
              aria-label="File to upload"
              onChange={(e) => setChosenFile(e.target.files?.[0] ?? null)}
            />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                <IconUpload size={18} /> Upload a file
              </Button>
              {chosenFile && (
                <span className="file-chip" data-testid="upload-file-chip">
                  <span className="file-chip-name">{chosenFile.name}</span>
                  <button type="button" aria-label="Remove chosen file" onClick={() => { setChosenFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}><IconClose size={14} /></button>
                </span>
              )}
              {chosenFile && (
                <Button variant="primary" testId="media-upload-btn" onClick={() => void upload()}>Upload</Button>
              )}
            </div>
            <span className="dropzone-hint">Supports .pdf, .docx, .txt, .md — or drop a file here</span>
          </div>
          {fileMsg && <div className="small">{fileMsg}</div>}
          <ListGroup>
            {fileResults.map((r, i) => (
              <div key={i} className="list-row"><span className="list-main"><span className="list-title">[{r.citation}]</span><span className="list-sub">{r.snippet}</span></span></div>
            ))}
          </ListGroup>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
      {loading && !arts.length && !files.length ? <Skeleton lines={3} /> : (
        tab === 'artifacts' ? (
          !arts.length ? (
            <ListGroup><div style={{ padding: 4 }}><div className="lib-empty-small" data-testid="lib-list-empty">No artifacts yet.</div></div></ListGroup>
          ) : (
            <ListGroup>
              {arts.map((a) => {
                const meta = a.created_at ? new Date(a.created_at * 1000).toLocaleDateString() : '';
                return (
                  <div key={a.id} className={`list-row${detail?.id === a.id ? ' is-selected' : ''}`} role="button" tabIndex={0} onClick={() => void openDetail(a)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openDetail(a); } }} style={{ cursor: 'pointer' }}>
                    <span className="file-type-icon" aria-hidden="true">{({ pdf: 'PDF', docx: 'DOC', xlsx: 'XLS', pptx: 'PPT', html: 'HTML' } as Record<string, string>)[a.kind] || 'DOC'}</span>
                    <span className="list-main">
                      <span className="list-title">{a.title || `Artifact #${a.id}`}</span>
                      <span className="list-sub">{(a.kind || '').toUpperCase()}{meta ? ` · ${meta}` : ''}{a.public ? ' · public' : ' · private'}</span>
                    </span>
                    <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
                  </div>
                );
              })}
            </ListGroup>
          )
        ) : (
          !mediaItems.length ? (
            <ListGroup><div style={{ padding: 4 }}><div className="lib-empty-small">No files yet. Upload one above.</div></div></ListGroup>
          ) : (
            <ListGroup>
              {mediaItems.map((f) => (
                <div key={f.name} className="list-row">
                  <span className="file-type-icon" aria-hidden="true">FILE</span>
                  <span className="list-main">
                    <span className="list-title">{f.name}</span>
                    <span className="list-sub">{f.chunks} chunks · {f.size} bytes</span>
                  </span>
                </div>
              ))}
            </ListGroup>
          )
        )
      )}
      </div>
    </>
  );

  const detailPane = detail ? (
    <ArtifactBody detail={detail} preview={preview} onShare={(a) => void share(a)} />
  ) : tab === 'media' ? (
    <div className="empty">Files appear here after you upload them.</div>
  ) : !arts.length ? (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>No artifacts yet</h2>
      <p className="small">Generate one of these to get started.</p>
      <div className="lib-detail-examples" data-testid="lib-detail-examples" style={{ display: 'grid', gap: 8, marginTop: 12 }}>
        {EXAMPLES.map((ex) => (
          <button key={ex.title} type="button" className="list-row" onClick={() => { setFormTitle(ex.title); setFormKind(ex.kind); setFormPrompt(ex.prompt); setCreateOpen(true); }} style={{ textAlign: 'left' }}>
            <span className="list-main"><span className="list-title">{ex.title}</span><span className="list-sub">{ex.kind.toUpperCase()}</span></span>
            <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
          </button>
        ))}
      </div>
    </div>
  ) : (
    <div className="empty">Select an item to preview.</div>
  );

  return (
    <div className="page-scroll">
      <PageHeader title="Library" wide actionLabel={tab === 'artifacts' ? '+' : undefined} onAction={tab === 'artifacts' ? () => setCreateOpen(true) : undefined} />
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">{detailPane}</div>
      </div>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} label="New artifact">
        <SheetHeader title="New artifact" onClose={() => setCreateOpen(false)} onSave={() => void create()} />
        <label className="form-label" htmlFor="art-title">Title</label>
        <input id="art-title" type="text" placeholder="Title" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} aria-label="Artifact title" />
        <span className="form-label" id="art-type-label">Type</span>
        <div className="chip-row" role="radiogroup" aria-labelledby="art-type-label">
          {([['pdf', 'PDF'], ['docx', 'DOCX'], ['xlsx', 'XLSX'], ['pptx', 'PPTX'], ['html', 'Page']] as const).map(([v, l]) => (
            <button key={v} type="button" className="chip" role="radio" aria-checked={formKind === v} onClick={() => setFormKind(v)}>{l}</button>
          ))}
        </div>
        <label className="form-label" htmlFor="art-prompt">Prompt</label>
        <textarea id="art-prompt" rows={3} placeholder="What should the document say?" value={formPrompt} onChange={(e) => setFormPrompt(e.target.value)} aria-label="Artifact prompt" />
      </Sheet>

      <ArtifactSheet detail={detail} onClose={() => setDetail(null)} preview={preview} onShare={(a) => void share(a)} />
    </div>
  );
}

function ArtifactBody({ detail, preview, onShare }: { detail: Artifact; preview: React.ReactNode; onShare: (a: Artifact) => void }) {
  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{detail.title || `Artifact #${detail.id}`}</h2>
      <p className="small">{(detail.kind || '').toUpperCase()} · {detail.public ? 'public' : 'private'}{detail.created_at ? ` · ${new Date(detail.created_at * 1000).toLocaleDateString()}` : ''}</p>
      <div style={{ marginTop: 12 }}>{preview}</div>
      <div className="actions" style={{ marginTop: 12 }}>
        <Button variant="secondary" href={`/api/artifacts/${detail.id}/download`} download ariaLabel="Download" title="Download">
          <IconDownload size={18} /> Download
        </Button>
        <Button variant="secondary" onClick={() => onShare(detail)}>{detail.public ? 'Make private' : 'Share'}</Button>
      </div>
    </div>
  );
}

function ArtifactSheet({ detail, onClose, preview, onShare }: { detail: Artifact | null; onClose: () => void; preview: React.ReactNode; onShare: (a: Artifact) => void }) {
  if (!detail) return <Sheet open={false} onClose={onClose} label="Artifact detail">{null}</Sheet>;
  return (
    <Sheet open={true} onClose={onClose} label={`Artifact ${detail.title}`} wrapClassName="detail-sheet-wrap">
      <SheetHeader title={detail.title || `Artifact #${detail.id}`} onClose={onClose} />
      <ArtifactBody detail={detail} preview={preview} onShare={onShare} />
    </Sheet>
  );
}
