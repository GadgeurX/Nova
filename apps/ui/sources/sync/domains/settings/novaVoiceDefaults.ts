/**
 * Nova: default TTS of the local voice adapters in Nova builds (`EXPO_PUBLIC_NOVA_VOICE_DEFAULTS=1`).
 * Only defaults change: a TTS the user already configured (any stored `tts.provider`) is kept as is.
 * Without the build flag (official Happier) nothing changes.
 */
export const NOVA_EDGE_TTS = Object.freeze({
  baseUrl: 'https://nova.tail9bf1b2.ts.net/tts-edge/v1',
  model: 'tts-1',
  voice: 'fr-FR-HenriNeural',
  format: 'mp3' as const,
});

/** Nova Whisper STT (OpenAI compatible) on the tailnet. */
export const NOVA_WHISPER_STT = Object.freeze({
  baseUrl: 'https://nova.tail9bf1b2.ts.net/stt/v1',
  model: 'whisper-1',
});

/** Voice assistant mode and language of a Nova build. */
export const NOVA_VOICE_PROVIDER_ID = 'local_conversation' as const;
export const NOVA_VOICE_LANGUAGE = 'fr-FR';
export const NOVA_CONVERSATION_MODE = 'agent' as const;
/** The voice agent runs in the coordinator folder on the PC (its CLAUDE.md and MCP nova-sessions). */
export const NOVA_VOICE_HOME = Object.freeze({
  machine: 'DESKTOP-RNU4KGO',
  directory: 'C:\\Users\\romai\\assistant',
});

type TtsLike = {
  provider: string;
  openaiCompat: { baseUrl: string | null; model: string; voice: string; format: 'mp3' | 'wav' };
};

export function applyNovaEdgeTts<T extends TtsLike>(tts: T): T {
  return {
    ...tts,
    provider: 'openai_compat',
    openaiCompat: {
      ...tts.openaiCompat,
      baseUrl: NOVA_EDGE_TTS.baseUrl,
      model: NOVA_EDGE_TTS.model,
      voice: NOVA_EDGE_TTS.voice,
      format: NOVA_EDGE_TTS.format,
    },
  };
}

export function isNovaEdgeTts(tts: TtsLike | null | undefined): boolean {
  return tts?.provider === 'openai_compat'
    && (tts.openaiCompat.baseUrl ?? '').replace(/\/+$/u, '') === NOVA_EDGE_TTS.baseUrl
    && tts.openaiCompat.voice === NOVA_EDGE_TTS.voice;
}

function hasStoredTtsChoice(rawAdapter: unknown): boolean {
  if (!rawAdapter || typeof rawAdapter !== 'object') return false;
  const tts = (rawAdapter as Record<string, unknown>).tts;
  if (!tts || typeof tts !== 'object') return false;
  // The current shape stores `provider`; the legacy flat shape stores `baseUrl` / `useDeviceTts`.
  return ['provider', 'baseUrl', 'useDeviceTts'].some((key) => key in (tts as Record<string, unknown>));
}

export function isNovaVoiceDefaultsBuild(): boolean {
  return process.env.EXPO_PUBLIC_NOVA_VOICE_DEFAULTS === '1';
}

/** The adapter with the Nova TTS default when its stored settings hold no TTS choice. */
export function withNovaTtsDefault<A extends { tts: TtsLike }>(
  adapter: A,
  rawAdapter: unknown,
  novaBuild: boolean = isNovaVoiceDefaultsBuild(),
): A {
  if (!novaBuild || hasStoredTtsChoice(rawAdapter)) return adapter;
  return { ...adapter, tts: applyNovaEdgeTts(adapter.tts) };
}

type SttLike = {
  provider: string;
  openaiCompat: { baseUrl: string | null; model: string };
};

function hasStoredSttChoice(rawAdapter: unknown): boolean {
  if (!rawAdapter || typeof rawAdapter !== 'object') return false;
  const stt = (rawAdapter as Record<string, unknown>).stt;
  if (!stt || typeof stt !== 'object') return false;
  return ['provider', 'baseUrl', 'useDeviceStt'].some((key) => key in (stt as Record<string, unknown>));
}

/** The adapter with the Nova Whisper STT default when its stored settings hold no STT choice. */
export function withNovaSttDefault<A extends { stt: SttLike }>(
  adapter: A,
  rawAdapter: unknown,
  novaBuild: boolean = isNovaVoiceDefaultsBuild(),
): A {
  if (!novaBuild || hasStoredSttChoice(rawAdapter)) return adapter;
  return {
    ...adapter,
    stt: {
      ...adapter.stt,
      provider: 'openai_compat',
      openaiCompat: { ...adapter.stt.openaiCompat, baseUrl: NOVA_WHISPER_STT.baseUrl, model: NOVA_WHISPER_STT.model },
    },
  };
}

/** True when the stored record holds no value for `key` (only then a Nova default applies). */
export function lacksStoredValue(raw: unknown, key: string): boolean {
  return !raw || typeof raw !== 'object' || !(key in (raw as Record<string, unknown>));
}
