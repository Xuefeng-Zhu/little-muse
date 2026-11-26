import React from 'react';
import { Card, PageHeader, Skeleton, EmptyState } from '../components/ui';
import * as api from '../api';

type SkillMeta = { name: string; description: string; triggers: string[] };

export function SkillsScreen() {
  const [skills, setSkills] = React.useState<SkillMeta[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editor, setEditor] = React.useState('');
  const [msg, setMsg] = React.useState('');
  const [selected, setSelected] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const d = await api.listSkills(); setSkills(d.skills || []); } catch { setSkills([]); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const open = async (name: string) => {
    setSelected(name);
    try {
      const full = await api.getSkill(name);
      const content = full.body ? `---\nname: ${full.name}\ndescription: ${full.description}\ntriggers: [${(full.triggers || []).join(', ')}]\n---\n\n${full.body}` : '';
      setEditor(content);
    } catch { setEditor(''); }
  };

  const save = async () => {
    const r = await api.saveSkill(editor);
    setMsg(r.error ? String(r.error) : `Saved skill ${r.name}`);
    await load();
  };

  const del = async () => {
    const m = editor.match(/name:\s*([a-z0-9-]+)/);
    if (!m?.[1]) { setMsg('Name the skill in front matter first.'); return; }
    const res = await fetch(`/api/skills/${encodeURIComponent(m[1])}`, { method: 'DELETE' });
    setMsg(res.ok ? 'Deleted' : 'Not found');
    if (res.ok) { setEditor(''); setSelected(null); await load(); }
  };

  return (
    <div className="page-scroll">
      <PageHeader title="Skills" />
      <Card>
        <h3 className="card-title">Skills</h3>
        <div className="small">Reusable playbooks for common tasks</div>
        <div className="skill-list">
          {loading && !skills.length ? <Skeleton lines={3} /> : !skills.length ? (
            <EmptyState message="No skills yet — create one below." />
          ) : skills.map((s) => (
            <div key={s.name} className="skill-row">
              <div style={{ flex: 1 }}>
                <strong>{s.name}</strong> — {s.description} <span className="pill">{(s.triggers || []).join(', ')}</span>
              </div>
              <button className={`secondary${selected === s.name ? ' pill-on' : ''}`} onClick={() => void open(s.name)}>Open</button>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h3 className="card-title">Edit / create a skill</h3>
        <div className="row"><textarea rows={10} placeholder={"---\nname: my-skill\ndescription: What it does.\ntriggers: [phrase one, phrase two]\n---\n\nPlaybook body…"} value={editor} onChange={(e) => setEditor(e.target.value)} aria-label="Skill editor" /></div>
        <div className="row">
          <button className="go" onClick={() => void save()}>Save skill</button>
          <button className="secondary" onClick={() => void del()}>Delete</button>
          <span className="small">{msg}</span>
        </div>
      </Card>
    </div>
  );
}
