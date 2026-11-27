import { describe, it, expect } from 'vitest';
import { deriveAvatarState, applyStatusUpdate, StreamAccumulator, prependMessages, restoredScrollTop, oldestServerId } from '../src/store/store';
import type { AgentStatus, Budget } from '../src/api';

describe('deriveAvatarState', () => {
  it('idle when nothing is happening', () => {
    expect(deriveAvatarState({ streaming: false, streamKind: 'thinking', approvals: 0, happyUntil: 0, now: 1000 })).toBe('idle');
  });
  it('happy wins over streaming and approvals', () => {
    expect(deriveAvatarState({ streaming: true, streamKind: 'thinking', approvals: 3, happyUntil: 5000, now: 1000 })).toBe('happy');
  });
  it('streaming thinking vs working', () => {
    expect(deriveAvatarState({ streaming: true, streamKind: 'thinking', approvals: 0, happyUntil: 0, now: 1000 })).toBe('thinking');
    expect(deriveAvatarState({ streaming: true, streamKind: 'working', approvals: 0, happyUntil: 0, now: 1000 })).toBe('working');
  });
  it('needs-you when approvals wait and not streaming', () => {
    expect(deriveAvatarState({ streaming: false, streamKind: 'thinking', approvals: 2, happyUntil: 0, now: 1000 })).toBe('needs-you');
  });
  it('streaming beats approvals', () => {
    expect(deriveAvatarState({ streaming: true, streamKind: 'working', approvals: 5, happyUntil: 0, now: 1000 })).toBe('working');
  });
});

describe('applyStatusUpdate', () => {
  const base = { text: 'Idle', statusKind: 'idle', streaming: false, backgroundRunning: false, approvalsWaiting: 0, readonly: false };
  it('running shows Working…', () => {
    const p: AgentStatus = { status: 'running', text: 'Working…', streaming: true, background_running: false, approvals_waiting: 0 };
    expect(applyStatusUpdate(base, p).text).toBe('Working…');
  });
  it('approvals surfaces count text', () => {
    const p: AgentStatus = { status: 'approvals', text: '2 approvals waiting', streaming: false, background_running: false, approvals_waiting: 2 };
    const s = applyStatusUpdate(base, p);
    expect(s.text).toBe('2 approvals waiting');
    expect(s.approvalsWaiting).toBe(2);
  });
  it('readonly budget overrides to read-only', () => {
    const p: AgentStatus = { status: 'idle', text: 'Idle', streaming: false, background_running: false, approvals_waiting: 0 };
    const b = { readonly: true } as Budget;
    expect(applyStatusUpdate(base, p, b).text).toBe('Read-only — budget spent');
  });
});

describe('StreamAccumulator interim-text handling', () => {
  it('thinking text never leaks into the bubble', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'thinking', text: 'Let me check memory…' });
    acc.handle({ type: 'thinking', text: ' still thinking' });
    let snap = acc.snapshot();
    expect(snap.bubble).toBe('');
    expect(snap.thinking).toBe('Let me check memory… still thinking');
    expect(snap.showTyping).toBe(true);
    acc.handle({ type: 'delta', text: 'Hello ' });
    acc.handle({ type: 'delta', text: 'world' });
    snap = acc.snapshot();
    expect(snap.bubble).toBe('Hello world');
    expect(snap.thinking).toBe('');
    expect(snap.showTyping).toBe(false);
  });
  it('worker events do not touch the bubble', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'worker', index: 0, status: 'started', task: 'lookup' });
    acc.handle({ type: 'delta', text: 'done' });
    const snap = acc.snapshot();
    expect(snap.bubble).toBe('done');
    expect(snap.workers).toHaveLength(1);
  });
  it('error replaces bubble and clears thinking', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'thinking', text: 'hmm' });
    acc.handle({ type: 'error', message: 'boom' });
    const snap = acc.snapshot();
    expect(snap.bubble).toBe('boom');
    expect(snap.thinking).toBe('');
  });
  it('finalize falls back to thinking only when no final delta', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'thinking', text: 'partial thought' });
    acc.finalize();
    expect(acc.snapshot().bubble).toBe('partial thought');
  });
  it('done sets receipt and finished', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'delta', text: 'hi' });
    acc.handle({ type: 'done', result: { content: 'hi', cost_usd: 0.0001, usage: {}, cache_hit_pct: 72, mode: 'full', readonly: false, intent: 'chat', steps: 1, tools_used: [] } });
    const snap = acc.snapshot();
    expect(snap.finished).toBe(true);
    expect(snap.receipt).toBe('$0.0001 · 72% cached');
  });
  it('browse worker captures the job id for the live card', () => {
    const acc = new StreamAccumulator();
    acc.handle({ type: 'worker', index: 0, status: 'browse_started', job_id: 'job-42', goal: 'check stock' });
    let snap = acc.snapshot();
    expect(snap.browseJobId).toBe('job-42');
    acc.handle({ type: 'delta', text: 'I checked it.' });
    acc.handle({ type: 'done', result: { content: 'I checked it.', cost_usd: 0.0001, usage: {}, cache_hit_pct: 72, mode: 'full', readonly: false, intent: 'browse', steps: 1, tools_used: ['browse_web'] } });
    snap = acc.snapshot();
    expect(snap.browseJobId).toBe('job-42');
  });
});

describe('chat history paging helpers', () => {
  it('prepends older messages without duplicates', () => {
    const cur = [{ id: 3 }, { id: 4 }];
    const older = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(prependMessages(cur, older, (m) => m.id).map((m) => m.id)).toEqual([1, 2, 3, 4]);
  });
  it('restores scroll position after prepending', () => {
    expect(restoredScrollTop(1000, 20, 1300)).toBe(320);
  });
  it('finds oldest server id or null', () => {
    expect(oldestServerId([{ id: 5 }, { id: 9 }, {}])).toBe(5);
    expect(oldestServerId([{}])).toBeNull();
  });
});
