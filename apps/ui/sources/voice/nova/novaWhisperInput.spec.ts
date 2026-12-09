import { describe, expect, it } from 'vitest';

import { createNovaWhisperInput } from './novaWhisperInput';
import type { NovaMicCapture } from './novaWebMicCapture';
import type { NovaVoicePrefs } from './novaVoicePrefs';

const prefs: NovaVoicePrefs = {
  sttEngine: 'settings',
  speechVoiceProcessing: true,
  speechTerms: '',
  speechCorrections: '',
  agentWakeWord: false,
  speechPauseMs: 3000,
  liveText: false,
  whisperHandsFree: true,
  silenceMs: 800,
  voiceInterrupt: false,
  speechMode: 'summary',
  voixNova: 'auto',
};

/** A fake microphone (the genuine platform boundary): the test drives its levels. */
function createFakeMic() {
  let onLevel: ((level: number, nowMs: number) => void) | undefined;
  let cancelled = false;
  const capture: NovaMicCapture = {
    mimeType: 'audio/mp4',
    snapshot: () => new Blob(['a'], { type: 'audio/mp4' }),
    stop: async () => new Blob(['audio'], { type: 'audio/mp4' }),
    cancel: () => {
      cancelled = true;
    },
  };
  return {
    startCapture: async (opts: { onLevel?: (level: number, nowMs: number) => void }) => {
      onLevel = opts.onLevel;
      return capture;
    },
    speak: (level: number, fromMs: number, toMs: number) => {
      for (let at = fromMs; at < toMs; at += 50) onLevel?.(level, at);
    },
    wasCancelled: () => cancelled,
  };
}

describe('createNovaWhisperInput', () => {
  it('ends a hands-free turn by itself after the silence delay', async () => {
    const mic = createFakeMic();
    const autoStops: string[] = [];
    const input = createNovaWhisperInput({
      getPrefs: () => prefs,
      transcribeSnapshot: async () => null,
      onPartial: () => {},
      canAutoStopTurn: () => true,
      onAutoStopTurn: (sessionId) => autoStops.push(sessionId),
      startCapture: mic.startCapture as never,
      isCaptureSupported: () => true,
    });
    input.setHandsFreeSession('s1');
    await input.start('s1');
    mic.speak(0.003, 0, 500);
    mic.speak(0.1, 500, 2_000);
    expect(autoStops).toEqual([]);
    mic.speak(0.003, 2_000, 3_000);
    expect(autoStops).toEqual(['s1']);
    const blob = await input.stop('s1');
    expect(blob?.size).toBeGreaterThan(0);
  });

  it('does not end the turn by itself in push-to-talk, and drops a capture without speech', async () => {
    const mic = createFakeMic();
    const autoStops: string[] = [];
    const input = createNovaWhisperInput({
      getPrefs: () => prefs,
      transcribeSnapshot: async () => null,
      onPartial: () => {},
      canAutoStopTurn: () => true,
      onAutoStopTurn: (sessionId) => autoStops.push(sessionId),
      startCapture: mic.startCapture as never,
      isCaptureSupported: () => true,
    });
    await input.start('s1');
    mic.speak(0.1, 0, 1_000);
    mic.speak(0.003, 1_000, 3_000);
    expect(autoStops).toEqual([]);
    expect(await input.stop('s1')).not.toBeNull();

    await input.start('s1');
    mic.speak(0.003, 0, 3_000);
    // Whisper invents text on silence: a capture that heard no speech sends nothing.
    expect(await input.stop('s1')).toBeNull();
  });

  it('sends live partials once speech started', async () => {
    const mic = createFakeMic();
    const partials: string[] = [];
    const input = createNovaWhisperInput({
      getPrefs: () => ({ ...prefs, liveText: true }),
      transcribeSnapshot: async () => 'bonjour',
      onPartial: (_sessionId, text) => partials.push(text),
      canAutoStopTurn: () => true,
      onAutoStopTurn: () => {},
      startCapture: mic.startCapture as never,
      isCaptureSupported: () => true,
    });
    await input.start('s1');
    mic.speak(0.1, 0, 300);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(partials).toEqual(['bonjour']);
    input.cancel();
    expect(mic.wasCancelled()).toBe(true);
  });
});
