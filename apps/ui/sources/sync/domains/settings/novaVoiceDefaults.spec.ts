import { describe, expect, it } from 'vitest';

import { NOVA_EDGE_TTS, isNovaEdgeTts, withNovaTtsDefault } from './novaVoiceDefaults';
import { VoiceSettingsSchema } from './voiceSettings';

const factory = () => VoiceSettingsSchema.parse({}).adapters.local_conversation;

describe('withNovaTtsDefault', () => {
  it('uses the Edge voice when the stored settings hold no TTS choice', () => {
    const adapter = withNovaTtsDefault(factory(), { conversationMode: 'direct_session' }, true);
    expect(adapter.tts.provider).toBe('openai_compat');
    expect(adapter.tts.openaiCompat.baseUrl).toBe(NOVA_EDGE_TTS.baseUrl);
    expect(adapter.tts.openaiCompat.voice).toBe('fr-FR-HenriNeural');
    expect(isNovaEdgeTts(adapter.tts)).toBe(true);
  });

  it('never overrides a stored choice, the legacy shape, or the official build', () => {
    const stored = { tts: { provider: 'device' } };
    expect(withNovaTtsDefault(factory(), stored, true).tts.provider).toBe('device');
    expect(withNovaTtsDefault(factory(), { tts: { baseUrl: 'https://kokoro/v1' } }, true).tts.provider).toBe('device');
    expect(withNovaTtsDefault(factory(), null, false).tts.provider).toBe('device');
  });
});
