import { playAudioBytesWithStopper } from '@/voice/output/playAudioBytesWithStopper';
import { createStoppableSpeech } from '@/voice/output/stoppableSpeech';
import { batchSpeechForSynthesis } from '@/voice/output/TtsChunker';
import { getNovaVoicePrefs } from '@/voice/nova/novaVoicePrefs';
import type { VoicePlaybackStopperRegistrar } from '@/voice/runtime/VoicePlaybackController';

export async function speakBufferedSpeech(opts: {
  input: string;
  format: 'mp3' | 'wav';
  readAloudChunkChars?: number;
  maxInputUtf8Bytes?: number;
  registerPlaybackStopper: VoicePlaybackStopperRegistrar;
  fetchAudio: (input: string, signal: AbortSignal) => Promise<ArrayBuffer>;
}): Promise<void> {
  const speech = createStoppableSpeech(opts.registerPlaybackStopper);
  try {
    // Nova: with sentence streaming on, each sentence is its own request and the next one is
    // synthesized while the current one plays, so playback starts after the first sentence.
    const sentenceStreaming = getNovaVoicePrefs().sentenceStreaming;
    const batches = batchSpeechForSynthesis(opts.input, {
      maxInputUtf8Bytes: opts.maxInputUtf8Bytes,
      grouping: opts.readAloudChunkChars === undefined
        ? undefined
        : { maxChars: opts.readAloudChunkChars, mode: sentenceStreaming ? 'sentence' : 'early-start' },
    });
    const prefetch = sentenceStreaming && batches.length > 1;
    let pending: Promise<ArrayBuffer> | null = null;
    for (let index = 0; index < batches.length; index += 1) {
      if (speech.signal.aborted) return;
      const current = pending ?? opts.fetchAudio(batches[index]!, speech.signal);
      pending = null;
      const bytes = await current;
      if (speech.signal.aborted) return;
      if (prefetch && index + 1 < batches.length) {
        pending = opts.fetchAudio(batches[index + 1]!, speech.signal);
        // Rejections are observed when awaited; avoid an unhandled rejection if playback stops first.
        pending.catch(() => {});
      }
      await playAudioBytesWithStopper({
        bytes,
        format: opts.format,
        registerPlaybackStopper: speech.registerPlayback,
      });
    }
  } catch (error) {
    if (!speech.signal.aborted) throw error;
  } finally {
    speech.dispose();
  }
}
