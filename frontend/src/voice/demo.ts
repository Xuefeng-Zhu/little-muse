// Scripted demo call (mock mode / e2e, no network).
//
// Drives the same VoiceSheet state pipeline as a live call — statuses,
// captions, and synthetic audio levels fed through the real lipsync
// state machine — so the mouth movement can be seen without any
// network, mic, or token. The e2e asserts the avatar alternates
// between talk/thinking frames and captions appear.

import type { VoiceCaption, VoiceStatus } from './vocalClient';

export type DemoEvents = {
  onStatus: (status: VoiceStatus) => void;
  onCaption: (caption: VoiceCaption) => void;
  onAgentLevel: (level: number) => void;
  onMicLevel: (level: number) => void;
  onMuted: (muted: boolean) => void;
  onError: (message: string) => void;
};

// One speaking burst: bursts of level above the lipsync threshold
// alternating with quiet gaps, so the mouth reliably opens and closes.
function speakPattern(phase: number): number {
  const cycle = phase % 16; // 80ms per step
  if (cycle < 10) return 0.45 + 0.25 * Math.abs(Math.sin(phase * 0.9));
  return 0.02;
}

const SCRIPT: { at: number; status?: VoiceStatus; caption?: VoiceCaption }[] = [
  { at: 0, status: 'connecting' },
  { at: 900, status: 'listening' },
  { at: 1600, caption: { role: 'agent', text: "Hi, I'm here! Ask me anything about home.", ts: 0 } },
  { at: 1600, status: 'speaking' },
  { at: 4700, status: 'listening' },
  { at: 5400, caption: { role: 'user', text: 'What should we cook tonight?', ts: 0 } },
  { at: 5900, status: 'thinking' },
  { at: 6900, caption: { role: 'agent', text: 'How about rice and steamed broccoli tonight? It will take about thirty minutes.', ts: 0 } },
  { at: 6900, status: 'speaking' },
  { at: 10100, status: 'listening' },
  { at: 10600, status: 'error' },
];

const TOTAL_MS = 10600;

export function runDemoCall(events: DemoEvents): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let step = 0;
  let stopped = false;
  const startedAt = Date.now();

  const levelTimer = setInterval(() => {
    if (stopped) return;
    step += 1;
    const elapsed = Date.now() - startedAt;
    const speaking = (elapsed >= 1600 && elapsed < 4700) || (elapsed >= 6900 && elapsed < 10100);
    if (speaking) {
      events.onAgentLevel(speakPattern(step));
    } else {
      events.onAgentLevel(0.01);
    }
    // Mic: gentle level only while "listening" gaps.
    events.onMicLevel(0.05 + 0.05 * Math.abs(Math.sin(step * 0.4)));
  }, 80);

  for (const item of SCRIPT) {
    timers.push(setTimeout(() => {
      if (stopped) return;
      if (item.status) events.onStatus(item.status);
      if (item.caption) {
        events.onCaption({ ...item.caption, ts: Date.now() });
      }
    }, item.at));
  }

  return () => {
    stopped = true;
    clearInterval(levelTimer);
    timers.forEach(clearTimeout);
  };
}

export { TOTAL_MS };
