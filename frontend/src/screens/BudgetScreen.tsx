import React from 'react';
import { Card, PageHeader, Skeleton } from '../components/ui';
import * as api from '../api';
import { fmtMoney, fmtRunway } from '../store/store';

export function BudgetScreen() {
  const [budget, setBudget] = React.useState<api.Budget | null>(null);
  const [ledger, setLedger] = React.useState<api.LedgerCall[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { setBudget(await api.getBudget()); setLedger((await api.getLedger(15)).calls || []); } catch { /* ignore */ }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  if (loading && !budget) return <div className="page-scroll"><PageHeader title="Budget" /><Skeleton lines={4} /></div>;
  if (!budget) return <div className="page-scroll"><PageHeader title="Budget" /><Card><div className="empty">Unable to load budget.</div></Card></div>;

  const pct = budget.hard_stop ? Math.min(100, (100 * budget.spent) / budget.hard_stop) : 0;
  const features = Object.entries(budget.per_feature || {}).map(([k, v]) => ({ k, v }));
  const buckets = Object.entries(budget.per_bucket || {}).map(([k, v]) => ({ k, v }));

  return (
    <div className="page-scroll">
      <PageHeader title="Budget" />
      <Card>
        <div className="big">{fmtMoney(budget.spent)} spent</div>
        <div>{fmtMoney(budget.remaining)} left to the {fmtMoney(budget.hard_stop)} hard stop ({fmtMoney(budget.abs_cap)} product cap)</div>
        <div className="bar" role="progressbar" aria-label="Budget used" aria-valuenow={Math.round(pct)}><div className={budget.readonly ? 'full' : budget.terse ? 'warn' : ''} style={{ width: `${pct}%` }} /></div>
        <div className="small" style={{ marginTop: 8 }}>
          Mode: <span className={`mode ${budget.mode}`}>{budget.mode}</span>
          {' '}· Cache hit: {Number(budget.cache_hit_pct || 0).toFixed(1)}%
          {' '}· Today: {fmtMoney(budget.today_spent)} / {fmtMoney(budget.daily_cap)}
          {' '}· Per-turn cap: {fmtMoney(budget.per_turn_cap)}
          {' '}· Calls: {budget.calls}
          {budget.projected_days != null ? ` · Projected runway: ${Math.round(budget.projected_days)} days` : ''}
          {` · Runway ${fmtRunway(budget.projected_days)} · Provider ${budget.provider_display || budget.provider} (${budget.model})`}
        </div>
      </Card>

      <Card>
        <h3 className="card-title">Per-feature spend</h3>
        {features.length ? (
          <table><thead><tr><th>Feature</th><th>Spent</th><th>Calls</th><th style={{ width: 140 }}>Share</th></tr></thead>
            <tbody>{features.map(({ k, v }) => {
              const max = Math.max(...features.map((f) => f.v.spent), budget.spent || 1);
              const w = Math.min(100, max ? (100 * v.spent) / max : 0);
              return <tr key={k}><td>{k}</td><td>{fmtMoney(v.spent)}</td><td>{v.calls}</td><td><div className="bar" style={{ margin: 0 }}><div style={{ width: `${w}%` }} /></div></td></tr>;
            })}</tbody></table>
        ) : <div className="empty">No calls yet.</div>}
      </Card>

      <Card>
        <h3 className="card-title">Per-bucket spend</h3>
        {buckets.length ? (
          <table><thead><tr><th>Bucket</th><th>Spent</th><th>Calls</th><th style={{ width: 140 }}>Share</th></tr></thead>
            <tbody>{buckets.map(({ k, v }) => {
              const max = Math.max(...buckets.map((b) => b.v.spent), budget.spent || 1);
              const w = Math.min(100, max ? (100 * v.spent) / max : 0);
              return <tr key={k}><td>{k}</td><td>{fmtMoney(v.spent)}</td><td>{v.calls}</td><td><div className="bar" style={{ margin: 0 }}><div style={{ width: `${w}%` }} /></div></td></tr>;
            })}</tbody></table>
        ) : <div className="empty">No calls yet.</div>}
      </Card>

      <Card>
        <h3 className="card-title">Recent calls</h3>
        {ledger.length ? (
          <table><thead><tr><th>Time (UTC)</th><th>Feature</th><th>Cost</th><th>Status</th></tr></thead>
          <tbody>{ledger.map((c, i) => <tr key={i}><td>{c.ts_iso.slice(0, 19).replace('T', ' ')}</td><td>{c.feature}</td><td>{fmtMoney(c.cost_usd)}</td><td>{c.status}</td></tr>)}</tbody></table>
        ) : <div className="empty">No calls yet.</div>}
      </Card>

      <Card><button className="go" onClick={() => void api.resetBudget().then(load)}>Reset ledger (demo)</button></Card>
    </div>
  );
}
