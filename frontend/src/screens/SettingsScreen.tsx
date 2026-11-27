import React from 'react';
import { PageHeader, SegmentedControl, Skeleton, SectionLabel, ListGroup, ListRow } from '../components/ui';
import { useAppStore, fmtMoney, fmtRunway } from '../store/store';
import { Avatar } from '../avatar/Avatar';
import { SkillsScreen } from './SkillsScreen';
import { BudgetScreen } from './BudgetScreen';
import * as api from '../api';

const CONN_META: Record<string, { label: string; sub: string; mono: string }> = {
  pinecone: { label: 'Pinecone', sub: 'Memory recall', mono: 'P' },
  box: { label: 'Box', sub: 'Files', mono: 'B' },
  exa: { label: 'Exa', sub: 'Web search', mono: 'E' },
  browserbase: { label: 'Browserbase', sub: 'Hosted browser', mono: 'B' },
  'vocal-bridge': { label: 'Vocal Bridge', sub: 'Voice', mono: 'V' },
  agentmail: { label: 'AgentMail', sub: 'Email', mono: 'A' },
};

export function SettingsScreen() {
  const budget = useAppStore((s) => s.budget);
  const setBudget = useAppStore((s) => s.setBudget);
  const setAvatarPickerOpen = useAppStore((s) => s.setAvatarPickerOpen);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const profile = useAppStore((s) => s.profile);
  const health = useAppStore((s) => s.health);
  const pushToast = useAppStore((s) => s.pushToast);
  const [connectors, setConnectors] = React.useState<api.Connector[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [connOut, setConnOut] = React.useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const section = useAppStore((s) => s.settingsSection);
  const setSection = useAppStore((s) => s.setSettingsSection);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { setBudget(await api.getBudget()); } catch { /* ignore */ }
    try { const d = await api.listConnectors(); setConnectors(d.connectors || []); } catch { setConnectors([]); }
    setLoading(false);
  }, [setBudget]);
  React.useEffect(() => { void load(); }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    try { await api.refreshConnectors(); pushToast('Connections refreshed.'); await load(); }
    finally { setRefreshing(false); }
  };

  const connAction = async (name: string, label: string, fn: () => Promise<string>) => {
    setBusyAction(name + label);
    try { const result = await fn(); setConnOut((o) => ({ ...o, [name + label]: result })); }
    finally { setBusyAction(null); }
  };

  const resetDemo = async () => {
    if (!window.confirm('Reset demo data? This clears budgets, chats, and memory edits.')) return;
    try {
      await api.resetBudget();
      pushToast('Demo data reset.');
      await load();
    } catch { pushToast('Reset failed.'); }
  };

  const cap = budget?.abs_cap ?? budget?.hard_stop ?? 0;
  const spent = budget?.spent ?? 0;
  const pct = cap ? Math.min(100, (100 * spent) / cap) : 0;

  const SECTIONS = ['Little Muse', 'Model', 'Budget', 'Connectors', 'Skills', 'Appearance', 'Data'];

  return (
    <div className="page-scroll">
      <PageHeader title="Settings" />
      {loading && !budget ? <Skeleton lines={3} /> : (
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="Settings sections">
            {SECTIONS.map((s) => (
              <button key={s} type="button" className="settings-nav-item" aria-current={section === s} onClick={() => setSection(s)}>{s}</button>
            ))}
          </nav>
          <div>
          <section className="settings-section" data-name="Little Muse" data-active={section === 'Little Muse'}>
          <SectionLabel>Little Muse</SectionLabel>
          <ListGroup>
            <ListRow
              leading={<Avatar size="sm" />}
              title={profile.name}
              subtitle="Edit avatar"
              onClick={() => setAvatarPickerOpen(true)}
            />
          </ListGroup>
          </section>

          <section className="settings-section" data-name="Model" data-active={section === 'Model'}>
          <SectionLabel>Model</SectionLabel>
          <ListGroup>
            <ListRow
              title="Muse Ember"
              subtitle="via Fly gateway"
            />
            <ListRow
              title="Effort"
              subtitle={health ? `${health.provider_display || health.provider} · ${health.model}` : 'Default effort — answers are full unless budget is tight'}
            />
          </ListGroup>
          </section>

          <section className="settings-section" data-name="Budget" data-active={section === 'Budget'}>
          <SectionLabel>Budget</SectionLabel>
          <ListGroup>
            <ListRow
              title={`${fmtMoney(spent)} of ${fmtMoney(cap)}`}
              subtitle={`${Number(budget?.cache_hit_pct ?? 0).toFixed(0)}% cached · runway ${fmtRunway(budget?.projected_days)}`}
              trailing={<span className="budget-ring" aria-hidden="true" style={{ marginLeft: 0 }}><svg aria-hidden="true" viewBox="0 0 24 24"><circle className="ring-bg" cx="12" cy="12" r="9" /><circle className={`ring-fg${budget?.readonly ? ' full' : budget?.terse ? ' warn' : ''}`} cx="12" cy="12" r="9" strokeDasharray="56.55" strokeDashoffset={String(56.55 * (1 - pct / 100))} /></svg></span>}
            />
          </ListGroup>
          <BudgetScreen bare />
          </section>

          <section className="settings-section" data-name="Connectors" data-active={section === 'Connectors'}>
          <SectionLabel right={<button className="link-btn" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? 'Refreshing…' : 'Refresh connections'}</button>}>Connectors</SectionLabel>
          <ListGroup>
            {connectors.map((c) => {
              const meta = CONN_META[c.name] ?? { label: c.name, sub: '', mono: '?' };
              const open = expanded === c.name;
              const out = connOut[c.name] ?? '';
              return (
                <React.Fragment key={c.name}>
                  <div className="list-row" role="button" tabIndex={0} aria-expanded={open} onClick={() => setExpanded(open ? null : c.name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(open ? null : c.name); } }} style={{ cursor: 'pointer' }}>
                    <span className="conn-tile" data-conn={c.name} aria-hidden="true">{meta.mono}</span>
                    <span className="list-main">
                      <span className="list-title">{meta.label}</span>
                      {meta.sub && <span className="list-sub">{meta.sub}</span>}
                    </span>
                    {(c.via_gateway || c.enabled) ? <span className="pill pill-connected">Connected</span> : <span className="pill pill-off">Off</span>}
                    <span className="list-chev" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
                  </div>
                  {open && (
                    <div className="conn-detail">
                      <div>{c.via_gateway ? 'Connected via Fly gateway' : c.enabled ? 'Connected' : 'Not connected'} · Key from <code>{c.key_env}</code> · {c.key_present ? 'key present' : 'no key'}{c.gateway_base_url ? <><br />Gateway: <code>{c.gateway_base_url}</code></> : null}</div>
                      {c.name === 'pinecone' && c.enabled && (
                        <div className="actions"><button className="secondary" disabled={busyAction === c.name + 'Create index (approval)'} onClick={() => void connAction(c.name, 'Create index (approval)', async () => { const r = await api.pineconeCreateIndex(); return (r as { error?: string }).error ?? 'Proposed create-index approval — see Inbox.'; })}>Create index (approval)</button></div>
                      )}
                      {c.name === 'box' && c.enabled && (
                        <div className="actions">
                          <button className="secondary" disabled={busyAction === c.name + 'List files'} onClick={() => void connAction(c.name, 'List files', async () => { const r = await api.boxList() as { error?: string; files?: { name?: string; title?: string; id?: string }[] }; return r.error ?? ((r.files || []).length ? (r.files || []).map((f) => f.name || f.title || f.id || '').join(', ') : 'Root folder is empty.'); })}>List files</button>
                          <button className="secondary" disabled={busyAction === c.name + 'Upload an artifact (approval)'} onClick={() => void connAction(c.name, 'Upload an artifact (approval)', async () => { const list = await api.listArtifacts(); const first = (list.artifacts || [])[0]; if (!first) return 'No artifacts to upload yet.'; const r = await api.boxUploadArtifact(first.id); return (r as { error?: string }).error ?? 'Proposed Box upload approval — see Inbox.'; })}>Upload an artifact (approval)</button>
                        </div>
                      )}
                      {c.name === 'agentmail' && c.enabled && (
                        <div className="actions"><button className="secondary" disabled={busyAction === c.name + 'List inboxes'} onClick={() => void connAction(c.name, 'List inboxes', async () => { const r = await api.agentmailInboxes() as { error?: string; inboxes?: { email?: string; id?: string }[] }; return r.error ?? ((r.inboxes || []).length ? (r.inboxes || []).map((i) => i.email || i.id || '').join(', ') : 'No inboxes.'); })}>List inboxes</button></div>
                      )}
                      {c.name === 'browserbase' && c.enabled && (
                        <BrowserFetch onAction={connAction} name={c.name} busy={busyAction === c.name + 'Fetch (approval)'} />
                      )}
                      {c.name === 'vocal-bridge' && c.enabled && (
                        <div className="actions">
                          <button className="secondary" disabled={busyAction === c.name + 'Status'} onClick={() => void connAction(c.name, 'Status', async () => { const r = await api.vocalStatus() as { error?: string; status?: string }; return r.error ?? `Status: ${r.status ?? 'ok'}`; })}>Status</button>
                          <button className="secondary" disabled={busyAction === c.name + 'Request start-call token (approval)'} onClick={() => void connAction(c.name, 'Request start-call token (approval)', async () => { const r = await api.vocalCallToken(); return (r as { error?: string }).error ?? 'Proposed call-token approval — see Inbox.'; })}>Request start-call token (approval)</button>
                        </div>
                      )}
                      {out && <div className="conn-out small">{out}</div>}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
            {!connectors.length && <div className="empty">No connectors configured.</div>}
          </ListGroup>
          </section>

          <section className="settings-section" data-name="Skills" data-active={section === 'Skills'}>
          <SectionLabel>Skills</SectionLabel>
          <SkillsScreen bare />
          </section>

          <section className="settings-section" data-name="Appearance" data-active={section === 'Appearance'}>
          <SectionLabel>Appearance</SectionLabel>
          <ListGroup>
            <div style={{ padding: 12 }}>
              <SegmentedControl small label="Appearance" value={theme} onChange={(v) => setTheme(v as 'light' | 'dark' | 'auto')} options={[
                { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' },
              ]} />
            </div>
          </ListGroup>
          </section>

          <section className="settings-section" data-name="Data" data-active={section === 'Data'}>
          <SectionLabel>Data</SectionLabel>
          <ListGroup>
            <ListRow title="Reset demo data" subtitle="Clears budgets, chats, and memory edits" onClick={() => void resetDemo()} />
          </ListGroup>
          </section>
          </div>
        </div>
      )}
    </div>
  );
}

function BrowserFetch({ onAction, name, busy }: { onAction: (n: string, l: string, f: () => Promise<string>) => Promise<void>; name: string; busy: boolean }) {
  const [url, setUrl] = React.useState('');
  return (
    <div className="actions">
      <input type="text" placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="URL to fetch" />
      <button className="secondary" disabled={busy} onClick={() => void onAction(name, 'Fetch (approval)', async () => { if (!url.trim()) return 'Enter a public URL first.'; const r = await api.browserbaseFetch(url.trim()); return (r as { error?: string }).error ?? 'Proposed fetch approval — see Inbox.'; })}>Fetch (approval)</button>
    </div>
  );
}
