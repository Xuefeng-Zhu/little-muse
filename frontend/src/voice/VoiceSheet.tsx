import React from 'react';
import { Sheet } from '../components/ui';
import { Avatar } from '../avatar/Avatar';
import { useAppStore, fmtMoney } from '../store/store';
import { Lipsync, smoothLevel } from './lipsync';
import { createVoiceCall, type VoiceCall, type VoiceCaption, type VoiceStatus } from './vocalClient';
import { runDemoCall } from './demo';
import * as api from '../api';

export type VoiceSummary = { durationSec: number; costUsd: number; captions: { role: string; text: string }[] };

const STATUS_LABEL: Record<VoiceStatus, string> = {
  connecting: 'Connecting…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Voice unavailable',
};

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

export function VoiceSheet({ open, chatId, demo, onClose, onFinished }: {
  open: boolean; chatId: number | null; demo: boolean;
  onClose: () => void; onFinished: (summary: VoiceSummary) => void;
}) {
  const [status, setStatus] = React.useState<VoiceStatus>('connecting');
  const [errorMsg, setErrorMsg] = React.useState<string>('');
  const [errorKind, setErrorKind] = React.useState<'missing' | 'other'>('other');
  const [captions, setCaptions] = React.useState<VoiceCaption[]>([]);
  const [muted, setMuted] = React.useState(false);
  const [elapsed, setElapsed] = React.useState(0);
  const [cost, setCost] = React.useState(0);
  const [mouth, setMouth] = React.useState<'talk' | 'thinking'>('thinking');
  const [scale, setScale] = React.useState(1);
  const [ring, setRing] = React.useState(0);
  const setVoiceMouth = useAppStore((s) => s.setVoiceMouth);

  const callRef = React.useRef<VoiceCall | null>(null);
  const stopDemoRef = React.useRef<(() => void) | null>(null);
  const lipsyncRef = React.useRef(new Lipsync());
  const startedAtRef = React.useRef(0);
  const captionsRef = React.useRef<VoiceCaption[]>([]);
  const costRef = React.useRef(0);
  const endingRef = React.useRef(false);
  const [settings, setSettings] = React.useState<{ max: number; autoEnd: boolean }>({ max: 600, autoEnd: true });

  const reducedMotion = typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const pushAgentLevel = React.useCallback((level: number) => {
    const step = lipsyncRef.current.push(level, performance.now(), { reducedMotion });
    setMouth(step.mouth);
    setScale(step.scale);
    setVoiceMouth(step.mouth);
  }, [reducedMotion, setVoiceMouth]);

  const pushMicLevel = React.useCallback((level: number) => {
    setRing((prev) => smoothLevel(prev, Math.min(1, level), 0.3));
  }, []);

  const finish = React.useCallback(async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    const duration = startedAtRef.current ? Math.max(0, (Date.now() - startedAtRef.current) / 1000) : 0;
    try { await callRef.current?.disconnect(); } catch { /* ignore */ }
    stopDemoRef.current?.();
    setVoiceMouth(null);
    const summary: VoiceSummary = {
      durationSec: duration,
      costUsd: costRef.current,
      captions: captionsRef.current.map((c) => ({ role: c.role, text: c.text })),
    };
    if (chatId != null && startedAtRef.current) {
      try {
        await api.recordVoiceCall(chatId, startedAtRef.current / 1000, duration, costRef.current, summary.captions);
      } catch { /* call already ended; card is best-effort */ }
    }
    onFinished(summary);
    onClose();
  }, [chatId, onClose, onFinished, setVoiceMouth]);

  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    api.getUserSettings().then((s) => {
      if (alive) setSettings({ max: Number(s.voice_max_call_seconds) > 0 ? Number(s.voice_max_call_seconds) : 600, autoEnd: s.voice_auto_end !== false });
    }).catch(() => { /* defaults */ });
    return () => { alive = false; };
  }, [open]);

  // Heartbeat: elapsed + auto-end.
  React.useEffect(() => {
    if (!open) return;
    const t = setInterval(() => {
      if (!startedAtRef.current) return;
      const e = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(e);
      if (settings.autoEnd && e >= settings.max) {
        void finish();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [open, settings, finish]);

  React.useEffect(() => {
    if (!open || chatId == null) return;
    let cancelled = false;
    endingRef.current = false;
    startedAtRef.current = Date.now();
    setElapsed(0);
    setCost(0);
    costRef.current = 0;
    captionsRef.current = [];
    setCaptions([]);
    setErrorMsg('');
    setStatus('connecting');
    setMouth('thinking');
    lipsyncRef.current.reset();

    const events = {
      onStatus: (s: VoiceStatus) => { if (!cancelled) setStatus(s); },
      onCaption: (c: VoiceCaption) => { if (!cancelled) setCaptions((prev) => [...prev, c]); },
      onAgentLevel: pushAgentLevel,
      onMicLevel: pushMicLevel,
      onMuted: (m: boolean) => { if (!cancelled) setMuted(m); },
      onError: (msg: string) => {
        if (cancelled) return;
        setErrorMsg(msg);
        setErrorKind(/Vocal Bridge|connection/.test(msg) ? 'missing' : 'other');
        setStatus('error');
      },
      onTurnCost: (c: number) => {
        if (cancelled) return;
        costRef.current += c;
        setCost(costRef.current);
      },
    };

    if (demo) {
      stopDemoRef.current = runDemoCall(events);
    } else {
      const call = createVoiceCall(chatId, events);
      callRef.current = call;
      call.connect().catch((e: unknown) => {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setErrorMsg(msg);
        setErrorKind((e as { kind?: string })?.kind === 'missing' ? 'missing' : 'other');
        setStatus('error');
      });
    }
    return () => {
      cancelled = true;
      try { void callRef.current?.disconnect(); } catch { /* ignore */ }
      callRef.current = null;
      stopDemoRef.current?.();
      stopDemoRef.current = null;
      setVoiceMouth(null);
    };
  }, [open, chatId, demo, pushAgentLevel, pushMicLevel, setVoiceMouth]);

  // Keep captions ref fresh for the finish snapshot.
  React.useEffect(() => { captionsRef.current = captions; }, [captions]);

  const toggleMute = () => {
    void callRef.current?.toggleMic();
  };

  const goToConnections = () => {
    useAppStore.getState().setSettingsSection('Connectors');
    window.location.hash = '#/settings';
    onClose();
  };

  const shownCaptions = captions.slice(-2);
  const avatarState = status === 'thinking' || status === 'connecting' ? 'thinking' : mouth;

  return (
    <Sheet open={open} onClose={() => void finish()} label="Voice call" wrapClassName="voice-sheet-wrap">
      <div className="voice-call" data-testid="voice-sheet">
        <div className="voice-status" data-testid="voice-status">{STATUS_LABEL[status]}</div>
        <div className={`voice-avatar-wrap${status === 'listening' ? ' listening' : ''}`} style={status === 'listening' ? ({ ['--voice-ring']: ring } as React.CSSProperties) : undefined}>
          <span className="voice-avatar" data-testid="voice-avatar">
            <Avatar size="xl" state={avatarState} scale={scale} />
          </span>
          {status === 'thinking' && <span className="voice-thinking-dots typing-dots" aria-hidden="true"><span /><span /><span /></span>}
        </div>
        <div className="voice-captions" data-testid="voice-captions" aria-live="polite">
          {shownCaptions.map((c, i) => (
            <div key={i} className={`voice-caption voice-caption-${c.role}`} data-testid={`voice-caption-${c.role}`}>{c.text}</div>
          ))}
        </div>
        {errorMsg && status === 'error' && (
          <div className="voice-error" data-testid="voice-error" role="alert">
            {errorKind === 'missing' ? <>Voice needs the Vocal Bridge connection. <button type="button" className="link-btn" onClick={goToConnections}>Settings → Connections</button></> : errorMsg}
          </div>
        )}
        <div className="voice-meta">
          <span data-testid="voice-timer">{fmtDuration(elapsed)}</span>
          <span data-testid="voice-cost">{fmtMoney(cost)}</span>
        </div>
        <div className="voice-controls">
          <button type="button" className={`voice-mute${muted ? ' muted' : ''}`} data-testid="voice-mute" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Unmute' : 'Mute'}>
            {muted ? 'Unmute' : 'Mute'}
          </button>
          <button type="button" className="voice-end" data-testid="voice-end" onClick={() => void finish()} aria-label="End call">End call</button>
        </div>
      </div>
    </Sheet>
  );
}
