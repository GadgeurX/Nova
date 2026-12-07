import { signalerLectureNova } from '@/nova/ecoute/novaEcouteSignaux';
import type { StoppableSpeech } from '@/voice/output/stoppableSpeech';
import type { VoicePlaybackStopperRegistrar } from '@/voice/runtime/VoicePlaybackController';

/**
 * Nova: plays synthesized sentences one after the other, with the protections a long reply needs.
 *
 * - A sentence without any letter (a table rule `|---|`, stray punctuation) is never sent: some
 *   servers answer it with an empty body, which the audio decoder rejects or never finishes.
 * - The next sentence is synthesized while the current one plays (one request ahead, no more).
 * - A sentence whose synthesis fails or comes back empty is skipped; the reply goes on.
 * - Playback has a watchdog: a sentence that never reports its end (a suspended AudioContext, a
 *   decoder that hangs) is stopped and the queue moves on, so the voice state cannot stay
 *   "speaking" forever.
 * Only when every sentence failed is the last error thrown, for the caller to report once.
 */
export type NovaSpeechQueueOptions = Readonly<{
  batches: readonly string[];
  speech: StoppableSpeech;
  fetchAudio: (input: string, signal: AbortSignal) => Promise<ArrayBuffer>;
  play: (bytes: ArrayBuffer, registerPlayback: VoicePlaybackStopperRegistrar) => Promise<void>;
  /** Upper bound for one sentence's playback (default from its length). */
  playbackTimeoutMs?: (input: string) => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}>;

export function hasSpeakableLetters(text: string): boolean {
  return /\p{L}/u.test(text);
}

/** Generous: about 6 characters per second of speech, plus decoding and start-up time. */
export function defaultNovaPlaybackTimeoutMs(input: string): number {
  return 8_000 + input.length * 160;
}

/** Nova (Mac) : l'écoute ambiante sait quand Nova parle et ce qu'elle dit (pour écarter son écho). */
export async function speakNovaSpeechQueue(opts: NovaSpeechQueueOptions): Promise<void> {
  const texte = opts.batches.map((batch) => batch.trim()).filter(hasSpeakableLetters).join(' ');
  if (!texte) return playNovaSpeechQueue(opts);
  signalerLectureNova(true, texte);
  try {
    await playNovaSpeechQueue(opts);
  } finally {
    signalerLectureNova(false);
  }
}

async function playNovaSpeechQueue(opts: NovaSpeechQueueOptions): Promise<void> {
  const schedule = opts.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const unschedule = opts.clearTimeout ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const timeoutFor = opts.playbackTimeoutMs ?? defaultNovaPlaybackTimeoutMs;
  const sentences = opts.batches.map((batch) => batch.trim()).filter(hasSpeakableLetters);
  const { speech } = opts;

  const request = (input: string): Promise<ArrayBuffer> => {
    const pending = opts.fetchAudio(input, speech.signal);
    // Observed when awaited; avoids an unhandled rejection if playback stops first.
    pending.catch(() => {});
    return pending;
  };

  let failures = 0;
  let lastError: unknown = null;
  let next: Promise<ArrayBuffer> | null = sentences.length > 0 ? request(sentences[0]!) : null;

  for (let index = 0; index < sentences.length; index += 1) {
    if (speech.signal.aborted) return;
    const current = next!;
    let bytes: ArrayBuffer;
    try {
      bytes = await current;
    } catch (error) {
      if (speech.signal.aborted) return;
      failures += 1;
      lastError = error;
      next = index + 1 < sentences.length ? request(sentences[index + 1]!) : null;
      continue;
    }
    if (speech.signal.aborted) return;
    next = index + 1 < sentences.length ? request(sentences[index + 1]!) : null;
    if (bytes.byteLength === 0) {
      failures += 1;
      lastError = new Error('tts_empty_audio');
      continue;
    }

    let stopCurrent: (() => void) | null = null;
    const registerPlayback: VoicePlaybackStopperRegistrar = (stopper) => {
      stopCurrent = stopper;
      const unregister = speech.registerPlayback(stopper);
      return () => {
        if (stopCurrent === stopper) stopCurrent = null;
        unregister();
      };
    };
    let watchdog: unknown = null;
    try {
      await Promise.race([
        opts.play(bytes, registerPlayback),
        new Promise<void>((resolve) => {
          watchdog = schedule(() => {
            const stopper: (() => void) | null = stopCurrent;
            stopper?.();
            resolve();
          }, timeoutFor(sentences[index]!));
        }),
      ]);
    } catch (error) {
      if (speech.signal.aborted) return;
      failures += 1;
      lastError = error;
    } finally {
      if (watchdog !== null) unschedule(watchdog);
    }
  }

  if (sentences.length > 0 && failures === sentences.length) {
    throw lastError instanceof Error ? lastError : new Error('tts_failed');
  }
}
