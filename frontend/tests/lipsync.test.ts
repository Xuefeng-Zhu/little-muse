import { describe, it, expect } from 'vitest';
import {
  Lipsync, rmsLevel, smoothLevel, mouthForLevel, scaleForLevel,
  LIPSYNC_THRESHOLD, LIPSYNC_MIN_SWITCH_MS,
} from '../src/voice/lipsync';

describe('rmsLevel', () => {
  it('silence is 0', () => {
    expect(rmsLevel([0, 0, 0, 0])).toBe(0);
  });
  it('full-scale sine is ~0.707', () => {
    const s = Array.from({ length: 64 }, (_, i) => Math.sin((2 * Math.PI * i) / 64));
    expect(rmsLevel(s)).toBeCloseTo(Math.SQRT1_2, 2);
  });
  it('empty input is 0', () => {
    expect(rmsLevel([])).toBe(0);
  });
});

describe('smoothLevel', () => {
  it('pulls prev toward raw by alpha', () => {
    expect(smoothLevel(0, 1, 0.5)).toBe(0.5);
  });
  it('stays near raw once converged', () => {
    let v = 0;
    for (let i = 0; i < 200; i++) v = smoothLevel(v, 0.5, 0.35);
    expect(v).toBeCloseTo(0.5, 2);
  });
});

describe('mouthForLevel', () => {
  it('above threshold shows talk, below shows thinking', () => {
    expect(mouthForLevel(0.5)).toBe('talk');
    expect(mouthForLevel(0.01)).toBe('thinking');
    expect(mouthForLevel(LIPSYNC_THRESHOLD)).toBe('thinking');
  });
});

describe('scaleForLevel', () => {
  it('bounces 1.0 to 1.03 proportionally', () => {
    expect(scaleForLevel(0)).toBe(1);
    expect(scaleForLevel(1)).toBeCloseTo(1.03, 5);
    expect(scaleForLevel(0.5)).toBeCloseTo(1.015, 5);
  });
  it('reduced motion disables the bounce but not the swap', () => {
    expect(scaleForLevel(1, true)).toBe(1);
    expect(mouthForLevel(0.9)).toBe('talk');
  });
});

describe('Lipsync', () => {
  it('opens the mouth on a sustained loud level and closes on quiet', () => {
    const lip = new Lipsync();
    let s = lip.push(0.005, 0);
    expect(s.mouth).toBe('thinking');
    s = lip.push(0.8, 80);
    expect(s.mouth).toBe('talk');
    s = lip.push(0.0, 1000);
    // Smoothed level decays; after a few quiet pushes it closes.
    for (const t of [1200, 1400, 1600, 1800, 2000]) s = lip.push(0.0, t);
    expect(s.mouth).toBe('thinking');
  });

  it('switches at most once per min interval', () => {
    const lip = new Lipsync();
    // Alternating loud/quiet faster than the interval must not flap.
    const seq = [0.9, 0.0, 0.9, 0.0, 0.9];
    let switches = 0;
    let prev = lip.mouth;
    seq.forEach((level, i) => {
      const s = lip.push(level, i * 10); // 10 ms apart << 70 ms
      if (s.mouth !== prev) switches += 1;
      prev = s.mouth;
    });
    expect(switches).toBeLessThanOrEqual(Math.ceil((seq.length * 10) / LIPSYNC_MIN_SWITCH_MS) + 1);
    // Flapping is bounded: the mouth cannot change on every 10 ms tick.
    expect(switches).toBeLessThan(seq.length);
  });

  it('alternates on a speech-like burst pattern', () => {
    const lip = new Lipsync();
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const burst = i % 8 < 5; // 5 loud, 3 quiet
      const s = lip.push(burst ? 0.6 : 0.01, i * 100);
      seen.add(s.mouth);
    }
    expect(seen.has('talk')).toBe(true);
    expect(seen.has('thinking')).toBe(true);
  });

  it('reset returns to thinking', () => {
    const lip = new Lipsync();
    lip.push(0.9, 200);
    lip.reset();
    expect(lip.mouth).toBe('thinking');
    expect(lip.level).toBe(0);
  });
});
