import React from 'react';
import { useAppStore, StreamAccumulator, prependMessages, restoredScrollTop, oldestServerId } from '../store/store';
import * as api from '../api';
import { Md, timeOf } from '../utils/md';
import { Avatar } from '../avatar/Avatar';
import { LiveBrowserCard } from '../components/LiveBrowserCard';
import { VoiceSheet, fmtDuration, type VoiceSummary } from '../voice/VoiceSheet';
import { IconButton, IconCopy, IconThumbUp, IconThumbDown, IconRetry, IconEdit, IconExternal, IconFile, IconMic, IconPhone, IconClose } from '../components/icons';

const SUGGESTIONS = ['What should we cook this week?', 'Remind me about daycare pickup', "Plan Mia's birthday"];

type Msg = { id: string; who: 'user' | 'bot'; text: string; receipt: string | null; ts: number; isLive?: boolean };
type Worker = { index: number; status: string; task?: string };

function timeSep(ts: number, prev: number | null): string | null {
  if (prev != null && ts - prev > 300) return timeOf(ts);
  return null;
}

/* "Source: <url>" lines become compact link chips (favicon/domain + open). */
function extractSources(text: string): { clean: string; sources: string[] } {
  const sources: string[] = [];
  const clean = text
    .split('\n')
    .filter((line) => {
      const m = line.match(/^\s*Source\s*:\s*(https?:\/\/\S+)\s*$/i);
      if (m && m[1]) { sources.push(m[1].replace(/[.,;:'"]+$/, '')); return false; }
      return true;
    })
    .join('\n')
    .trimEnd();
  return { clean, sources };
}

function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function SourceChips({ urls }: { urls: string[] }) {
  return (
    <>
      {urls.map((url, i) => (
        <a key={i} className="source-chip" href={url} target="_blank" rel="noopener noreferrer" title={url}>
          <img src={`https://${domainOf(url)}/favicon.ico`} alt="" width={16} height={16} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          <span className="source-domain">{domainOf(url)}</span>
          <IconExternal size={14} />
        </a>
      ))}
    </>
  );
}

function loadMsgVotes(): Record<string, 'up' | 'down' | null> {
  try { return JSON.parse(localStorage.getItem('lm-msg-votes') || '{}'); } catch { return {}; }
}
function saveMsgVotes(v: Record<string, 'up' | 'down' | null>) {
  try { localStorage.setItem('lm-msg-votes', JSON.stringify(v)); } catch { /* ignore */ }
}

export function ChatScreen() {
  const profile = useAppStore((s) => s.profile);
  const currentChatId = useAppStore((s) => s.currentChatId);
  const setCurrentChatId = useAppStore((s) => s.setCurrentChatId);
  const setStreaming = useAppStore((s) => s.setStreaming);
  const triggerHappy = useAppStore((s) => s.triggerHappy);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const pushToast = useAppStore((s) => s.pushToast);
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [emberOnly, setEmberOnly] = React.useState(false);
  const [loadingEarlier, setLoadingEarlier] = React.useState(false);
  const prevScrollTopRef = React.useRef(0);
  const hasMoreRef = React.useRef(false);
  const loadingEarlierRef = React.useRef(false);
  const suppressScrollRef = React.useRef(false);
  const pendingRestoreRef = React.useRef<{ height: number; top: number } | null>(null);
  const [workers, setWorkers] = React.useState<Worker[]>([]);
  const [thinking, setThinking] = React.useState('');
  const [showThinking, setShowThinking] = React.useState(false);
  const [showTyping, setShowTyping] = React.useState(false);
  const [streamBubble, setStreamBubble] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [summary, setSummary] = React.useState<string | null>(null);
  const [approvals, setApprovals] = React.useState<api.Approval[]>([]);
  const [input, setInput] = React.useState(() => {
    try {
      const v = sessionStorage.getItem('lm-discuss');
      if (v) sessionStorage.removeItem('lm-discuss');
      return v ?? '';
    } catch { return ''; }
  });
  const [pendingImage, setPendingImage] = React.useState<string | null>(null);
  const [pendingName, setPendingName] = React.useState('');
  const [pendingDoc, setPendingDoc] = React.useState<{ name: string; text: string } | null>(null);
  const [pendingAudio, setPendingAudio] = React.useState<{ name: string; text: string } | null>(null);
  const [dictationEngine, setDictationEngine] = React.useState('auto');
  const [whisperAvailable, setWhisperAvailable] = React.useState(false);
  const recorderRef = React.useRef<{ stop: () => void; start: () => void } | null>(null);
  const spaceHeldRef = React.useRef(false);
  const [sending, setSending] = React.useState(false);
  const [msgVotes, setMsgVotes] = React.useState(() => loadMsgVotes());
  const [listening, setListening] = React.useState(false);
  const [browseJobId, setBrowseJobId] = React.useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = React.useState(false);
  const [voiceCalls, setVoiceCalls] = React.useState<api.VoiceCallRecord[]>([]);
  const health = useAppStore((s) => s.health);
  const isMock = health?.provider === 'mock';
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const scroll = React.useCallback(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, []);

  const loadMessages = React.useCallback(async (id: number) => {
    setLoading(true);
    try {
      const d = await api.getChat(id);
      serverIdsRef.current = (d.messages || []).map((m) => m.id);
      setMessages((d.messages || []).map((m, i) => ({ id: m.id != null ? `s${m.id}` : `h${i}`, who: m.role === 'user' ? 'user' : 'bot', text: m.content, receipt: null, ts: m.ts })));
      const hm = !!d.has_more;
      hasMoreRef.current = hm;
      setSummary(d.chat?.summary ?? null);
    } finally { setLoading(false); }
  }, []);

  const serverIdsRef = React.useRef<(number | undefined)[]>([]);
  const loadOlder = React.useCallback(async () => {
    const id = useAppStore.getState().currentChatId;
    if (id == null || !hasMoreRef.current || loadingEarlierRef.current) return;
    const before = oldestServerId(serverIdsRef.current.map((s) => ({ id: s })));
    if (before == null) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    loadingEarlierRef.current = true; setLoadingEarlier(true);
    try {
      const d = await api.getEarlierMessages(id, before, 30);
      const older = d.messages || [];
      if (!older.length) { hasMoreRef.current = false; return; }
      pendingRestoreRef.current = { height: prevHeight, top: prevTop };
      suppressScrollRef.current = true;
      serverIdsRef.current = [...older.map((m) => m.id), ...serverIdsRef.current];
      setMessages((prev) => prependMessages(prev, older.map((m, i) => ({ id: m.id != null ? `s${m.id}` : `o${i}`, who: m.role === 'user' ? 'user' as const : 'bot' as const, text: m.content, receipt: null, ts: m.ts })), (m) => { const n = Number(String(m.id).slice(1)); return String(m.id).startsWith('s') && !Number.isNaN(n) ? n : undefined; }));
      const hm = !!d.has_more;
      hasMoreRef.current = hm;
    } catch { /* keep cursor; user can retry by scrolling again */ }
    finally { loadingEarlierRef.current = false; setLoadingEarlier(false); }
  }, []);

  const loadApprovals = React.useCallback(async () => {
    try { const d = await api.getInbox(); setApprovals((d.approvals || []).filter((a) => a.status === 'pending')); } catch { /* ignore */ }
  }, []);

  const loadVoiceCalls = React.useCallback(async (id: number) => {
    try {
      const d = await api.listVoiceCalls(id);
      setVoiceCalls(d.calls || []);
    } catch { setVoiceCalls([]); }
  }, []);

  React.useEffect(() => { if (currentChatId != null) void loadMessages(currentChatId); else setMessages([]); void loadApprovals(); }, [currentChatId, loadMessages, loadApprovals]);

  React.useEffect(() => { if (currentChatId != null) void loadVoiceCalls(currentChatId); else setVoiceCalls([]); }, [currentChatId, loadVoiceCalls]);
  React.useEffect(() => {
    void api.getUserSettings().then((u) => { setDictationEngine(u.dictation_engine || 'auto'); setEmberOnly(!!u.ember_only); }).catch(() => undefined);
    void api.getDictationStatus().then((d) => setWhisperAvailable(!!d.whisper_available)).catch(() => undefined);
  }, []);

  const openVoice = async () => {
    if (currentChatId == null) {
      try {
        const c = await api.createChat('Untitled chat');
        setCurrentChatId(c.id);
      } catch { return; }
    }
    setVoiceOpen(true);
  };

  const onVoiceFinished = (_summary: VoiceSummary) => {
    const id = useAppStore.getState().currentChatId;
    if (id != null) void loadVoiceCalls(id);
  };

  React.useEffect(() => {
    const el = scrollRef.current;
    if (pendingRestoreRef.current && el) {
      const r = pendingRestoreRef.current; pendingRestoreRef.current = null;
      el.scrollTop = restoredScrollTop(r.height, r.top, el.scrollHeight);
      suppressScrollRef.current = false;
      return;
    }
    if (suppressScrollRef.current) { suppressScrollRef.current = false; return; }
    scroll();
  }, [messages, streamBubble, thinking, workers, scroll]);

  const send = async (preset?: string) => {
    const message = (preset ?? input).trim();
    if ((!message && !pendingImage && !pendingDoc && !pendingAudio) || sending) return;
    if (currentChatId == null) { try { const c = await api.createChat('Untitled chat'); setCurrentChatId(c.id); } catch { setMessages((m) => [...m, { id: `e${Date.now()}`, who: 'bot', text: 'Create a chat first.', receipt: null, ts: Date.now() / 1000 }]); return; } }
    const chatId = useAppStore.getState().currentChatId ?? currentChatId;
    if (chatId == null) return;
    if (preset == null) setInput('');
    setSending(true);
    setStreaming(true, 'thinking');
    const docText = pendingDoc?.text ?? null;
    const chip = (pendingImage ? ' + image' : '') + (pendingDoc ? ` + ${pendingDoc.name}` : '') + (pendingAudio ? ` + ${pendingAudio.name}` : '');
    setMessages((m) => [...m, { id: `u${Date.now()}`, who: 'user', text: message + chip, receipt: null, ts: Date.now() / 1000 }]);
    setWorkers([]); setThinking(''); setReceipt(null); setStreamBubble('');
    setBrowseJobId(null);
    setShowTyping(true); setShowThinking(false);
    const image = pendingImage;
    setPendingImage(null); setPendingName(''); setPendingDoc(null); setPendingAudio(null);
    const acc = new StreamAccumulator();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.streamChat(chatId, message, image, (evt) => {
        if (evt.type === 'thinking') { setStreaming(true, 'thinking'); acc.handle(evt); const s = acc.snapshot(); setThinking(s.thinking); setShowThinking(s.showThinking); setShowTyping(s.showTyping); }
        else if (evt.type === 'delta') { acc.handle(evt); const s = acc.snapshot(); setStreamBubble(s.bubble); setShowThinking(false); setThinking(''); setShowTyping(false); }
        else if (evt.type === 'worker') { setStreaming(true, 'working'); acc.handle(evt); const s = acc.snapshot(); setWorkers(s.workers); if (s.browseJobId) setBrowseJobId(s.browseJobId); }
        else if (evt.type === 'error') { acc.handle(evt); const s = acc.snapshot(); setStreamBubble(s.bubble); setShowTyping(false); }
        else if (evt.type === 'done') { acc.handle(evt); triggerHappy(); const s = acc.snapshot(); setReceipt(s.receipt); if (s.browseJobId) setBrowseJobId(s.browseJobId); }
      }, controller.signal, docText);
      acc.finalize();
      const snap = acc.snapshot();
      if (snap.receipt) setReceipt(snap.receipt);
      setMessages((m) => [...m, { id: `b${Date.now()}`, who: 'bot', text: snap.bubble || '', receipt: snap.receipt, ts: Date.now() / 1000 }]);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError') && !(e instanceof Error && e.name === 'AbortError')) {
        setMessages((m) => [...m, { id: `b${Date.now()}`, who: 'bot', text: `Network error: ${String(e)}`, receipt: null, ts: Date.now() / 1000 }]);
      }
    } finally {
      setSending(false); setStreaming(false); setStreamBubble(null); setShowTyping(false); setShowThinking(false); setThinking('');
      void refreshAll();
      setTimeout(() => void refreshAll(), 400);
      setTimeout(() => void refreshAll(), 900);
      void loadApprovals();
    }
  };

  const DOCUMENT_EXT = /\.(pdf|docx|xlsx|csv|txt|md)$/i;
  const AUDIO_EXT = /\.(m4a|mp3|wav|webm)$/i;

  const attach = (f: File | undefined) => {
    if (!f) return;
    const isAudio = AUDIO_EXT.test(f.name) || f.type.startsWith('audio/');
    const isDoc = DOCUMENT_EXT.test(f.name);
    const isImage = f.type.startsWith('image/');
    if (isAudio) {
      void api.transcribeAudio(f).then((r) => {
        if (r.error || !r.text) { pushToast(r.error || 'Could not transcribe that audio.'); return; }
        setInput(r.text);
        setPendingAudio({ name: f.name, text: r.text });
        pushToast('Audio transcribed.');
      });
      return;
    }
    if (isDoc) {
      const r = new FileReader();
      r.onload = () => {
        void api.extractDocument(f.name, String(r.result)).then((res) => {
          if (res.error || !res.text) { pushToast(res.error || 'Could not read that file.'); return; }
          setPendingDoc({ name: f.name, text: res.text });
          pushToast(`Attached ${f.name}.`);
        });
      };
      r.readAsDataURL(f);
      return;
    }
    if (isImage) {
      const r = new FileReader();
      r.onload = () => { setPendingImage(String(r.result)); setPendingName(f.name); };
      r.readAsDataURL(f);
      return;
    }
    pushToast('That file type is not supported. Use an image, document, or audio file.');
  };

  const useWhisper = dictationEngine === 'whisper' || (dictationEngine === 'auto' && whisperAvailable);
  const DICTATION_MAX_SEC = 60;

  const startWhisperDictation = async () => {
    if (listening) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm'].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const timer = window.setTimeout(() => { try { rec.stop(); } catch { /* noop */ } }, DICTATION_MAX_SEC * 1000);
      rec.onstop = () => {
        window.clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        setListening(false);
        recorderRef.current = null;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const file = new File([blob], 'dictation.webm', { type: blob.type || 'audio/webm' });
        void api.transcribeAudio(file).then((r) => {
          if (r.error || !r.text) { pushToast(r.error || 'Could not transcribe dictation.'); return; }
          setInput((prev) => (prev ? prev + ' ' : '') + r.text);
        });
      };
      recorderRef.current = { start: () => rec.start(), stop: () => { try { rec.stop(); } catch { /* noop */ } } };
      setListening(true);
      rec.start();
    } catch {
      pushToast('Microphone access was denied.');
      setListening(false);
    }
  };

  const stopDictation = () => {
    recorderRef.current?.stop();
    setListening(false);
  };

  // Hold-to-talk on desktop: Space in an empty composer starts Whisper dictation.
  React.useEffect(() => {
    const inputEl = document.getElementById('chat-input') as HTMLInputElement | null;
    if (!inputEl) return;
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || spaceHeldRef.current) return;
      if (document.activeElement !== inputEl || inputEl.value.trim()) return;
      if (!useWhisper || emberOnly) return;
      e.preventDefault();
      spaceHeldRef.current = true;
      void startWhisperDictation();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceHeldRef.current) return;
      spaceHeldRef.current = false;
      stopDictation();
    };
    inputEl.addEventListener('keydown', down);
    inputEl.addEventListener('keyup', up);
    return () => { inputEl.removeEventListener('keydown', down); inputEl.removeEventListener('keyup', up); };
  });

  const toggleMic = () => {
    if (listening) { stopDictation(); return; }
    if (useWhisper) { void startWhisperDictation(); return; }
    const SR = (window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SR) { window.alert('Voice dictation is not supported in this browser — type instead.'); return; }
    const Ctor = SR as new () => { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };
    const rec = new Ctor();
    rec.lang = 'en-US'; rec.continuous = false; rec.interimResults = false;
    rec.onresult = (event) => setInput(String(event.results[0]?.[0]?.transcript ?? ''));
    rec.onend = () => setListening(false);
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const setStatusOpen = useAppStore((s) => s.setStatusOpen);
  const [showScrollBtn, setShowScrollBtn] = React.useState(false);
  const onScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
    const prev = prevScrollTopRef.current;
    prevScrollTopRef.current = el.scrollTop;
    if (prev > 40 && el.scrollTop < 40 && hasMoreRef.current && !loadingEarlierRef.current) void loadOlder();
  }, [loadOlder]);
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [onScroll]);

  const copyText = (text: string) => {
    try { void navigator.clipboard?.writeText(text); } catch { /* clipboard unavailable */ }
    pushToast('Copied');
  };
  const toggleVote = (id: string, kind: 'up' | 'down') => {
    setMsgVotes((prev) => {
      const next = { ...prev };
      next[id] = next[id] === kind ? null : kind;
      saveMsgVotes(next);
      return next;
    });
  };
  const retry = (msgId: string) => {
    const idx = messages.findIndex((x) => x.id === msgId);
    if (idx < 0) return;
    for (let i = idx - 1; i >= 0; i--) {
      const prev = messages[i];
      if (prev && prev.who === 'user') { void send(prev.text); return; }
    }
    pushToast('Nothing to retry.');
  };
  const editMessage = (msgId: string) => {
    const idx = messages.findIndex((x) => x.id === msgId);
    if (idx < 0) return;
    const target = messages[idx];
    if (!target) return;
    setMessages((prev) => prev.slice(0, idx));
    setInput(target.text);
    window.setTimeout(() => document.getElementById('chat-input')?.focus(), 0);
  };

  let prevTs: number | null = null;
  let prevWho: string | null = null;
  const items: React.ReactNode[] = [];
  messages.forEach((m) => {
    const sep = timeSep(m.ts, prevTs);
    if (sep) items.push(<div key={`t${m.id}`} className="chat-time">{sep}</div>);
    prevTs = m.ts;
    const same = prevWho === m.who && !sep;
    const style = same ? { marginBottom: 2 } : undefined;
    prevWho = m.who;
    if (m.who === 'user') {
      items.push(
        <div key={m.id} className="msg-wrap msg-wrap-user" style={style} data-testid="msg-row">
          <div className="msg user">{m.text}</div>
          <div className="msg-actions" data-testid="msg-actions">
            <IconButton label="Copy message" testId="msg-copy" onClick={() => copyText(m.text)}><IconCopy size={18} /></IconButton>
            <IconButton label="Edit message" testId="msg-edit" onClick={() => editMessage(m.id)}><IconEdit size={18} /></IconButton>
          </div>
        </div>,
      );
    } else {
      const { clean, sources } = extractSources(m.text);
      items.push(
        <div key={m.id} className="msg-wrap msg-wrap-bot" style={m.receipt ? undefined : style} data-testid="msg-row">
          <div className="msg bot"><Md text={clean} /></div>
          {sources.length > 0 && <div className="source-chips" data-testid="source-chips"><SourceChips urls={sources} /></div>}
          <div className="msg-actions" data-testid="msg-actions">
            <IconButton label="Copy message" testId="msg-copy" onClick={() => copyText(m.text)}><IconCopy size={18} /></IconButton>
            <IconButton label="Good response" testId="msg-good" pressed={msgVotes[m.id] === 'up'} onClick={() => toggleVote(m.id, 'up')}><IconThumbUp size={18} /></IconButton>
            <IconButton label="Bad response" testId="msg-bad" pressed={msgVotes[m.id] === 'down'} onClick={() => toggleVote(m.id, 'down')}><IconThumbDown size={18} /></IconButton>
            <IconButton label="Retry" testId="msg-retry" onClick={() => retry(m.id)}><IconRetry size={18} /></IconButton>
          </div>
          {m.receipt && <div className="receipt">{m.receipt}</div>}
        </div>,
      );
    }
  });

  const showWelcome = !loading && messages.length === 0 && streamBubble == null && approvals.length === 0;
  const showApprovalsOnly = !loading && messages.length === 0 && streamBubble == null && approvals.length > 0;
  return (
    <section className="chat-tab" aria-label="Chat" data-testid="chat-screen">
      {!showWelcome && <h1 className="visually-hidden">Chat</h1>}
      <header className="chat-head" data-testid="chat-header">
        <h1>Chat</h1>
        <span className="chat-head-sub">Ask, remind, plan</span>
        <span className="chat-head-spacer" />
        {!emberOnly && <button className="icon-btn icon-btn-sm" data-testid="chat-talk" aria-label="Talk" title="Talk" onClick={() => void openVoice()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h2m3-6v12m3-15v18m3-15v12m3-9v6" /></svg></button>}
        <button className="icon-btn icon-btn-sm chat-rail-toggle" aria-haspopup="dialog" aria-label="Open status" title="Open status" onClick={() => setStatusOpen(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
        </button>
      </header>
      <div className="chat-layout" data-testid="chat-layout">
      <div className="chat-wrap" data-testid="chat-wrap">
        <div className="chat-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label="Chat messages scroll region" /* eslint-disable-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable requires it */>
          <div className="chat-log" role="log" aria-label="Chat messages" aria-live="polite" aria-relevant="additions">
            {loading && <div className="small"><span className="spinner" /> Loading…</div>}
            {summary && <div className="small">Earlier turns summarized: {summary}</div>}
            {loadingEarlier && <div className="small" data-testid="loading-earlier">Loading earlier messages…</div>}
            {items}
            {voiceCalls.map((call) => <VoiceCallCard key={call.id} call={call} />)}
            {workers.map((w, i) => <div key={i} className="worker-chip">Worker {w.index}: {w.status}{w.task ? ` — ${w.task}` : ''}</div>)}
            {browseJobId && <LiveBrowserCard jobId={browseJobId} onStop={() => abortRef.current?.abort()} />}
            {approvals.map((a) => (
              <div key={a.id} className="approval-card">
                <strong>#{a.id} {a.kind}: {a.title}</strong> <span className="pill">{a.status}</span>
                <pre>{JSON.stringify(a.payload, null, 2)}</pre>
                <div className="actions">
                  <button className="go" onClick={() => void api.approveApproval(a.id).then(() => { triggerHappy(); pushToast('Approved'); void loadApprovals(); void refreshAll(); })}>Accept</button>
                  <button className="secondary" onClick={() => void api.declineApproval(a.id).then(() => { void loadApprovals(); void refreshAll(); })}>Decline</button>
                  <button className="secondary" onClick={() => { const raw = window.prompt('Payload JSON:', JSON.stringify(a.payload)); if (!raw) return; try { const parsed = JSON.parse(raw) as Record<string, unknown>; void api.editApproval(a.id, parsed).then(() => void loadApprovals()); } catch { window.alert('Invalid JSON'); } }}>Edit</button>
                </div>
              </div>
            ))}
            {showThinking && thinking && <div className="thinking-line">{thinking}</div>}
            {streamBubble != null && (
              <>
                <div className="msg bot">{streamBubble ? <Md text={streamBubble} /> : <span className="typing-dots" aria-hidden="true"><span /><span /><span /></span>}</div>
                {receipt && <div className="receipt">{receipt}</div>}
              </>
            )}
            {showTyping && streamBubble == null && <div className="msg bot"><span className="typing-dots" aria-hidden="true"><span /><span /><span /></span></div>}
            {showWelcome && (
              <div className="welcome" data-testid="chat-welcome">
                <span className="welcome-avatar" data-testid="welcome-avatar"><Avatar size="lg" /></span>
                <h1>{`Hi, I'm ${profile.name}`}</h1>
                <p className="welcome-sub">Your household sidekick — ask about Mia, daycare, meals, or anything at home.</p>
                <div className="suggest-chips">
                  {SUGGESTIONS.map((s) => <button key={s} className="suggest-chip" type="button" onClick={() => void send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {showApprovalsOnly && (
              <div className="welcome"><span className="welcome-avatar"><Avatar size="lg" /></span><p className="welcome-sub">Review approvals below, or start chatting.</p></div>
            )}
          </div>
        </div>
        <footer className="chat-footer">
          {showScrollBtn && <button className="scroll-bottom" aria-label="Scroll to bottom" title="Scroll to bottom" onClick={scroll}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>}
          {pendingName && <div className="composer-note">Attached: {pendingName} (will be downscaled before sending).</div>}
          {pendingDoc && <div className="composer-note" data-testid="composer-doc-chip"><IconFile size={14} /> {pendingDoc.name} <button type="button" aria-label="Remove attachment" onClick={() => setPendingDoc(null)}><IconClose size={14} /></button></div>}
          {pendingAudio && <div className="composer-note" data-testid="composer-audio-chip"><IconMic size={14} /> {pendingAudio.name} <button type="button" aria-label="Remove attachment" onClick={() => setPendingAudio(null)}><IconClose size={14} /></button></div>}
          <div className="chat-composer" role="form" aria-label="Message composer" data-testid="chat-composer">
            <button className="icon-btn composer-btn" data-testid="composer-attach" title="Attach an image, document, or audio file" aria-label="Attach image, document, or audio" onClick={() => fileRef.current?.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
            <input id="chat-input" data-testid="chat-input" type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message Little Muse…" aria-label="Chat message" autoComplete="off" enterKeyHint="send" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void send(); }} />
            {!emberOnly && <button className="icon-btn composer-btn" data-testid="composer-mic" title="Voice dictation (Whisper when connected, else browser speech)" aria-label="Voice dictation" onClick={toggleMic} style={listening ? { color: 'var(--red)' } : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg></button>}
            {(emberOnly || input.trim() || pendingName || pendingDoc || pendingAudio || sending) ? (
              <button className={`send-btn${input.trim() ? ' has-text' : ''}`} data-testid="composer-send" aria-label="Send message" title="Send message" disabled={sending || (emberOnly && !(input.trim() || pendingName || pendingDoc || pendingAudio))} onClick={() => void send()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m0 0-6 6m6-6 6 6" /></svg></button>
            ) : (
              <button className="icon-btn composer-btn" data-testid="composer-talk" title="Talk (real-time voice)" aria-label="Talk (real-time voice)" onClick={() => void openVoice()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h2m3-6v12m3-15v18m3-15v12m3-9v6" /></svg></button>
            )}
            <input ref={fileRef} type="file" accept="image/*,.pdf,.docx,.xlsx,.csv,.txt,.md,audio/mpeg,audio/wav,audio/webm,audio/mp4,.m4a,.mp3" hidden onChange={(e) => attach(e.target.files?.[0])} />
          </div>
        </footer>
      </div>
      {isMock && !emberOnly && !voiceOpen && (
        <button className="demo-call-btn" data-testid="demo-call" title="Play a scripted voice call (no network)" onClick={() => void openVoice()}>Demo call</button>
      )}
      </div>
      <VoiceSheet open={voiceOpen} chatId={currentChatId} demo={isMock} onClose={() => setVoiceOpen(false)} onFinished={onVoiceFinished} />
    </section>
  );
}

function VoiceCallCard({ call }: { call: api.VoiceCallRecord }) {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div className="voice-call-card" data-testid="voice-call-card">
      <button type="button" className="voice-call-card-head" data-testid="voice-call-card-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <IconPhone size={16} /> Voice call · {fmtDuration(call.duration_sec)} · ${(Number(call.cost_usd) || 0).toFixed(4)}
      </button>
      {expanded && (
        <div className="voice-call-card-body" data-testid="voice-call-card-body">
          {(call.captions || []).map((c, i) => (
            <div key={i} className={`voice-caption-${c.role}`}>{c.role === 'user' ? 'You:' : 'Little Muse:'} {c.text}</div>
          ))}
          {!call.captions?.length && <div className="small">No captions recorded.</div>}
        </div>
      )}
    </div>
  );
}

// Status now opens via the agent header (StatusSheet) — see Header onOpenStatus.
