import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState, Sheet, SheetHeader } from '../components/ui';
import * as api from '../api';
import { useAppStore } from '../store/store';

type SkillMeta = { name: string; description: string; triggers: string[] };

function titleCase(slug: string): string {
  const words = (slug || '').split(/[-_\s]+/).filter(Boolean).join(' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const BUILT_IN = new Set(['memory', 'reminders', 'feed', 'budget', 'artifacts']);

export function SkillsScreen({ bare = false }: { bare?: boolean }) {
  const [skills, setSkills] = React.useState<SkillMeta[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editor, setEditor] = React.useState('');
  const [msg, setMsg] = React.useState('');
  const [selected, setSelected] = React.useState<SkillMeta | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editMode, setEditMode] = React.useState(false);
  const setCurrentChatId = useAppStore((s) => s.setCurrentChatId);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listSkills(); setSkills(d.skills || []); } catch { setSkills([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  // Desktop: keep the detail pane populated with the first skill.
  React.useEffect(() => {
    if (loading || selected || !skills.length) return;
    if (!Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) return;
    const first = skills[0] as SkillMeta;
    setSelected(first); setEditMode(false);
    api.getSkill(first.name).then((full) => {
      const content = full.body ? `---\nname: ${full.name}\ndescription: ${full.description}\ntriggers: [${(full.triggers || []).join(', ')}]\n---\n\n${full.body}` : '';
      setEditor(content);
    }).catch(() => setEditor(''));
  }, [loading, skills, selected]);

  React.useEffect(() => {
    if (selected) {
      const found = skills.find((s) => s.name === selected.name);
      if (found) setSelected(found);
    }
  }, [skills, selected?.name]);

  const open = async (s: SkillMeta) => {
    setSelected(s); setEditMode(false);
    try {
      const full = await api.getSkill(s.name);
      const content = full.body ? `---\nname: ${full.name}\ndescription: ${full.description}\ntriggers: [${(full.triggers || []).join(', ')}]\n---\n\n${full.body}` : '';
      setEditor(content);
    } catch { setEditor(''); }
  };

  const save = async () => {
    const r = await api.saveSkill(editor);
    setMsg(r.error ? String(r.error) : `Saved skill ${r.name}`);
    setEditMode(false); setCreateOpen(false);
    await load();
  };

  const del = async () => {
    const m = editor.match(/name:\s*([a-z0-9-]+)/);
    if (!m?.[1]) { setMsg('Name the skill in front matter first.'); return; }
    const res = await fetch(`/api/skills/${encodeURIComponent(m[1])}`, { method: 'DELETE' });
    setMsg(res.ok ? 'Deleted' : 'Not found');
    if (res.ok) { setEditor(''); setSelected(null); await load(); }
  };

  const runInChat = async (s: SkillMeta) => {
    try {
      const chats = await api.listChats();
      let id = useAppStore.getState().currentChatId;
      if (id == null && chats.chats.length) { id = chats.chats[0]?.id ?? null; if (id != null) setCurrentChatId(id); }
      if (id == null) {
        const c = await api.createChat('Untitled chat');
        setCurrentChatId(c.id);
      }
    } catch { /* ignore */ }
    window.location.hash = '#/chat';
    try { sessionStorage.setItem('lm-discuss', `Run the ${s.name} skill: `); } catch { /* ignore */ }
    setTimeout(() => {
      const inp = document.getElementById('chat-input') as HTMLInputElement | null;
      if (inp) { inp.value = `Run the ${s.name} skill: `; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); }
    }, 60);
  };

  const builtIn = skills.filter((s) => BUILT_IN.has(s.name));
  const yours = skills.filter((s) => !BUILT_IN.has(s.name));

  const renderGroup = (label: string, items: SkillMeta[]) => (
    <>
      <SectionLabel>{label}</SectionLabel>
      <ListGroup>
        {items.map((s) => (
          <div key={s.name} className={`list-row${selected?.name === s.name ? ' is-selected' : ''}`} role="button" tabIndex={0} onClick={() => void open(s)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void open(s); } }} style={{ cursor: 'pointer' }}>
            <span className="list-main">
              <span className="list-title">{titleCase(s.name)}</span>
              <span className="list-sub">{s.description}</span>
            </span>
            <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
          </div>
        ))}
      </ListGroup>
    </>
  );

  const listPane = (
    loading && !skills.length ? <Skeleton lines={3} /> : !skills.length ? (
      <ListGroup><div style={{ padding: 4 }}><EmptyState message="No skills yet." actionLabel="New skill" onAction={() => { setEditor('---\nname: my-skill\ndescription: What it does.\ntriggers: [phrase one, phrase two]\n---\n\nPlaybook body…'); setCreateOpen(true); }} /></div></ListGroup>
    ) : (
      <>
        {builtIn.length > 0 && renderGroup('Built-in', builtIn)}
        {yours.length > 0 && renderGroup('Yours', yours)}
      </>
    )
  );

  const body = (
    <>
      {!bare && <PageHeader title="Skills" wide subtitle="Reusable playbooks for common tasks" actionLabel="+" onAction={() => { setEditor('---\nname: my-skill\ndescription: What it does.\ntriggers: [phrase one, phrase two]\n---\n\nPlaybook body…'); setCreateOpen(true); }} />}
      <div className="two-pane">
        <div className="two-pane-list">{listPane}</div>
        <div className="two-pane-detail">
          {selected ? (
            <SkillBody skill={selected} editor={editor} msg={msg} editMode={editMode} onEdit={() => setEditMode(true)} onSave={() => void save()} onDelete={() => void del()} onRun={() => void runInChat(selected)} onEditor={(t) => setEditor(t)} onCancel={() => setEditMode(false)} />
          ) : <EmptyState message={skills.length ? 'Select a skill to open it.' : 'No skills yet.'} actionLabel={skills.length ? undefined : 'New skill'} onAction={skills.length ? undefined : () => { setEditor('---\nname: my-skill\ndescription: What it does.\ntriggers: [phrase one, phrase two]\n---\n\nPlaybook body…'); setCreateOpen(true); }} />}
        </div>
      </div>

      <Sheet open={!!selected} onClose={() => setSelected(null)} label="Skill detail" wrapClassName="detail-sheet-wrap">
        {selected && <SkillBody skill={selected} editor={editor} msg={msg} editMode={editMode} onEdit={() => setEditMode(true)} onSave={() => void save()} onDelete={() => void del()} onRun={() => void runInChat(selected)} onEditor={(t) => setEditor(t)} onCancel={() => setEditMode(false)} onClose={() => setSelected(null)} />}
      </Sheet>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} label="New skill">
        <SheetHeader title="New skill" onClose={() => setCreateOpen(false)} onSave={() => void save()} />
        <textarea rows={10} placeholder={"---\nname: my-skill\ndescription: What it does.\ntriggers: [phrase one, phrase two]\n---\n\nPlaybook body…"} value={editor} onChange={(e) => setEditor(e.target.value)} aria-label="Skill editor" />
        {msg && <div className="small">{msg}</div>}
      </Sheet>
    </>
  );
  if (bare) return body;
  return <div className="page-scroll">{body}</div>;
}

function SkillBody({ skill, editor, msg, editMode, onEdit, onSave, onDelete, onRun, onEditor, onCancel, onClose }: {
  skill: SkillMeta; editor: string; msg: string; editMode: boolean;
  onEdit: () => void; onSave: () => void; onDelete: () => void; onRun: () => void; onEditor: (t: string) => void; onCancel: () => void; onClose?: () => void;
}) {
  return (
    <div>
      {onClose && <SheetHeader title={titleCase(skill.name)} onClose={onClose} />}
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{titleCase(skill.name)}</h2>
      <p className="small">{skill.description}</p>
      {(skill.triggers || []).length > 0 && <p className="small">Triggers: {skill.triggers.join(', ')}</p>}
      {editMode ? (
        <>
          <textarea rows={10} value={editor} onChange={(e) => onEditor(e.target.value)} aria-label="Skill editor" style={{ marginTop: 12 }} />
          <div className="actions">
            <button className="go go-sm" onClick={onSave}>Save</button>
            <button className="secondary" onClick={onCancel}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="go go-sm" onClick={onRun}>Run in chat</button>
            <button className="secondary" onClick={onEdit}>Edit</button>
            <button className="secondary danger" onClick={onDelete}>Delete</button>
          </div>
          {msg && <div className="small" style={{ marginTop: 8 }}>{msg}</div>}
        </>
      )}
    </div>
  );
}
