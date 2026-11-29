import { playAudioBytesWithStopper } from '@/voice/output/playAudioBytesWithStopper';
import { createStoppableSpeech } from '@/voice/output/stoppableSpeech';
import { batchSpeechForSynthesis } from '@/voice/output/TtsChunker';
import { isNovaSpeechPipelineEnabled } from '@/voice/nova/novaVoicePrefs';
import { NOVA_SENTENCE_MAX_CHARS } from '@/voice/nova/novaSpokenSummary';
import { speakNovaSpeechQueue } from '@/voice/nova/novaSpeechQueue';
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
    // Nova: when its speech pipeline is on, one request per sentence, played by a protected queue
    // (novaSpeechQueue.ts). Otherwise Happier's original loop below runs unchanged.
    if (isNovaSpeechPipelineEnabled()) {
      await speakNovaSpeechQueue({
        batches: batchSpeechForSynthesis(opts.input, {
          maxInputUtf8Bytes: opts.maxInputUtf8Bytes,
          grouping: { maxChars: opts.readAloudChunkChars ?? NOVA_SENTENCE_MAX_CHARS, mode: 'sentence' },
        }),
        speech,
        fetchAudio: opts.fetchAudio,
        play: (bytes, registerPlayback) => playAudioBytesWithStopper({ bytes, format: opts.format, registerPlaybackStopper: registerPlayback }),
      });
      return;
    }
    const batches = batchSpeechForSynthesis(opts.input, {
      maxInputUtf8Bytes: opts.maxInputUtf8Bytes,
      grouping: opts.readAloudChunkChars === undefined
        ? undefined
        : { maxChars: opts.readAloudChunkChars, mode: 'early-start' },
    });
    for (const input of batches) {
      if (speech.signal.aborted) return;
      const bytes = await opts.fetchAudio(input, speech.signal);
      if (speech.signal.aborted) return;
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
