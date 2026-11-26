import React from 'react';
import { Sheet, SegmentedControl, Skeleton, EmptyState } from './ui';
import { useAppStore } from '../store/store';
import { Avatar } from '../avatar/Avatar';
import * as api from '../api';
import { timeOf } from '../utils/md';

const ICONS: Record<string, string> = {
  list: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  shield: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  clock: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.6M3 4v5h5M12 7v5l3 3"/></svg>',
  finger: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 7.5A3.5 3.5 0 0 1 13.5 4 3.5 3.5 0 0 1 17 7.5"/><path d="M6.5 7A7 7 0 0 1 12 3.5a7 7 0 0 1 8 7c0 3.2-.7 5.6-2 7.5"/><path d="M4.5 13.5c.8 2.8 2.2 5 4.2 6.5"/><path d="M9 9.5a3 3 0 0 1 6 0v1.5c0 2.8-.8 5.5-2.5 8"/></svg>',
  search: '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  chat: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z"/></svg>',
  bell: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7Zm-4 9a2 2 0 0 1-4 0"/></svg>',
  sparkle: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/></svg>',
  check: '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 5-5.5"/></svg>',
  mail: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
};
function activityMeta(kind: string, summary: string): { icon: string; title: string } {
  const s = String(summary || '').toLowerCase();
  if (s.includes('looked up') || s.startsWith('looked in memory') || kind === 'file' || s.includes('searched your files')) return { icon: ICONS.search!, title: 'Memory lookup' };
  if (s.startsWith('replied') || s.startsWith('answered') || kind === 'chat' || kind === 'summary') return { icon: ICONS.chat!, title: 'Replied' };
  if (kind === 'reminder' || kind === 'delivery' || kind === 'schedule' || s.startsWith('set a reminder')) return { icon: ICONS.bell!, title: 'Reminder' };
  if (kind === 'automation' || s.startsWith('set up an automation') || kind === 'idea') return { icon: ICONS.sparkle!, title: kind === 'idea' ? 'Idea' : 'Automation' };
  if (s.startsWith('drafted an email')) return { icon: ICONS.mail!, title: 'Email drafted' };
  if (s.startsWith('saved to memory')) return { icon: ICONS.check!, title: 'Saved to memory' };
  if (kind === 'approval' || s.startsWith('updated a goal') || kind === 'goal' || s.startsWith('created goal')) return { icon: ICONS.check!, title: 'Approval' };
  if (s.startsWith('ran parallel')) return { icon: ICONS.sparkle!, title: 'Parallel checks' };
  if (s.startsWith('made an artifact') || kind === 'artifact') return { icon: ICONS.sparkle!, title: 'Artifact' };
  if (s.startsWith('loaded a skill') || s.startsWith('checked skills') || kind === 'skill') return { icon: ICONS.sparkle!, title: 'Skill' };
  if (s.startsWith('checked reminders') || s.startsWith('cancelled a reminder')) return { icon: ICONS.bell!, title: 'Reminder' };
  if (kind === 'feed') return { icon: ICONS.list!, title: 'Feed' };
  if (kind === 'consolidation' || s.includes('cleaned up memory') || s.includes('consolidation')) return { icon: ICONS.search!, title: 'Memory cleanup' };
  if (kind === 'checkpoint' || kind === 'undo') return { icon: ICONS.clock!, title: 'Checkpoint' };
  const cap = String(kind || 'activity');
  return { icon: ICONS.list!, title: cap.charAt(0).toUpperCase() + cap.slice(1) };
}

type Row = { icon: string; title: string; desc: string; time: string; unread?: boolean; actionLabel?: string; onAction?: () => void; running?: boolean; onStop?: () => void };

export function StatusSheet() {
  const open = useAppStore((s) => s.statusOpen);
  const setOpen = useAppStore((s) => s.setStatusOpen);
  const setAvatarPickerOpen = useAppStore((s) => s.setAvatarPickerOpen);
  const profile = useAppStore((s) => s.profile);
  const streaming = useAppStore((s) => s.streaming);
  const [tab, setTab] = React.useState('activity');
  const [rows, setRows] = React.useState<Row[]>([]);
  const [taskRows, setTaskRows] = React.useState<Row[] | null>(null);
  const [tasksExpanded, setTasksExpanded] = React.useState(true);
  const [todayExpanded, setTodayExpanded] = React.useState(true);
  const [connected, setConnected] = React.useState<boolean | null>(null);
  const [taskCount, setTaskCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);

  const loadHeader = React.useCallback(async () => {
    try {
      const h = await api.getHealth();
      setConnected(h.provider === 'gateway' && h.gateway_available);
    } catch { setConnected((c) => c ?? false); }
    try {
      const sch = await api.listSchedule();
      setTaskCount((sch.items || []).filter((i) => i.status === 'active').length);
    } catch { /* ignore */ }
  }, []);

  const loadTab = React.useCallback(async (name: string) => {
    setTab(name);
    setLoading(true);
    setRows([]); setTaskRows(null);
    void loadHeader();
    try {
      if (name === 'activity') {
        const tl = await api.getTimeline(40);
        setRows((tl.events || []).map((e) => {
          const m = activityMeta(e.kind, e.summary);
          return { icon: m.icon, title: m.title, desc: e.summary, time: timeOf(e.ts), unread: /fail|refus|late|error/i.test(e.summary) };
        }));
        try {
          const sch = await api.listSchedule();
          setTaskRows((sch.items || []).filter((i) => i.status === 'active').map((x) => ({ icon: ICONS.clock!, title: x.title, desc: `Scheduled ${x.kind}`, time: '' })));
        } catch { setTaskRows([]); }
      } else if (name === 'approvals') {
        const d = await api.getInbox();
        setRows((d.approvals || []).map((a) => ({ icon: ICONS.shield!, title: a.title || a.kind, desc: `${a.kind} · ${a.status}`, time: '', unread: a.status === 'pending', actionLabel: a.status === 'pending' ? 'Review' : undefined, onAction: a.status === 'pending' ? () => { setOpen(false); window.location.hash = '#/inbox'; } : undefined })));
      } else if (name === 'connectors') {
        const d = await api.listConnectors();
        setRows((d.connectors || []).map((c) => ({ icon: ICONS.chat!, title: c.name, desc: c.via_gateway ? 'Connected via Fly gateway' : c.enabled ? 'Connected' : 'Not connected', time: '' })));
      } else if (name === 'memory') {
        const files = await api.listMemoryFiles();
        setRows((files.files || []).slice(0, 8).map((f) => ({ icon: ICONS.finger!, title: f, desc: 'Memory file', time: '', actionLabel: 'Open', onAction: () => { setOpen(false); window.location.hash = '#/memory'; } })));
      } else if (name === 'inbox') {
        const d = await api.getInbox();
        setRows((d.emails || []).map((e) => ({ icon: ICONS.mail!, title: e.subject || '(no subject)', desc: `${e.from_addr ?? ''} — ${String(e.body || '').slice(0, 120)}`, time: '' })));
      }
    } finally { setLoading(false); }
  }, [loadHeader, setOpen]);

  React.useEffect(() => { if (open) void loadTab('activity'); }, [open, loadTab]);

  const share = async () => {
    const text = `Little Muse — ${connected ? 'Connected' : 'Offline mode'}`;
    const data = { title: 'Little Muse status', text, url: window.location.href };
    try { if (navigator.share) await navigator.share(data); else await navigator.clipboard.writeText(window.location.href); } catch { /* dismissed */ }
    useAppStore.getState().pushToast('Shared');
  };
  const stopWork = async () => {
    try {
      const sch = await api.listSchedule();
      const first = (sch.items || []).find((i) => i.status === 'active');
      if (first) await api.cancelSchedule(first.id);
      await loadTab('activity');
    } catch { /* ignore */ }
  };

  return (
    <Sheet open={open} onClose={() => setOpen(false)} label="Status">
      <div className="status-head">
        <button className="icon-btn status-circle-btn" onClick={() => setOpen(false)} aria-label="Close status" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        <button className="icon-btn status-circle-btn" onClick={() => void share()} aria-label="Share status" title="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0-4 4m4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" /></svg></button>
      </div>
      <div className="status-hero">
        <div className="status-av-wrap">
          <Avatar size="lg" />
          <button className="edit-badge" onClick={() => { setOpen(false); setAvatarPickerOpen(true); }} aria-label="Edit avatar" title="Edit avatar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3.5 20.5 7 8 19.5 4 20l.5-4L17 3.5Z" /></svg></button>
        </div>
        <div className="status-hero-name">{profile.name}</div>
        <div className="status-hero-status"><span className={`bolt-badge${connected === false ? ' offline' : ''}`} aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" /></svg></span><span>{connected == null ? '…' : connected ? 'Connected' : 'Offline mode'}</span></div>
        <div className="small">{streaming ? 'Working…' : ''}</div>
      </div>
      <SegmentedControl label="Status sections" value={tab} onChange={(v) => void loadTab(v)} panelId="status-panel" options={[
        { value: 'activity', label: 'Activity', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg> },
        { value: 'approvals', label: 'Approvals', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3Z" /><path d="m9 12 2 2 4-4" /></svg> },
        { value: 'connectors', label: 'Connectors', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M9 20h6M12 16v4" /></svg> },
        { value: 'memory', label: 'Memory', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 7.5A3.5 3.5 0 0 1 13.5 4 3.5 3.5 0 0 1 17 7.5" /><path d="M6.5 7A7 7 0 0 1 12 3.5a7 7 0 0 1 8 7c0 3.2-.7 5.6-2 7.5" /><path d="M4.5 13.5c.8 2.8 2.2 5 4.2 6.5" /><path d="M9 9.5a3 3 0 0 1 6 0v1.5c0 2.8-.8 5.5-2.5 8" /></svg> },
        { value: 'inbox', label: 'Inbox', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg> },
      ]} />
      {taskRows !== null && (
        <button className="collapsible-head" aria-expanded={tasksExpanded} onClick={() => setTasksExpanded(!tasksExpanded)}>
          <span>{taskCount} scheduled task{taskCount === 1 ? '' : 's'}</span>
          <svg className="chev" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: tasksExpanded ? '' : 'rotate(180deg)' }}><path d="m6 15 6-6 6 6" /></svg>
        </button>
      )}
      <button className="collapsible-head" aria-expanded={todayExpanded} onClick={() => setTodayExpanded(!todayExpanded)}>
        <span>Today</span>
        <svg className="chev" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: todayExpanded ? '' : 'rotate(180deg)' }}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div role="tabpanel" id="status-panel" aria-label="Status details">
        {loading && <Skeleton lines={3} />}
        {!loading && taskRows !== null && tasksExpanded && taskRows.map((r, i) => (
          <div key={`t${i}`} className="activity-row"><span className="activity-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: r.icon }} /><span className="activity-text"><span className="activity-title">{r.title}</span><span className="activity-desc">{r.desc}</span></span></div>
        ))}
        {!loading && !rows.length && (!taskRows || !tasksExpanded || !taskRows.length) && <EmptyState message="Nothing running right now" />}
        {!loading && rows.length > 0 && todayExpanded && rows.map((r, idx) => {
          const isRunning = streaming && idx === 0 && tab === 'activity';
          return (
            <div key={idx} className={`activity-row${isRunning ? ' running' : ''}`}>
              <span className="activity-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: r.icon }} />
              <span className="activity-text"><span className="activity-title">{r.title}</span><span className="activity-desc">{r.desc}</span>{r.time && <span className="activity-time">{r.time}</span>}</span>
              {r.unread && <span className="unread-dot" aria-label="Unread" />}
              {isRunning && <button className="stop-btn" aria-label="Stop current work" title="Stop current work" onClick={() => void stopWork()}><span /><small>Stop</small></button>}
              {r.actionLabel && r.onAction && <button className="secondary" onClick={r.onAction}>{r.actionLabel}</button>}
            </div>
          );
        })}
      </div>
      <div className="status-foot small">Status is built from your real Timeline, reminders, approvals, and memory.</div>
    </Sheet>
  );
}
