import React from 'react';
import { PageHeader, Skeleton, SectionLabel, ListGroup, EmptyState } from '../components/ui';
import * as api from '../api';
import { fmtMoney, fmtRunway } from '../store/store';

export function BudgetScreen({ bare = false }: { bare?: boolean }) {
  const [budget, setBudget] = React.useState<api.Budget | null>(null);
  const [ledger, setLedger] = React.useState<api.LedgerCall[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { setBudget(await api.getBudget()); setLedger((await api.getLedger(15)).calls || []); } catch { /* ignore */ }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  if (loading && !budget) { const el = <><PageHeader title="Budget details" /><Skeleton lines={4} /></>; return bare ? el : <div className="page-scroll">{el}</div>; }
  if (!budget) { const el = <><PageHeader title="Budget details" /><ListGroup><div style={{ padding: 4 }}><EmptyState message="Unable to load budget." /></div></ListGroup></>; return bare ? el : <div className="page-scroll">{el}</div>; }

  const cap = budget.hard_stop || 1;
  const pct = Math.min(100, (100 * budget.spent) / cap);
  const features = Object.entries(budget.per_feature || {}).map(([k, v]) => ({ k, v }));
  const maxF = Math.max(1, ...features.map((f) => f.v.spent), budget.spent || 1);

  const body = (
    <>
      {!bare && <PageHeader title="Budget details" subtitle={budget.mode ? `Mode: ${budget.mode}` : undefined} />}

      <div style={{ maxWidth: 'var(--content-max)', margin: '0 auto', width: '100%' }}>
        <svg className="budget-ring-lg" viewBox="0 0 120 120" role="img" aria-label={`Budget ${pct.toFixed(1)}% used`}>
          <circle cx="60" cy="60" r="52" fill="none" stroke="var(--line-soft)" strokeWidth="10" />
          <circle cx="60" cy="60" r="52" fill="none" stroke={budget.readonly ? 'var(--red)' : budget.terse ? 'var(--amber)' : 'var(--green)'} strokeWidth="10" strokeLinecap="round" strokeDasharray="326.7" strokeDashoffset={String(326.7 * (1 - pct / 100))} transform="rotate(-90 60 60)" />
          <text x="60" y="56" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--ink)">{fmtMoney(budget.spent)}</text>
          <text x="60" y="78" textAnchor="middle" fontSize="13" fill="var(--secondary)">of {fmtMoney(budget.hard_stop)}</text>
        </svg>
        <p className="small" style={{ textAlign: 'center' }}>{fmtMoney(budget.remaining)} left · cache {Number(budget.cache_hit_pct || 0).toFixed(1)}% · runway {fmtRunway(budget.projected_days)}</p>

        <SectionLabel>Usage</SectionLabel>
        <ListGroup>
          <div className="list-row"><span className="list-main"><span className="list-title">Today</span></span><span className="list-trailing">{fmtMoney(budget.today_spent)} / {fmtMoney(budget.daily_cap)}</span></div>
          <div className="list-row"><span className="list-main"><span className="list-title">Per-turn cap</span></span><span className="list-trailing">{fmtMoney(budget.per_turn_cap)}</span></div>
          <div className="list-row"><span className="list-main"><span className="list-title">Calls</span></span><span className="list-trailing">{budget.calls}</span></div>
          <div className="list-row"><span className="list-main"><span className="list-title">Provider</span><span className="list-sub">{budget.provider_display || budget.provider} · {budget.model}</span></span></div>
        </ListGroup>

        <SectionLabel>Spend by feature</SectionLabel>
        {features.length ? (
          <ListGroup>
            {features.map(({ k, v }) => {
              const w = Math.min(100, (100 * v.spent) / maxF);
              return (
                <div key={k} className="list-row">
                  <span className="list-main">
                    <span className="list-title">{k}</span>
                    <span className="goalbar" style={{ marginTop: 6 }}><div style={{ width: `${w}%` }} /></span>
                  </span>
                  <span className="list-trailing">{fmtMoney(v.spent)} · {v.calls}</span>
                </div>
              );
            })}
          </ListGroup>
        ) : <ListGroup><div style={{ padding: 4 }}><EmptyState message="No calls yet." /></div></ListGroup>}

        <SectionLabel>Recent calls</SectionLabel>
        {ledger.length ? (
          <ListGroup>
            {ledger.map((c, i) => (
              <div key={i} className="list-row">
                <span className="list-main">
                  <span className="list-title">{c.feature}</span>
                  <span className="list-sub">{c.ts_iso.slice(0, 19).replace('T', ' ')} UTC · {c.status}</span>
                </span>
                <span className="list-trailing">{fmtMoney(c.cost_usd)}</span>
              </div>
            ))}
          </ListGroup>
        ) : <ListGroup><div style={{ padding: 4 }}><EmptyState message="No calls yet." /></div></ListGroup>}

        <div className="actions" style={{ marginTop: 16 }}>
          <button className="secondary" onClick={() => void api.resetBudget().then(load)}>Reset ledger (demo)</button>
          <button className="link-btn" onClick={() => { window.location.hash = '#/settings'; }}>Back to Settings</button>
        </div>
      </div>
    </>
  );
  if (bare) return body;
  return <div className="page-scroll">{body}</div>;
}
