// Level -> mouth-frame state machine (pure, unit-tested).
//
// While the agent audio is playing, the remote track's audio level drives
// the avatar: level above LIPSYNC_THRESHOLD shows the character's "talk"
// frame (eyes open, mouth open mid-speech), below shows its "thinking"
// frame (same face, mouth closed). Switching is rate-limited to at most
// one change per LIPSYNC_MIN_SWITCH_MS, and the level is smoothed first
// so single-sample spikes do not flap the mouth.
//
// Scale bounce (1.0-1.03, proportional to level) is applied by the
// caller; prefers-reduced-motion disables the bounce but not the swap.

export const LIPSYNC_THRESHOLD = 0.12;
export const LIPSYNC_MIN_SWITCH_MS = 70;
export const LIPSYNC_SMOOTH_ALPHA = 0.35;

export type Mouth = 'talk' | 'thinking';

/** RMS over a window of time-domain samples (expects roughly -1..1). */
export function rmsLevel(samples: Float32Array | ArrayLike<number>): number {
  const n = samples.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i] ?? 0;
    sum += s * s;
  }
  return Math.sqrt(sum / n);
}

/** One exponential smoothing step: prev pulled toward raw. */
export function smoothLevel(prev: number, raw: number, alpha = LIPSYNC_SMOOTH_ALPHA): number {
  return prev + alpha * (raw - prev);
}

/** Mundane mouth decision for a (smoothed) level. */
export function mouthForLevel(level: number, threshold = LIPSYNC_THRESHOLD): Mouth {
  return level > threshold ? 'talk' : 'thinking';
}

/** Scale bounce multiplier: 1.0 at silence, 1.03 at ~full level. */
export function scaleForLevel(level: number, reducedMotion = false): number {
  if (reducedMotion) return 1;
  const clamped = Math.min(1, Math.max(0, level));
  return 1 + 0.03 * clamped;
}

export type LipsyncStep = { mouth: Mouth; switched: boolean; scale: number; level: number };

export class Lipsync {
  level = 0;
  mouth: Mouth = 'thinking';
  lastSwitchAt = 0;

  /** Feed one raw RMS level; returns the current mouth decision. */
  push(rawLevel: number, nowMs: number, opts: { threshold?: number; minSwitchMs?: number; reducedMotion?: boolean } = {}): LipsyncStep {
    const threshold = opts.threshold ?? LIPSYNC_THRESHOLD;
    const minSwitchMs = opts.minSwitchMs ?? LIPSYNC_MIN_SWITCH_MS;
    this.level = smoothLevel(this.level, Math.max(0, rawLevel));
    const want = mouthForLevel(this.level, threshold);
    let switched = false;
    if (want !== this.mouth && nowMs - this.lastSwitchAt >= minSwitchMs) {
      this.mouth = want;
      this.lastSwitchAt = nowMs;
      switched = true;
    }
    return { mouth: this.mouth, switched, scale: scaleForLevel(this.level, opts.reducedMotion ?? false), level: this.level };
  }

  reset(): void {
    this.level = 0;
    this.mouth = 'thinking';
    this.lastSwitchAt = 0;
  }
}
