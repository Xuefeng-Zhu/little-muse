import React from 'react';
import { useAppStore, StreamAccumulator } from '../store/store';
import * as api from '../api';
import { Md, timeOf } from '../utils/md';
import { Avatar } from '../avatar/Avatar';

const SUGGESTIONS = ['What should we cook this week?', 'Remind me about daycare pickup', "Plan Mia's birthday"];

type Msg = { id: string; who: 'user' | 'bot'; text: string; receipt: string | null; ts: number; isLive?: boolean };
type Worker = { index: number; status: string; task?: string };

function timeSep(ts: number, prev: number | null): string | null {
  if (prev != null && ts - prev > 300) return timeOf(ts);
  return null;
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
  const [workers, setWorkers] = React.useState<Worker[]>([]);
  const [thinking, setThinking] = React.useState('');
  const [showThinking, setShowThinking] = React.useState(false);
  const [showTyping, setShowTyping] = React.useState(false);
  const [streamBubble, setStreamBubble] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [summary, setSummary] = React.useState<string | null>(null);
  const [approvals, setApprovals] = React.useState<api.Approval[]>([]);
  const [input, setInput] = React.useState('');
  const [pendingImage, setPendingImage] = React.useState<string | null>(null);
  const [pendingName, setPendingName] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const scroll = React.useCallback(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, []);

  const loadMessages = React.useCallback(async (id: number) => {
    setLoading(true);
    try {
      const d = await api.getChat(id);
      setMessages((d.messages || []).map((m, i) => ({ id: `h${i}`, who: m.role === 'user' ? 'user' : 'bot', text: m.content, receipt: null, ts: m.ts })));
      setSummary(d.chat?.summary ?? null);
    } finally { setLoading(false); }
  }, []);

  const loadApprovals = React.useCallback(async () => {
    try { const d = await api.getInbox(); setApprovals((d.approvals || []).filter((a) => a.status === 'pending')); } catch { /* ignore */ }
  }, []);

  React.useEffect(() => { if (currentChatId != null) void loadMessages(currentChatId); else setMessages([]); void loadApprovals(); }, [currentChatId, loadMessages, loadApprovals]);

  React.useEffect(() => { scroll(); }, [messages, streamBubble, thinking, workers, scroll]);

  const send = async (preset?: string) => {
    const message = (preset ?? input).trim();
    if ((!message && !pendingImage) || sending) return;
    if (currentChatId == null) { try { const c = await api.createChat('Untitled chat'); setCurrentChatId(c.id); } catch { setMessages((m) => [...m, { id: `e${Date.now()}`, who: 'bot', text: 'Create a chat first.', receipt: null, ts: Date.now() / 1000 }]); return; } }
    const chatId = useAppStore.getState().currentChatId ?? currentChatId;
    if (chatId == null) return;
    if (preset == null) setInput('');
    setSending(true);
    setStreaming(true, 'thinking');
    setMessages((m) => [...m, { id: `u${Date.now()}`, who: 'user', text: message + (pendingImage ? ' + image' : ''), receipt: null, ts: Date.now() / 1000 }]);
    setWorkers([]); setThinking(''); setReceipt(null); setStreamBubble('');
    setShowTyping(true); setShowThinking(false);
    const image = pendingImage;
    setPendingImage(null); setPendingName('');
    const acc = new StreamAccumulator();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.streamChat(chatId, message, image, (evt) => {
        if (evt.type === 'thinking') { setStreaming(true, 'thinking'); acc.handle(evt); const s = acc.snapshot(); setThinking(s.thinking); setShowThinking(s.showThinking); setShowTyping(s.showTyping); }
        else if (evt.type === 'delta') { acc.handle(evt); const s = acc.snapshot(); setStreamBubble(s.bubble); setShowThinking(false); setThinking(''); setShowTyping(false); }
        else if (evt.type === 'worker') { setStreaming(true, 'working'); acc.handle(evt); setWorkers(acc.snapshot().workers); }
        else if (evt.type === 'error') { acc.handle(evt); const s = acc.snapshot(); setStreamBubble(s.bubble); setShowTyping(false); }
        else if (evt.type === 'done') { acc.handle(evt); triggerHappy(); const s = acc.snapshot(); setReceipt(s.receipt); }
      }, controller.signal);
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

  const attach = (f: File | undefined) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { setPendingImage(String(r.result)); setPendingName(f.name); };
    r.readAsDataURL(f);
  };

  const toggleMic = () => {
    if (listening) { setListening(false); return; }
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

  const [showRail, setShowRail] = React.useState(false);
  const [showScrollBtn, setShowScrollBtn] = React.useState(false);
  const onScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
  }, []);
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [onScroll]);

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
    if (m.who === 'user') items.push(<div key={m.id} className="msg user" style={style}>{m.text}</div>);
    else {
      items.push(
        <React.Fragment key={m.id}>
          <div className="msg bot" style={m.receipt ? undefined : style}><Md text={m.text} /></div>
          {m.receipt && <div className="receipt">{m.receipt}</div>}
        </React.Fragment>,
      );
    }
  });

  const showWelcome = !loading && messages.length === 0 && streamBubble == null && approvals.length === 0;
  const showApprovalsOnly = !loading && messages.length === 0 && streamBubble == null && approvals.length > 0;
  return (
    <section className="chat-tab" aria-label="Chat">
      {!showWelcome && <h1 className="visually-hidden">Chat</h1>}
      <header className="chat-head">
        <h1>Chat</h1>
        <span className="chat-head-sub">Ask, remind, plan</span>
        <span className="chat-head-spacer" />
        <button className="icon-btn icon-btn-sm chat-rail-toggle" aria-expanded={showRail} aria-label="Toggle status rail" title="Toggle status rail" onClick={() => setShowRail((v) => !v)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
        </button>
      </header>
      <div className="chat-layout">
      <div className="chat-wrap">
        <div className="chat-scroll" ref={scrollRef}>
          <div className="chat-log" role="log" aria-label="Chat messages" aria-live="polite" aria-relevant="additions">
            {loading && <div className="small"><span className="spinner" /> Loading…</div>}
            {summary && <div className="small">Earlier turns summarized: {summary}</div>}
            {items}
            {workers.map((w, i) => <div key={i} className="worker-chip">Worker {w.index}: {w.status}{w.task ? ` — ${w.task}` : ''}</div>)}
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
              <div className="welcome">
                <span className="welcome-avatar"><Avatar size="lg" /></span>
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
          <div className="chat-composer" role="form" aria-label="Message composer">
            <button className="icon-btn composer-btn" title="Attach an image (auto-downscaled)" aria-label="Attach image" onClick={() => fileRef.current?.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
            <input id="chat-input" type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message Little Muse…" aria-label="Chat message" autoComplete="off" enterKeyHint="send" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void send(); }} />
            <button className="icon-btn composer-btn" title="Voice dictation (browser speech — free)" aria-label="Voice dictation" onClick={toggleMic} style={listening ? { color: 'var(--red)' } : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg></button>
            <button className={`send-btn${input.trim() ? ' has-text' : ''}`} aria-label="Send message" title="Send message" disabled={sending} onClick={() => void send()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m0 0-6 6m6-6 6 6" /></svg></button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => attach(e.target.files?.[0])} />
          </div>
        </footer>
      </div>
      {showRail && <StatusRail />}
      </div>
    </section>
  );
}

function StatusRail() {
  const [activity, setActivity] = React.useState<{ id: string; title: string; desc: string }[]>([]);
  const [scheduled, setScheduled] = React.useState<{ id: string; title: string }[]>([]);
  const [approvals, setApprovals] = React.useState<{ id: string; title: string }[]>([]);
  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const tl = await api.getTimeline(20);
        if (alive) setActivity((tl.events || []).map((e) => ({ id: String(e.ts), title: e.kind, desc: e.summary })));
      } catch { /* ignore */ }
      try {
        const sch = await api.listSchedule();
        if (alive) setScheduled((sch.items || []).filter((i) => i.status === 'active').map((i) => ({ id: String(i.id), title: i.title })));
      } catch { /* ignore */ }
      try {
        const inbox = await api.getInbox();
        if (alive) setApprovals((inbox.approvals || []).filter((a) => a.status === 'pending').map((a) => ({ id: String(a.id), title: `#${a.id} ${a.kind}: ${a.title}` })));
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, []);
  return (
    <aside className="chat-rail" aria-label="Status">
      <h2>Activity</h2>
      {activity.length ? activity.map((r) => <div key={r.id} className="small" style={{ padding: '4px 0' }}><strong>{r.title}</strong> — {r.desc}</div>) : <div className="small">Nothing running right now</div>}
      <h2>Scheduled</h2>
      {scheduled.length ? scheduled.map((r) => <div key={r.id} className="small" style={{ padding: '4px 0' }}>{r.title}</div>) : <div className="small">No scheduled tasks</div>}
      <h2>Approvals</h2>
      {approvals.length ? approvals.map((r) => <div key={r.id} className="small" style={{ padding: '4px 0' }}>{r.title}</div>) : <div className="small">No approvals waiting</div>}
    </aside>
  );
}
