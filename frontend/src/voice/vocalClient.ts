// Vocal Bridge client wrapper (speech-to-text/TTS + turn-taking only).
//
// Ember rules: every answer's content comes from Muse Ember via
// POST /api/voice/turn. This wrapper never invents answers — the
// agent's `query_agent` question is relayed to Ember and the returned
// text is handed back to the voice agent to speak.
//
// Audio levels: the SDK has no level events, so we tap the LiveKit
// room's remote (agent) and local (mic) MediaStreamTracks with
// analyser nodes (see levelMeter.ts).

import { VocalBridge, ConnectionState, type TranscriptEntry } from '@vocalbridgeai/sdk';
import type { Room, RemoteParticipant } from 'livekit-client';
import { attachLevelMeter } from './levelMeter';
import * as api from '../api';

export type VoiceStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';
export type VoiceCaption = { role: 'user' | 'agent'; text: string; ts: number };

export type VoiceCallEvents = {
  onStatus: (status: VoiceStatus) => void;
  onCaption: (caption: VoiceCaption) => void;
  onAgentLevel: (level: number) => void;
  onMicLevel: (level: number) => void;
  onMuted: (muted: boolean) => void;
  onError: (message: string) => void;
  /** Ember turn cost for this call (running total display). */
  onTurnCost?: (costUsd: number) => void;
};

export class VoiceStartError extends Error {
  kind: 'missing' | 'mic' | 'connect';
  constructor(kind: 'missing' | 'mic' | 'connect', message: string) {
    super(message);
    this.kind = kind;
  }
}

export type VoiceCall = {
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  toggleMic: () => Promise<void>;
  isMuted: () => boolean;
};

const CONNECT_TIMEOUT_MS = 20000;

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/NotAllowed|Permission denied|mic/i.test(msg)) {
    return 'Microphone access was blocked. Allow the mic for this site, then try again.';
  }
  if (/token|Vocal Bridge/i.test(msg)) {
    return 'Voice needs the Vocal Bridge connection. Add it in Settings → Connections.';
  }
  return 'Voice connection failed. Check your network and try again.';
}

function findRemoteAudio(room: Room | null): MediaStreamTrack | null {
  if (!room) return null;
  let found: MediaStreamTrack | null = null;
  room.remoteParticipants.forEach((p: RemoteParticipant) => {
    if (found) return;
    p.audioTrackPublications.forEach((pub) => {
      if (!found && pub.audioTrack?.mediaStreamTrack) {
        found = pub.audioTrack.mediaStreamTrack as MediaStreamTrack;
      }
    });
  });
  return found;
}

function findLocalAudio(room: Room | null): MediaStreamTrack | null {
  if (!room) return null;
  let found: MediaStreamTrack | null = null;
  room.localParticipant.audioTrackPublications.forEach((pub) => {
    if (!found && pub.audioTrack?.mediaStreamTrack) {
      found = pub.audioTrack.mediaStreamTrack as MediaStreamTrack;
    }
  });
  return found;
}

async function waitForTrack(roomFn: () => Room | null, find: (r: Room | null) => MediaStreamTrack | null, timeoutMs = 15000): Promise<MediaStreamTrack | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const track = find(roomFn());
    if (track) return track;
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

export function createVoiceCall(chatId: number, events: VoiceCallEvents): VoiceCall {
  const vb = new VocalBridge({
    auth: { tokenUrl: '/api/voice/token', body: { participant_name: 'User' } },
    participantName: 'User',
  });
  let muted = false;
  let agentMeter: { stop: () => void } | null = null;
  let micMeter: { stop: () => void } | null = null;
  let lastTranscriptKey = '';

  const startMeters = async () => {
    const roomFn = () => vb.room;
    const remote = await waitForTrack(roomFn, findRemoteAudio);
    if (remote) {
      agentMeter = attachLevelMeter(remote, events.onAgentLevel);
    }
    const local = await waitForTrack(roomFn, findLocalAudio, 5000);
    if (local) {
      micMeter = attachLevelMeter(local, events.onMicLevel);
    }
  };

  vb.on('transcript', (entry: TranscriptEntry) => {
    const key = `${entry.role}:${entry.text}`;
    if (key === lastTranscriptKey) return;
    lastTranscriptKey = key;
    events.onCaption({ role: entry.role, text: entry.text, ts: Date.now() });
  });
  vb.on('connectionStateChanged', (state: ConnectionState) => {
    if (state === ConnectionState.Connected) {
      events.onStatus('listening');
      void startMeters();
    } else if (state === ConnectionState.Disconnected) {
      events.onStatus('error');
    } else if (state === ConnectionState.Reconnecting) {
      events.onStatus('connecting');
    }
  });
  vb.on('microphoneChanged', (enabled: boolean) => {
    muted = !enabled;
    events.onMuted(muted);
  });
  vb.on('error', (err: { message?: string } | Error) => {
    events.onError(friendlyError(err));
  });

  // The voice agent asks us; Ember answers. The returned text is what
  // the voice agent speaks — no content is generated here.
  vb.onAIAgentQuery(async (query: string) => {
    events.onStatus('thinking');
    try {
      const res = await api.postVoiceTurn(chatId, query);
      if (!res.text) throw new Error('empty voice turn');
      events.onTurnCost?.(Number(res.cost_usd) || 0);
      events.onCaption({ role: 'user', text: query, ts: Date.now() });
      events.onStatus('speaking');
      return res.text;
    } catch {
      events.onError('I could not reach Little Muse. Please try again.');
      return 'Sorry, I could not reach Little Muse just now. Please try again.';
    }
  });

  let connectPromise: Promise<void> | null = null;

  const connect = (): Promise<void> => {
    if (connectPromise) return connectPromise;
    connectPromise = (async () => {
      events.onStatus('connecting');
      // Mic preflight so a denial reports the friendly message before
      // any token/network work.
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        throw new VoiceStartError('mic', 'Microphone access was blocked. Allow the mic for this site, then try again.');
      }
      // Fail fast when the connector is missing (friendly 503 from the
      // backend) instead of waiting on the SDK's retry loop.
      try {
        const res = await api.getVoiceToken('User');
        if ((res as { error?: string }).error) {
          throw new Error(String((res as { error?: string }).error));
        }
      } catch (e) {
        if (e instanceof VoiceStartError) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        if (/Voice needs|Vocal Bridge/.test(msg)) {
          throw new VoiceStartError('missing', 'Voice needs the Vocal Bridge connection.');
        }
        throw new VoiceStartError('connect', friendlyError(e));
      }
      try {
        await Promise.race([
          vb.connect(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Voice connection timed out.')), CONNECT_TIMEOUT_MS)),
        ]);
      } catch (e) {
        if (e instanceof VoiceStartError) throw e;
        throw new VoiceStartError('connect', friendlyError(e));
      }
      events.onStatus('listening');
    })();
    return connectPromise;
  };

  const disconnect = async (): Promise<void> => {
    agentMeter?.stop();
    micMeter?.stop();
    agentMeter = micMeter = null;
    try { await vb.disconnect(); } catch { /* ignore */ }
    connectPromise = null;
    lastTranscriptKey = '';
  };

  const toggleMic = async (): Promise<void> => {
    await vb.toggleMicrophone();
  };

  return { connect, disconnect, toggleMic, isMuted: () => muted };
}
