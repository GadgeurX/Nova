/**
 * Nova: which speech-to-text runs a voice turn. Fred's dictation (Apple, on device) when it is chosen;
 * if it is chosen but cannot run, the turn fails with a visible error instead of silently using the
 * voice settings' provider (which may be an unconfigured Whisper).
 */
export type NovaSttRouting<P extends string> =
  | Readonly<{ kind: 'provider'; provider: P | 'device' }>
  | Readonly<{ kind: 'error'; code: 'nova_apple_speech_unavailable' }>;

export function resolveNovaSttRouting<P extends string>(params: Readonly<{
  appleSelected: boolean;
  appleAvailable: boolean;
  settingsProvider: P;
}>): NovaSttRouting<P> {
  if (!params.appleSelected) return { kind: 'provider', provider: params.settingsProvider };
  if (params.appleAvailable) return { kind: 'provider', provider: 'device' };
  return { kind: 'error', code: 'nova_apple_speech_unavailable' };
}
