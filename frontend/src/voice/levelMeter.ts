// Web Audio level metering for a MediaStreamTrack.
//
// The Vocal Bridge SDK exposes no audio-level events (it uses LiveKit
// under the hood), so the remote agent track — and the local mic track
// while listening — are tapped with an AnalyserNode. Each animation
// frame computes the RMS over the analyser's time-domain buffer
// (~30 ms windows) and reports it via callback.
//
// Callers must create these only after a user gesture (AudioContext
// starts suspended otherwise) and call stop() when the call ends.

import { rmsLevel } from './lipsync';

export type LevelSource = {
  analyser: AnalyserNode;
  stop: () => void;
};

/** Attach an analyser to a track and stream RMS levels. Returns null
 *  when Web Audio is unavailable (lip-sync degrades gracefully). */
export function attachLevelMeter(
  track: MediaStreamTrack,
  onLevel: (level: number) => void,
  ctx?: AudioContext,
): LevelSource | null {
  const AC = typeof window !== 'undefined'
    ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    : undefined;
  if (!AC) return null;
  const audioCtx = ctx ?? new AC();
  void audioCtx.resume?.();
  const source = audioCtx.createMediaStreamSource(new MediaStream([track]));
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048; // ~46 ms of 44.1 kHz audio per window
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let raf = 0;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(buf);
    onLevel(rmsLevel(buf));
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return {
    analyser,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      try { source.disconnect(); } catch { /* ignore */ }
    },
  };
}
