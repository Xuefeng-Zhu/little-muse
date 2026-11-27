// Typed API client — every endpoint the old app.js calls (see app.py).
export type Budget = {
  spent: number; hard_stop: number; abs_cap: number; remaining: number;
  mode: string; readonly: boolean; terse: boolean; cache_hit_pct: number;
  calls: number; projected_days: number | null; today_spent: number;
  daily_cap: number; per_turn_cap: number; provider: string; model: string;
  provider_display?: string; per_feature?: Record<string, { spent: number; calls: number }>;
  per_bucket?: Record<string, { spent: number; calls: number }>;
};
export type Health = { ok: boolean; model: string; provider: string; provider_display: string; gateway_available: boolean; mode: string };
export type AgentStatus = { status: 'running' | 'approvals' | 'idle'; text: string; streaming: boolean; background_running: boolean; approvals_waiting: number };
export type AvatarProfile = { kind: 'svg' | 'photo'; character: string; color: string; name: string; photo: string | null };
export type ChatMeta = { id: number; name: string; is_main: boolean; archived: boolean; summary?: string | null };
export type ChatMessage = { id?: number; role: string; content: string; ts: number };
export type ChatResult = { content: string; cost_usd: number; usage: Record<string, number>; cache_hit_pct: number; mode: string; readonly: boolean; intent: string; steps: number; tools_used: string[] };
export type TimelineEvent = { ts: number; kind: string; summary: string };
export type ScheduleItem = { id: number; kind: string; title: string; status: string; schedule_kind: string; next_run: number };
export type Approval = { id: number; kind: string; title: string; status: string; payload: Record<string, unknown>; note?: string };
export type EmailItem = { subject?: string; from_addr?: string; ts?: number; body?: string };
export type Connector = { name: string; enabled: boolean; key_env: string; key_present: boolean; via_gateway: boolean; gateway_base_url: string | null; connected_via: string | null; ember_only_disabled?: boolean };
export type UserSettings = { browse_enabled: boolean | null; browse_effective: boolean; browse_discovered: boolean; approval_policy: Record<string, string>; agentmail_inbox_id: string | null; agentmail_email: string | null; agentmail_display_name: string | null; voice_max_call_seconds: number; voice_auto_end: boolean; dictation_engine?: string; whisper_available?: boolean; ember_only?: boolean };
export type BrowseJob = { id: string; goal: string; status: string; current_step: string; current_url: string; last_frame: string; summary: string; error: string };
export type AgentmailSettings = { configured: boolean; inbox_id: string | null; email: string | null; display_name: string | null; inboxes: { inbox_id?: string; id?: string; email?: string; display_name?: string }[] };
export type LedgerCall = { ts_iso: string; feature: string; cost_usd: number; status: string };

let onError: (msg: string) => void = () => {};
export function setApiErrorHandler(fn: (msg: string) => void) { onError = fn; }

export async function apiText(path: string, opts?: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await fetch(path, opts ?? {}); } catch (e) { onError('Network error: ' + String(e)); throw e; }
  return res;
}
export async function api<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await apiText(path, opts);
  let data: unknown;
  try { data = await res.json(); } catch { onError('Unexpected response from the server.'); throw new Error('Unexpected response'); }
  const d = data as T & { error?: string };
  if (d && typeof d === 'object' && 'error' in d && d.error && !res.ok) onError(String(d.error));
  return d;
}
export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
}
export function put<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
}

// -- core --
export const getBudget = () => api<Budget>('/api/budget');
export const getHealth = () => api<Health>('/api/health');
export const getStatus = () => api<AgentStatus>('/api/status');
export const postChat = (message: string, image?: string | null, context?: string | null) => post<ChatResult>('/api/chat', { message, image: image ?? null, context: context ?? null });
export const extractDocument = (name: string, data: string) => post<{ name: string; text: string; error?: string }>('/api/chat/attachments/document', { name, data });
export async function transcribeAudio(file: File): Promise<{ text: string; error?: string; available?: boolean }> {
  const form = new FormData(); form.append('file', file);
  return api<{ text: string; error?: string; available?: boolean }>('/api/dictation/transcribe', { method: 'POST', body: form });
}
export const getDictationStatus = () => api<{ whisper_available: boolean }>('/api/dictation/status');
// -- chats --
export const listChats = () => api<{ chats: ChatMeta[] }>('/api/chats');
export const createChat = (name: string) => post<ChatMeta>('/api/chats', { name });
export const getChat = (id: number) => api<{ chat: ChatMeta; messages: ChatMessage[]; has_more?: boolean }>(`/api/chats/${id}`);
export const getEarlierMessages = (id: number, before: number, limit = 30) => api<{ messages: ChatMessage[]; has_more?: boolean }>(`/api/chats/${id}/messages?before=${before}&limit=${limit}`);
export const renameChat = (id: number, name: string) => post<ChatMeta>(`/api/chats/${id}/rename`, { name });
export const archiveChat = (id: number) => post<ChatMeta>(`/api/chats/${id}/archive`);
export const unarchiveChat = (id: number) => post<ChatMeta>(`/api/chats/${id}/unarchive`);
export const postChatMessage = (id: number, message: string, image?: string | null, context?: string | null) => post<ChatResult>(`/api/chats/${id}/messages`, { message, image: image ?? null, context: context ?? null });
// -- profile / avatar --
export const getAvatarProfile = () => api<AvatarProfile>('/api/profile/avatar');
export const updateAvatar = (body: Partial<AvatarProfile>) => put<AvatarProfile>('/api/profile/avatar', body);
export async function uploadAvatarPhoto(file: File): Promise<AvatarProfile> {
  const form = new FormData(); form.append('file', file);
  return api<AvatarProfile>('/api/profile/avatar/photo', { method: 'POST', body: form });
}
// -- schedule / reminders --
export const listSchedule = () => api<{ items: ScheduleItem[] }>('/api/schedule');
export const createSchedule = (body: Record<string, unknown>) => post<ScheduleItem>('/api/schedule', body);
export const cancelSchedule = (id: number) => post<ScheduleItem>(`/api/schedule/${id}/cancel`);
export const tickSchedule = () => post<{ deliveries: unknown[] }>('/api/schedule/tick');
export const listReminders = () => api<{ reminders: ScheduleItem[]; deliveries: unknown[] }>('/api/reminders');
// -- inbox / approvals --
export const getInbox = () => api<{ emails: EmailItem[]; outbox: unknown[]; approvals: Approval[] }>('/api/inbox');
export const listApprovals = (status?: string) => api<{ approvals: Approval[] }>(status ? `/api/approvals?status=${status}` : '/api/approvals');
export const proposeApproval = (kind: string, title: string, payload: Record<string, unknown>) => post<Approval>('/api/approvals', { kind, title, payload });
export const editApproval = (id: number, payload: Record<string, unknown>) => post<Approval>(`/api/approvals/${id}/edit`, { payload });
export const approveApproval = (id: number) => post<{ approval: Approval; receipt: string }>(`/api/approvals/${id}/approve`);
export const declineApproval = (id: number) => post<Approval>(`/api/approvals/${id}/decline`);
// -- timeline --
export const getTimeline = (limit = 100) => api<{ events: TimelineEvent[]; checkpoint: { id: number; label: string; ts: number } | null }>(`/api/timeline?limit=${limit}`);
export const makeCheckpoint = () => post<{ id: number; label: string; ts: number }>('/api/timeline/checkpoint');
export const undoTimeline = () => post<{ restored: { id: number; label: string }; error?: string }>('/api/timeline/undo');
// -- memory --
export const listMemoryFiles = () => api<{ files: string[] }>('/api/memory/files');
export const getMemoryFile = (path: string) => api<{ path: string; content: string }>(`/api/memory/file?path=${encodeURIComponent(path)}`);
export const searchMemory = (q: string) => api<{ q: string; results: { path: string; snippet: string }[] }>(`/api/memory/search?q=${encodeURIComponent(q)}`);
export const writeMemory = (path: string, content: string) => post<{ path: string; bytes: number }>('/api/memory/write', { path, content });
export const rememberFact = (fact: string) => post<{ path: string }>('/api/memory/remember', { fact });
// -- skills --
export const listSkills = () => api<{ skills: { name: string; description: string; triggers: string[] }[] }>('/api/skills');
export const getSkill = (name: string) => api<{ name: string; description: string; triggers: string[]; body: string }>(`/api/skills/${encodeURIComponent(name)}`);
export const saveSkill = (content: string) => post<{ name: string; error?: string }>('/api/skills', { content });
export const deleteSkill = (name: string) => api<{ ok: boolean }>(`/api/skills/${encodeURIComponent(name)}`, { method: 'DELETE' });
// -- artifacts --
export const listArtifacts = () => api<{ artifacts: { id: number; title: string; kind: string; public: boolean; created_at: number }[] }>('/api/artifacts');
export const createArtifact = (title: string, kind: string, prompt: string) => post<{ id: number; title: string; kind: string }>('/api/artifacts', { title, kind, prompt });
export const getArtifactPreview = (id: number) => api<Record<string, unknown>>(`/api/artifacts/${id}/preview`);
export const shareArtifact = (id: number, isPublic: boolean) => post<{ shared: boolean; approval?: Approval; error?: string }>(`/api/artifacts/${id}/share`, { public: isPublic });
// -- files --
export const listFiles = () => api<{ files: { name: string; chunks: number; size: number }[] }>('/api/files');
export async function uploadFile(file: File): Promise<{ name: string; error?: string }> {
  const form = new FormData(); form.append('file', file);
  return api<{ name: string; error?: string }>('/api/files', { method: 'POST', body: form });
}
export const searchFiles = (q: string) => api<{ q: string; results: { citation: string; snippet: string }[] }>(`/api/files/search?q=${encodeURIComponent(q)}`);
// -- connectors --
export const listConnectors = () => api<{ connectors: Connector[]; gateway: Record<string, string> }>('/api/connectors');
export const refreshConnectors = () => post<{ connectors: Connector[]; gateway: Record<string, string> }>('/api/connectors/refresh');
export const pineconeStatus = () => api<Record<string, unknown>>('/api/pinecone');
export const pineconeCreateIndex = () => post<Record<string, unknown>>('/api/pinecone/create-index');
export const boxList = () => api<Record<string, unknown>>('/api/box/files');
export const boxUploadArtifact = (id: number) => post<Record<string, unknown>>(`/api/box/upload-artifact/${id}`);
export const agentmailInboxes = () => api<Record<string, unknown>>('/api/agentmail/inboxes');
export const browserbaseSession = () => api<Record<string, unknown>>('/api/browserbase/session');
export const browserbaseFetch = (url: string) => post<Record<string, unknown>>('/api/browserbase/fetch', { payload: { url } });
export const vocalStatus = () => api<Record<string, unknown>>('/api/vocal/status');
// -- real-time voice mode (Vocal Bridge: STT/TTS/turn-taking only) --
export type VoiceTurnResult = { text: string; cost_usd: number; readonly?: boolean; mode?: string; error?: string };
export type VoiceCallSummary = { durationSec: number; costUsd: number; captions: { role: string; text: string }[] };
export type VoiceCallRecord = { id: number; chat_id: number; started_at: number; duration_sec: number; cost_usd: number; captions: { role: string; text: string }[] };
export const getVoiceToken = (participant_name: string) => api<Record<string, unknown> & { error?: string }>('/api/voice/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ participant_name }) });
export const postVoiceTurn = (chat_id: number, text: string) => post<VoiceTurnResult>('/api/voice/turn', { chat_id, text });
export const listVoiceCalls = (chat_id: number) => api<{ calls: VoiceCallRecord[] }>(`/api/voice/calls?chat_id=${chat_id}`);
export const recordVoiceCall = (chat_id: number, started_at: number, duration_sec: number, cost_usd: number, captions: { role: string; text: string }[]) => post<VoiceCallRecord>('/api/voice/calls', { chat_id, started_at, duration_sec, cost_usd, captions });
export const vocalCallToken = () => post<Record<string, unknown>>('/api/vocal/call-token');
// -- home / feed / ideas / goals / consolidation --
export const getHome = () => api<Record<string, unknown>>('/api/home');
export const listFeed = () => api<{ items: { id?: number; title: string; source: string; body: string }[] }>('/api/feed');
export const generateFeed = () => post<{ items: unknown[] }>('/api/feed/generate');
export const listIdeas = () => api<{ ideas: { id: number; title: string; body: string; kind: string; status: string }[] }>('/api/ideas');
export const createIdea = (title: string, body: string, kind: string) => post<{ id: number; error?: string }>('/api/ideas', { title, body, kind, payload: { title } });
export const acceptIdea = (id: number) => post<Record<string, unknown>>(`/api/ideas/${id}/accept`);
export const dismissIdea = (id: number) => post<Record<string, unknown>>(`/api/ideas/${id}/dismiss`);
export const listGoals = () => api<{ goals: { id: number; title: string; description: string; progress: number; status: string; milestones: { id: number; title: string; done: boolean }[] }[] }>('/api/goals');
export const createGoal = (title: string, description: string) => post<{ id: number; error?: string }>('/api/goals', { title, description, progress: 0 });
export const deleteGoal = (id: number) => api<{ deleted: boolean }>(`/api/goals/${id}`, { method: 'DELETE' });
export const setGoalProgress = (id: number, progress: number) => post<Record<string, unknown>>(`/api/goals/${id}/progress`, { progress });
export const addMilestone = (id: number, title: string) => post<Record<string, unknown>>(`/api/goals/${id}/milestones`, { title });
export const milestoneDone = (gid: number, mid: number) => post<Record<string, unknown>>(`/api/goals/${gid}/milestones/${mid}/done`);
export const milestoneReopen = (gid: number, mid: number) => post<Record<string, unknown>>(`/api/goals/${gid}/milestones/${mid}/reopen`);
export const runConsolidation = () => post<{ approval_ids: number[]; error?: string }>('/api/memory/consolidation/run');
// -- budget / ledger --
export const getLedger = (limit = 50) => api<{ calls: LedgerCall[] }>(`/api/ledger?limit=${limit}`);
export const resetBudget = () => post<{ ok: boolean }>('/api/budget/reset');
// -- user settings / browse / agentmail --
export const getUserSettings = () => api<UserSettings>('/api/user-settings');
export const putUserSettings = (body: { browse_enabled?: boolean | null; approval_policy?: Record<string, string>; voice_max_call_seconds?: number; voice_auto_end?: boolean; dictation_engine?: string }) => put<UserSettings>('/api/user-settings', body);
export const browseStart = (goal: string, start_url?: string | null) => post<{ job_id: string; status: string }>('/api/browse/start', { goal, start_url: start_url ?? null });
export const browseGet = (jobId: string) => api<BrowseJob>(`/api/browse/${jobId}`);
export const agentmailSettings = () => api<AgentmailSettings>('/api/agentmail/settings');
export const agentmailCreate = () => post<Record<string, unknown>>('/api/agentmail/inbox/create');
export const agentmailUse = (inbox_id: string) => post<Record<string, unknown>>('/api/agentmail/inbox/use', { inbox_id });
export const agentmailPoll = () => post<{ added: number }>('/api/agentmail/poll');

export type BrowseEvent =
  | { type: 'frame'; data: string; url?: string }
  | { type: 'step'; text: string; url?: string }
  | { type: 'done'; summary: string; url?: string; frame?: string }
  | { type: 'error'; message: string }
  | { type: string; [k: string]: unknown };

export function browseStream(jobId: string, onEvent: (evt: BrowseEvent) => void, signal?: AbortSignal): void {
  const src = new EventSource(`/api/browse/${jobId}/stream`);
  src.onmessage = (ev) => {
    try { onEvent(JSON.parse(ev.data) as BrowseEvent); } catch { /* ignore malformed */ }
  };
  src.onerror = () => { /* keep open until done; caller closes */ };
  signal?.addEventListener('abort', () => src.close());
}

// -- SSE streaming for chat --
export type SseEvent =
  | { type: 'thinking'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'worker'; index: number; status: string; task?: string; text?: string; job_id?: string; goal?: string; url?: string }
  | { type: 'error'; message: string; readonly?: boolean }
  | { type: 'done'; result: ChatResult };

export async function streamChat(
  chatId: number, message: string, image: string | null,
  onEvent: (evt: SseEvent) => void, signal?: AbortSignal, context?: string | null,
): Promise<void> {
  const res = await fetch(`/api/chats/${chatId}/stream`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, image: image ?? null, context: context ?? null }), signal,
  });
  if (!res.body) throw new Error('No response body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 2);
        if (!line.startsWith('data:')) continue;
        try { onEvent(JSON.parse(line.slice(5)) as SseEvent); } catch { /* ignore malformed */ }
      }
    }
    if (buf.trim() && buf.trim().startsWith('data:')) {
      try { onEvent(JSON.parse(buf.trim().slice(5)) as SseEvent); } catch { /* ignore */ }
    }
  } finally {
    try { reader.cancel(); } catch { /* noop */ }
    try { reader.releaseLock(); } catch { /* noop */ }
  }
}
