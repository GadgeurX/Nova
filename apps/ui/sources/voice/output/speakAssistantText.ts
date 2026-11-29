import type { VoicePlaybackStopperRegistrar } from '@/voice/runtime/VoicePlaybackController';
import { VoiceLocalTtsSchema } from '@/sync/domains/settings/voiceLocalTtsSettings';
import { speakWithLocalTtsProvider } from '@/voice/backends/tts/runtime';
import { patchLocalVoiceState, resolveLocalVoiceError } from '@/voice/local/localVoiceState';
import { stopReadAloud } from '@/voice/local/readAloudState';
import { resolveLocalVoiceAdapterSettings } from '@/voice/local/localVoiceSettings';
import { resolveStreamingTtsChunkChars } from '@/voice/output/TtsChunker';
import { toSpeechText, type SpeechTextContext } from '@/voice/output/speechText';
import { isNovaSpeechPipelineEnabled } from '@/voice/nova/novaVoicePrefs';
import { prepareNovaFullSpeech } from '@/voice/nova/novaSpokenSummary';

/**
 * Canonical entry for speaking assistant text in local voice. Normalizes markdown into speakable
 * text, routes to the configured provider, and reports provider failures as `tts_failed` in the
 * local voice state. A deliberate stop is not a failure. Never rejects: resolves `false` when the
 * provider failed (already reported) and `true` otherwise, so callers can skip the rest of a reply.
 */
export async function speakAssistantText(params: {
  text: string;
  speechTextContext?: SpeechTextContext;
  settings: any;
  networkTimeoutMs: number;
  registerPlaybackStopper: VoicePlaybackStopperRegistrar;
  onSpeaking: () => void;
  purpose?: 'read-aloud';
}): Promise<boolean> {
  // Nova: code blocks and tables are never read (they stay on screen).
  const source = isNovaSpeechPipelineEnabled() ? prepareNovaFullSpeech(params.text) : params.text;
  const spoken = toSpeechText(source, params.speechTextContext);
  if (!spoken) return true;
  if (params.purpose !== 'read-aloud') stopReadAloud();

  const { config } = resolveLocalVoiceAdapterSettings(params.settings);

  let providerLabel = 'unknown';
  try {
    const tts = VoiceLocalTtsSchema.parse(config?.tts ?? {});
    providerLabel = tts.provider;
    await speakWithLocalTtsProvider({
      text: spoken,
      readAloudChunkChars: params.purpose === 'read-aloud'
        ? resolveStreamingTtsChunkChars(config?.streaming?.ttsChunkChars)
        : undefined,
      settings: params.settings,
      tts,
      networkTimeoutMs: params.networkTimeoutMs,
      registerPlaybackStopper: params.registerPlaybackStopper,
      onSpeaking: params.onSpeaking,
    });
    return true;
  } catch (error) {
    console.warn(`[voice/tts] ${providerLabel} speech failed`, error instanceof Error ? error.message : error);
    patchLocalVoiceState(resolveLocalVoiceError(error, 'tts_failed'));
    return false;
  }
}
