import { create } from 'zustand';
import * as api from '../api';

export type AvatarState = 'idle' | 'thinking' | 'working' | 'happy' | 'needs-you' | 'talk';
export type Theme = 'light' | 'dark' | 'auto';

// Pure: mirrors avatar.js _deriveState (real status only, no fake states).
export function deriveAvatarState(input: {
  streaming: boolean; streamKind: 'thinking' | 'working';
  approvals: number; happyUntil: number; now: number;
}): AvatarState {
  if (input.now < input.happyUntil) return 'happy';
  if (input.streaming) return input.streamKind;
  if (input.approvals > 0) return 'needs-you';
  return 'idle';
}

// Pure: merge a backend /api/status payload into header state.
export type StatusSlice = { text: string; statusKind: string; streaming: boolean; backgroundRunning: boolean; approvalsWaiting: number; readonly: boolean };
export function applyStatusUpdate(prev: StatusSlice, payload: api.AgentStatus, budget?: api.Budget): StatusSlice {
  if (budget?.readonly) return { ...prev, text: 'Read-only — budget spent', statusKind: 'readonly', streaming: prev.streaming, backgroundRunning: prev.backgroundRunning, approvalsWaiting: payload.approvals_waiting };
  if (payload.status === 'running') return { ...prev, text: 'Working…', statusKind: 'running', streaming: payload.streaming, backgroundRunning: payload.background_running, approvalsWaiting: payload.approvals_waiting };
  if (payload.status === 'approvals') return { ...prev, text: payload.text, statusKind: 'approvals', streaming: false, backgroundRunning: false, approvalsWaiting: payload.approvals_waiting };
  return { ...prev, text: payload.text || 'Idle', statusKind: 'idle', streaming: false, backgroundRunning: false, approvalsWaiting: payload.approvals_waiting };
}

// Pure: SSE interim-text handling — only final delta/error text reaches the bubble.
export type StreamSnapshot = { bubble: string; thinking: string; showThinking: boolean; showTyping: boolean; workers: { index: number; status: string; task?: string }[]; receipt: string | null; error: string | null; finished: boolean; browseJobId: string | null };
export class StreamAccumulator {
  bubble = '';
  thinking = '';
  sawFinalDelta = false;
  finished = false;
  errorMsg: string | null = null;
  receipt: string | null = null;
  workers: { index: number; status: string; task?: string }[] = [];
  browseJobId: string | null = null;
  handle(evt: api.SseEvent): void {
    switch (evt.type) {
      case 'thinking':
        this.thinking += evt.text || '';
        break;
      case 'delta':
        if (!this.sawFinalDelta && this.thinking) this.thinking = '';
        this.sawFinalDelta = true;
        this.bubble += evt.text || '';
        break;
      case 'worker':
        this.workers.push({ index: evt.index, status: evt.status, task: evt.task });
        if (evt.job_id) this.browseJobId = evt.job_id;
        break;
      case 'error':
        this.thinking = '';
        this.errorMsg = evt.message;
        this.bubble = evt.message;
        this.sawFinalDelta = true;
        break;
      case 'done': {
        this.finished = true;
        const pct = evt.result.cache_hit_pct ?? 0;
        this.receipt = `${fmtMoney(evt.result.cost_usd)} · ${pct.toFixed(0)}% cached`;
        break;
      }
    }
  }
  snapshot(): StreamSnapshot {
    return {
      bubble: this.bubble,
      thinking: this.thinking,
      showThinking: this.thinking.length > 0 && !this.sawFinalDelta,
      showTyping: !this.sawFinalDelta && !this.finished && this.errorMsg == null,
      workers: [...this.workers],
      receipt: this.receipt,
      error: this.errorMsg,
      finished: this.finished,
      browseJobId: this.browseJobId,
    };
  }
  // Old fallback: stream closed with only thinking text -> show it.
  finalize(): void {
    if (!this.sawFinalDelta && this.thinking) { this.bubble = this.thinking; this.thinking = ''; }
  }
}
export function fmtMoney(n: number): string {
  const v = Number(n) || 0;
  if (v === 0) return '$0';
  if (v >= 1) return '$' + (Number.isInteger(v) ? String(v) : v.toFixed(2));
  return '$' + v.toFixed(4);
}
// Pure: chat history paging — prepend older rows and keep scroll position stable.
export function prependMessages<T>(existing: T[], older: T[], getId: (m: T) => number | undefined): T[] {
  const seen = new Set(existing.map((m) => getId(m)).filter((v) => v != null));
  return [...older.filter((m) => { const id = getId(m); return id == null || !seen.has(id); }), ...existing];
}
export function restoredScrollTop(prevHeight: number, prevTop: number, nextHeight: number): number {
  return Math.max(0, nextHeight - prevHeight + prevTop);
}
export function oldestServerId(messages: { id?: number }[]): number | null {
  const ids = messages.map((m) => m.id).filter((v): v is number => typeof v === 'number');
  if (!ids.length) return null;
  return Math.min(...ids);
}
export function fmtRunway(days: number | null | undefined): string {
  if (days == null || Number.isNaN(days)) return '—';
  if (days > 365) return '>1 year';
  if (days > 30) return '~' + Math.round(days) + ' days';
  return '~' + Math.max(0, Math.round(days)) + ' days';
}

export type Toast = { id: number; text: string };
export type StatusTab = 'activity' | 'approvals' | 'connectors' | 'memory' | 'inbox';
export type StatusFocus = 'scheduled' | 'timeline' | null;
export type DiscoverTab = 'feed' | 'ideas';
type AppState = {
  theme: Theme; drawerOpen: boolean; statusOpen: boolean; avatarPickerOpen: boolean;
  statusTab: StatusTab; statusFocus: StatusFocus;
  discoverTab: DiscoverTab; settingsSection: string;
  profile: api.AvatarProfile; chats: api.ChatMeta[]; currentChatId: number | null;
  budget: api.Budget | null; health: api.Health | null;
  status: StatusSlice; streaming: boolean; streamKind: 'thinking' | 'working';
  happyUntil: number; now: number; approvalsPending: number;
  toasts: Toast[]; err: string | null; banner: string | null;
  voiceMouth: 'talk' | 'thinking' | null;
  setTheme: (t: Theme) => void; setDrawerOpen: (open: boolean) => void;
  setStatusOpen: (open: boolean) => void; setAvatarPickerOpen: (open: boolean) => void;
  setStatusTab: (t: StatusTab) => void; setStatusFocus: (f: StatusFocus) => void;
  openStatusTab: (t: StatusTab, focus?: StatusFocus) => void;
  setDiscoverTab: (t: DiscoverTab) => void; setSettingsSection: (s: string) => void;
  setProfile: (p: api.AvatarProfile) => void; setChats: (c: api.ChatMeta[]) => void;
  setCurrentChatId: (id: number | null) => void; setBudget: (b: api.Budget) => void;
  setHealth: (h: api.Health) => void; setStatus: (s: StatusSlice) => void;
  setStreaming: (on: boolean, kind?: 'thinking' | 'working') => void;
  triggerHappy: () => void; setNow: (n: number) => void; setApprovalsPending: (n: number) => void;
  setVoiceMouth: (m: 'talk' | 'thinking' | null) => void;
  pushToast: (text: string) => void; dismissToast: (id: number) => void;
  setErr: (e: string | null) => void; setBanner: (b: string | null) => void;
  avatarState: () => AvatarState;
  refreshAll: () => Promise<void>;
};

let toastId = 0;
function loadTheme(): Theme {
  try {
    const v = localStorage.getItem('lm-theme');
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch { /* ignore */ }
  return 'auto';
}
export function applyTheme(t: Theme) {
  if (typeof document === 'undefined') return;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

export const useAppStore = create<AppState>((set, get) => ({
  theme: loadTheme(), drawerOpen: false, statusOpen: false, avatarPickerOpen: false,
  statusTab: 'activity', statusFocus: null, discoverTab: 'feed', settingsSection: 'Little Muse',
  profile: { kind: 'svg', character: 'boone', color: '#FFF3D6', name: 'Little Muse', photo: null },
  chats: [], currentChatId: null, budget: null, health: null,
  status: { text: 'Idle', statusKind: 'idle', streaming: false, backgroundRunning: false, approvalsWaiting: 0, readonly: false },
  streaming: false, streamKind: 'thinking', happyUntil: 0, now: Date.now(), approvalsPending: 0,
  toasts: [], err: null, banner: null, voiceMouth: null,
  setTheme: (t) => { try { localStorage.setItem('lm-theme', t); } catch { /* ignore */ } applyTheme(t); set({ theme: t }); },
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  setStatusOpen: (open) => set({ statusOpen: open }),
  setAvatarPickerOpen: (open) => set({ avatarPickerOpen: open }),
  setStatusTab: (t) => set({ statusTab: t }),
  setStatusFocus: (f) => set({ statusFocus: f }),
  openStatusTab: (t, focus) => set({ statusOpen: true, statusTab: t, statusFocus: focus ?? null }),
  setDiscoverTab: (t) => set({ discoverTab: t }),
  setSettingsSection: (s) => set({ settingsSection: s }),
  setProfile: (p) => set({ profile: p }),
  setChats: (c) => set({ chats: c }),
  setCurrentChatId: (id) => set({ currentChatId: id }),
  setBudget: (b) => set({ budget: b }),
  setHealth: (h) => set({ health: h }),
  setStatus: (s) => set({ status: s }),
  setStreaming: (on, kind) => set({ streaming: on, ...(kind ? { streamKind: kind } : {}), ...(on ? { now: Date.now() } : {}) }),
  triggerHappy: () => set({ happyUntil: Date.now() + 2500, now: Date.now() }),
  setNow: (n) => set({ now: n }),
  setApprovalsPending: (n) => set({ approvalsPending: n }),
  setVoiceMouth: (m) => set({ voiceMouth: m }),
  pushToast: (text) => { const id = ++toastId; set((s) => ({ toasts: [...s.toasts, { id, text }] })); setTimeout(() => get().dismissToast(id), 3600); },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setErr: (e) => set({ err: e }),
  setBanner: (b) => set({ banner: b }),
  avatarState: () => deriveAvatarState({ streaming: get().streaming, streamKind: get().streamKind, approvals: get().approvalsPending, happyUntil: get().happyUntil, now: get().now }),
  refreshAll: async () => {
    try { set({ budget: await api.getBudget() }); } catch { /* keep previous */ }
    const b = get().budget;
    if (b) {
      set({ banner: b.readonly ? 'Read-only mode — 100% of the budget is spent, so model calls are paused. Memory, reminders, and the budget page still work; chat will show the friendly refusal message.' : b.terse ? 'Terse mode — 80% of the budget is spent, so answers are short. Reset the ledger from the Budget tab to keep going.' : null });
      set({ status: applyStatusUpdate(get().status, { status: b.readonly ? 'approvals' : 'idle', text: b.readonly ? 'Read-only — budget spent' : 'Idle', streaming: false, background_running: false, approvals_waiting: get().approvalsPending }, b) });
    }
    try {
      if (!get().streaming) {
        const st = await api.getStatus();
        set({ status: applyStatusUpdate(get().status, st, get().budget ?? undefined) });
        set({ approvalsPending: st.approvals_waiting });
      }
    } catch { /* keep previous status */ }
    try {
      const inbox = await api.getInbox();
      const n = (inbox.approvals || []).filter((a) => a.status === 'pending').length;
      set({ approvalsPending: n });
    } catch { /* ignore */ }
  },
}));
