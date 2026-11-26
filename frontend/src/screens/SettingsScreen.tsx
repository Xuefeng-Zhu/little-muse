import React from 'react';
import { Card, PageHeader, SegmentedControl, Skeleton } from '../components/ui';
import { useAppStore, fmtMoney, fmtRunway } from '../store/store';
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
  const pushToast = useAppStore((s) => s.pushToast);
  const [connectors, setConnectors] = React.useState<api.Connector[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [connOut, setConnOut] = React.useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = React.useState<string | null>(null);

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

  const pct = budget?.abs_cap ? Math.min(100, (100 * budget.spent) / budget.abs_cap) : 0;
  const pctHard = budget?.hard_stop ? Math.min(100, (100 * budget.spent) / budget.hard_stop) : 0;

  return (
    <div className="page-scroll">
      <PageHeader title="Settings" />
      {loading && !budget ? <Skeleton lines={3} /> : (
        <>
          <Card>
            <h3 className="card-title">Budget</h3>
            <div className="set-budget-line">{fmtMoney(budget?.spent ?? 0)} of {fmtMoney(budget?.abs_cap ?? budget?.hard_stop ?? 0)} used</div>
            <div className="bar" role="progressbar" aria-label="Budget used" aria-valuenow={pct}><div className={budget?.readonly ? 'full' : budget?.terse ? 'warn' : ''} style={{ width: `${pct}%` }} /></div>
            <div className="settings-budget-line small">{fmtMoney(budget?.spent ?? 0)} spent · {fmtMoney(budget?.remaining ?? 0)} left to the {fmtMoney(budget?.hard_stop ?? 0)} hard stop · Runway {fmtRunway(budget?.projected_days)} · Cache {Number(budget?.cache_hit_pct ?? 0).toFixed(0)}%</div>
            <button className="ios-row details-row" onClick={() => { window.location.hash = '#/budget'; }}><span className="ios-label">Details</span><svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></button>
          </Card>
          <Card>
            <div className="card-head-row">
              <h3 className="card-title" style={{ margin: 0 }}>Connectors</h3>
              <span><button className="link-btn" onClick={() => void refresh()} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button></span>
            </div>
            <div className="ios-list">
              {connectors.map((c) => {
                const meta = CONN_META[c.name] ?? { label: c.name, sub: '', mono: '?' };
                const open = expanded === c.name;
                const out = connOut[c.name] ?? '';
                return (
                  <React.Fragment key={c.name}>
                    <button className="ios-row" aria-expanded={open} onClick={() => setExpanded(open ? null : c.name)}>
                      <span className="conn-tile" data-conn={c.name} aria-hidden="true">{meta.mono}</span>
                      <span className="ios-label"><strong>{meta.label}</strong>{meta.sub && <span className="ios-sub">{meta.sub}</span>}</span>
                      {(c.via_gateway || c.enabled) ? <span className="pill pill-connected">Connected</span> : <span className="pill pill-off">Off</span>}
                      <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                    </button>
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
            </div>
          </Card>
          <Card>
            <h3 className="card-title">Budget details</h3>
            <div className="small">
              <div>Mode: <span className={`mode ${budget?.mode ?? ''}`}>{budget?.mode ?? '…'}</span> · Cache hit: {Number(budget?.cache_hit_pct ?? 0).toFixed(1)}% · Today: {fmtMoney(budget?.today_spent ?? 0)} / {fmtMoney(budget?.daily_cap ?? 0)} · Per-turn cap: {fmtMoney(budget?.per_turn_cap ?? 0)} · Calls: {budget?.calls ?? 0}{budget?.projected_days != null ? ` · Projected runway: ${Math.round(budget.projected_days)} days` : ''} · Provider: {budget?.provider_display ?? budget?.provider ?? ''} ({budget?.model ?? ''})</div>
              <div className="bar"><div style={{ width: `${pctHard}%` }} /></div>
            </div>
          </Card>
          <Card>
            <h3 className="card-title">Appearance</h3>
            <div className="ios-list">
              <button className="ios-row" onClick={() => setAvatarPickerOpen(true)}><span className="ios-label">Avatar</span><svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></button>
            </div>
            <div style={{ marginTop: 12 }}>
              <SegmentedControl small label="Appearance" value={theme} onChange={(v) => setTheme(v as 'light' | 'dark' | 'auto')} options={[
                { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' },
              ]} />
            </div>
          </Card>
        </>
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
