import { Platform } from 'react-native';

import type { DeviceSttController } from '@/voice/input/DeviceSttController';

import { startNovaAppleSpeech, type NovaAppleSpeech } from './novaAppleSpeech';

type StatePatch = {
  status?: 'idle' | 'recording' | 'transcribing' | 'sending' | 'speaking' | 'error';
  sessionId?: string | null;
  error?: string | null;
};

type Handle = {
  sessionId: string;
  speech: NovaAppleSpeech | null;
  finalText: string | null;
  waiters: Array<(text: string) => void>;
};

/** How long `stop` waits for the final text (the engine delivers within 3 s). */
const FINAL_WAIT_MS = 5_000;

/**
 * Nova: Fred's dictation as the voice input of a session (same contract as the device recognizer).
 * Live text goes to the composer; on Mac, Fred's end of speech sends the turn on its own, on the
 * iPhone the turn is sent by tapping again (push to talk).
 */
export function createNovaAppleSttController(deps: Readonly<{
  setState: (patch: StatePatch) => void;
  canAutoStopTurn: (sessionId: string) => boolean;
  onAutoStopTurn: (sessionId: string) => void;
  onTranscript: (sessionId: string, transcript: string) => void;
  autoEnd?: boolean;
}>): DeviceSttController {
  const autoEnd = deps.autoEnd ?? Platform.OS === 'web';
  let handle: Handle | null = null;
  let handsFreeSessionId: string | null = null;

  const settle = (current: Handle, text: string) => {
    if (current.finalText !== null) return;
    current.finalText = text;
    current.waiters.splice(0).forEach((resolve) => resolve(text));
  };

  const start = async (sessionId: string) => {
    handle?.speech?.cancel();
    const current: Handle = { sessionId, speech: null, finalText: null, waiters: [] };
    handle = current;
    try {
      current.speech = await startNovaAppleSpeech({
        autoEnd,
        onPartial: (text) => {
          if (handle === current) deps.onTranscript(sessionId, text);
        },
        onFinal: (text) => {
          const stopping = current.waiters.length > 0;
          settle(current, text);
          // Fred's end of speech finished on its own: send the turn.
          if (!stopping && handle === current && deps.canAutoStopTurn(sessionId)) deps.onAutoStopTurn(sessionId);
        },
      });
    } catch (error) {
      if (handle === current) handle = null;
      deps.setState({ status: 'idle', sessionId: null, error: 'device_stt_start_failed' });
      throw error;
    }
    if (handle === current) deps.setState({ status: 'recording', sessionId, error: null });
  };

  const stop = async (sessionId: string): Promise<string> => {
    const current = handle;
    if (!current || current.sessionId !== sessionId) return '';
    const text = current.finalText ?? await new Promise<string>((resolve) => {
      current.waiters.push(resolve);
      current.speech?.finish();
      setTimeout(() => settle(current, ''), FINAL_WAIT_MS);
    });
    if (handle === current) handle = null;
    return text.trim();
  };

  return {
    start,
    stop,
    setHandsFreeSession: (sessionId) => {
      handsFreeSessionId = sessionId;
    },
    clearHandsFreeSession: (sessionId) => {
      if (sessionId && handsFreeSessionId && handsFreeSessionId !== sessionId) return;
      handsFreeSessionId = null;
    },
    isHandsFreeSession: (sessionId) => handsFreeSessionId === sessionId,
  };
}
