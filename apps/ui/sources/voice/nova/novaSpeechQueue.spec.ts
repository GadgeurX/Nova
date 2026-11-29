import { describe, expect, it } from 'vitest';

import { createStoppableSpeech } from '@/voice/output/stoppableSpeech';

import { speakNovaSpeechQueue } from './novaSpeechQueue';

function speech() {
  return createStoppableSpeech(() => () => {});
}

describe('speakNovaSpeechQueue', () => {
  it('stops a sentence whose playback never ends and moves on', async () => {
    const played: string[] = [];
    const stopped: string[] = [];
    await speakNovaSpeechQueue({
      batches: ['Première phrase.', 'Deuxième phrase.'],
      speech: speech(),
      fetchAudio: async (input) => new TextEncoder().encode(input).buffer as ArrayBuffer,
      play: (bytes, registerPlayback) => {
        const input = new TextDecoder().decode(bytes);
        played.push(input);
        if (input.startsWith('Première')) {
          // A decoder or suspended AudioContext that never reports the end.
          return new Promise<void>((resolve) => {
            registerPlayback(() => {
              stopped.push(input);
              resolve();
            });
          });
        }
        return Promise.resolve();
      },
      playbackTimeoutMs: () => 30,
    });
    expect(played).toEqual(['Première phrase.', 'Deuxième phrase.']);
    expect(stopped).toEqual(['Première phrase.']);
  });

  it('skips letterless and empty-audio sentences and fails only when nothing could be spoken', async () => {
    const requested: string[] = [];
    await expect(speakNovaSpeechQueue({
      batches: ['|---|---|', 'Rien.'],
      speech: speech(),
      fetchAudio: async (input) => {
        requested.push(input);
        return new ArrayBuffer(0);
      },
      play: async () => {},
    })).rejects.toThrow('tts_empty_audio');
    expect(requested).toEqual(['Rien.']);
  });

  it('keeps only one synthesis request ahead of playback', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    await speakNovaSpeechQueue({
      batches: ['Un.', 'Deux.', 'Trois.', 'Quatre.'],
      speech: speech(),
      fetchAudio: async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return new ArrayBuffer(4);
      },
      play: () => new Promise((resolve) => setTimeout(resolve, 15)),
    });
    expect(maxInFlight).toBe(1);
  });

  it('stops quietly when the user interrupts', async () => {
    let stop = () => {};
    const spoken = createStoppableSpeech((stopper) => {
      stop = stopper;
      return () => {};
    });
    let plays = 0;
    await speakNovaSpeechQueue({
      batches: ['Un.', 'Deux.', 'Trois.'],
      speech: spoken,
      fetchAudio: async () => new ArrayBuffer(4),
      play: async () => {
        plays += 1;
        // Barge-in while the first sentence plays.
        stop();
      },
    });
    expect(plays).toBe(1);
  });
});
