import { describe, expect, it, vi } from 'vitest';

import { NOVA_EDGE_TTS, NOVA_WHISPER_STT, isNovaEdgeTts, withNovaTtsDefault } from './novaVoiceDefaults';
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

describe('Nova voice defaults in a Nova build', () => {
  it('starts a blank account on the Nova local voice: French, Whisper STT, Edge TTS, agent mode', async () => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    try {
      const { voiceSettingsParse } = await import('./voiceSettings');
      const voice = voiceSettingsParse(undefined);
      expect(voice.providerId).toBe('local_conversation');
      expect(voice.assistantLanguage).toBe('fr-FR');
      const local = voice.adapters.local_conversation;
      expect(local.conversationMode).toBe('agent');
      expect(local.stt.provider).toBe('openai_compat');
      expect(local.stt.openaiCompat.baseUrl).toBe(NOVA_WHISPER_STT.baseUrl);
      expect(local.stt.openaiCompat.model).toBe('whisper-1');
      expect(isNovaEdgeTts(local.tts)).toBe(true);
      expect(local.streaming).toMatchObject({ enabled: true, ttsEnabled: true, ttsChunkChars: 200 });
      expect(local.agent).toMatchObject({ voiceHomeMachine: 'DESKTOP-RNU4KGO', voiceHomeDirectory: 'C:\\Users\\romai\\assistant' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps every value the account already chose', async () => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    try {
      const { voiceSettingsParse } = await import('./voiceSettings');
      const voice = voiceSettingsParse({
        providerId: 'off',
        assistantLanguage: null,
        adapters: {
          local_conversation: {
            conversationMode: 'direct_session',
            stt: { provider: 'device' },
          },
        },
      });
      expect(voice.providerId).toBe('off');
      expect(voice.assistantLanguage).toBeNull();
      expect(voice.adapters.local_conversation.conversationMode).toBe('direct_session');
      expect(voice.adapters.local_conversation.stt.provider).toBe('device');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gives an account that never set a voice home folder the coordinator folder, but keeps a cleared one', async () => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    try {
      const { voiceSettingsParse } = await import('./voiceSettings');
      const existing = voiceSettingsParse({ adapters: { local_conversation: { agent: { stayInVoiceHome: false } } } });
      expect(existing.adapters.local_conversation.agent.voiceHomeDirectory).toBe('C:\\Users\\romai\\assistant');
      const cleared = voiceSettingsParse({ adapters: { local_conversation: { agent: { voiceHomeDirectory: null } } } });
      expect(cleared.adapters.local_conversation.agent.voiceHomeDirectory).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('changes nothing in the official Happier build', async () => {
    const { voiceSettingsParse } = await import('./voiceSettings');
    const voice = voiceSettingsParse(undefined);
    expect(voice.providerId).toBe('realtime_elevenlabs');
    expect(voice.assistantLanguage).toBeNull();
    expect(voice.adapters.local_conversation.stt.provider).toBe('device');
  });
});
