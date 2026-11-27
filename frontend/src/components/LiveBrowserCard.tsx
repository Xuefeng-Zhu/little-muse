import React from 'react';
import * as api from '../api';

function hostOf(url: string): string {
  try { return new URL(url).hostname || url; } catch { return url || 'site'; }
}

export function LiveBrowserCard({ jobId, onStop }: { jobId: string; onStop?: () => void }) {
  const [frame, setFrame] = React.useState<string | null>(null);
  const [step, setStep] = React.useState('Opening browser…');
  const [url, setUrl] = React.useState('');
  const [status, setStatus] = React.useState<'running' | 'done' | 'error'>('running');
  const [lastFrame, setLastFrame] = React.useState<string | null>(null);
  const [doneAt, setDoneAt] = React.useState<string>('');
  const esRef = React.useRef<EventSource | null>(null);

  React.useEffect(() => {
    const es = new EventSource(`/api/browse/${jobId}/stream`);
    esRef.current = es;
    es.onmessage = (ev) => {
      let data: api.BrowseEvent;
      try { data = JSON.parse(ev.data) as api.BrowseEvent; } catch { return; }
      if (data.type === 'frame') {
        const d = (data as { data?: string }).data;
        if (d) { setFrame(d); setLastFrame(d); }
        if ((data as { url?: string }).url) setUrl(String((data as { url?: string }).url));
      } else if (data.type === 'step') {
        setStep(String((data as { text?: string }).text || ''));
        if ((data as { url?: string }).url) setUrl(String((data as { url?: string }).url));
      } else if (data.type === 'done') {
        setStatus('done');
        const f = (data as { frame?: string }).frame;
        if (f) { setFrame(f); setLastFrame(f); }
        if ((data as { url?: string }).url) setUrl(String((data as { url?: string }).url));
        setStep((data as { summary?: string }).summary?.slice(0, 80) || 'Done');
        setDoneAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
        es.close();
      } else if (data.type === 'error') {
        setStatus('error');
        setStep(String((data as { message?: string }).message || 'Browse failed'));
        es.close();
      }
    };
    es.onerror = () => { /* connection errors absorbed; newest frame stays */ };
    return () => { es.close(); };
  }, [jobId]);

  const host = hostOf(url);
  const src = frame ? `data:image/jpeg;base64,${frame}` : null;
  const thumb = lastFrame ? `data:image/jpeg;base64,${lastFrame}` : null;

  return (
    <div className="live-browser-card" data-testid="live-browser-card" data-status={status}>
      <div className="live-browser-head">
        <span className="live-browser-title">Live browser</span>
        {status === 'running' && <button className="secondary live-browser-stop" onClick={onStop} aria-label="Stop browsing">Stop</button>}
      </div>
      <div className="live-browser-url" data-testid="live-browser-url" title={url}>{url || host}</div>
      {status !== 'done' || !thumb ? (
        <div className="live-browser-viewport" data-testid="live-browser-viewport">
          {src ? <img src={src} alt="Live browser frame" data-testid="live-browser-frame" /> : <div className="live-browser-empty"><span className="spinner" /> Connecting…</div>}
        </div>
      ) : (
        <div className="live-browser-done" data-testid="live-browser-done">
          <img className="live-browser-thumb" src={thumb} alt="Last browser frame" />
          <span className="small">Viewed at {doneAt || '—'} · {host}</span>
        </div>
      )}
      <div className="live-browser-step" data-testid="live-browser-step">
        <span className={`pulse-dot${status === 'running' ? ' on' : ''}`} aria-hidden="true" />
        <span>{step}</span>
      </div>
    </div>
  );
}
