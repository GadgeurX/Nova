import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeechOptions, Voice } from 'expo-speech';

// Boundaries only: Apple's speech synthesis through expo-speech (iPhone) and the network (fetch).
const speech = vi.hoisted(() => ({
  voices: [] as Voice[],
  speak: vi.fn<(text: string, options?: SpeechOptions) => void>(),
  stop: vi.fn<() => void>(),
}));
vi.mock('expo-speech', () => ({
  speak: (text: string, options?: SpeechOptions) => speech.speak(text, options),
  stop: () => speech.stop(),
  getAvailableVoicesAsync: async () => speech.voices,
}));
vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock({ Platform: { OS: 'ios' } });
});

const PREMIUM = 'com.apple.voice.premium.fr-FR.Amelie';
const KOKORO_TTS = {
  provider: 'openai_compat',
  openaiCompat: { baseUrl: 'https://pc.example/tts/v1', apiKey: null, model: 'tts-1', voice: 'ff_siwis', format: 'mp3' },
};
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockRejectedValue(new Error('offline'));
  speech.speak.mockReset().mockImplementation((_text, options) => options?.onDone?.());
  speech.stop.mockReset();
  speech.voices = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function speak(text: string, registerPlaybackStopper = (_s: () => void) => () => {}) {
  const { speakAssistantText } = await import('@/voice/output/speakAssistantText');
  return await speakAssistantText({
    text,
    settings: { voice: { providerId: 'local_conversation', adapters: { local_conversation: { tts: KOKORO_TTS } } } },
    networkTimeoutMs: 15000,
    registerPlaybackStopper,
    onSpeaking: vi.fn(),
  });
}

describe("Nova's voice", () => {
  it('speaks with the installed Premium voice instead of Kokoro, and tells the listening Nova speaks', async () => {
    speech.voices = [
      { identifier: 'com.apple.voice.compact.fr-FR.Thomas', name: 'Thomas', quality: 'Default', language: 'fr-FR' } as Voice,
      { identifier: PREMIUM, name: 'Amélie', quality: 'Default', language: 'fr-FR' } as Voice,
    ];
    const signaux = await import('@/nova/ecoute/novaEcouteSignaux');
    const lecture = vi.spyOn(signaux, 'signalerLectureNova');

    expect(await speak('Tout est vert.')).toBe(true);

    expect(speech.speak).toHaveBeenCalledWith('Tout est vert.', expect.objectContaining({ voice: PREMIUM }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lecture.mock.calls).toEqual([[true, 'Tout est vert.'], [false]]);
  });

  it('goes back to Kokoro when no Premium voice is installed', async () => {
    speech.voices = [{ identifier: 'com.apple.voice.compact.fr-FR.Thomas', name: 'Thomas', quality: 'Default', language: 'fr-FR' } as Voice];
    await speak('Tout est vert.');
    expect(speech.speak).not.toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://pc.example/tts/v1');
  });

  it('logs a failing Apple voice and reports it, with no other voice taking over', async () => {
    speech.voices = [{ identifier: PREMIUM, name: 'Amélie', quality: 'Default', language: 'fr-FR' } as Voice];
    speech.speak.mockImplementation((_text, options) => options?.onError?.(new Error('synthesizer unavailable')));
    const diag = vi.spyOn(await import('@/voice/nova/fred/novaAppleSpeech'), 'novaSpeechDiag');

    expect(await speak('Tout est vert.')).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(diag.mock.calls.map(([line]) => line).join('\n')).toContain(`Apple voice ${PREMIUM} failed: synthesizer unavailable`);
  });

  it('stops when the user speaks over it (the playback stopper)', async () => {
    speech.voices = [{ identifier: PREMIUM, name: 'Amélie', quality: 'Default', language: 'fr-FR' } as Voice];
    let options: SpeechOptions | undefined;
    speech.speak.mockImplementation((_text, o) => { options = o; });
    speech.stop.mockImplementation(() => options?.onStopped?.());
    let stopper: (() => void) | null = null;
    const parole = speak('Une longue réponse.', (s) => { stopper = s; return () => { stopper = null; }; });
    // The first import of the speech stack can take seconds on a loaded machine.
    await vi.waitFor(() => expect(stopper).not.toBeNull(), { timeout: 20_000 });
    stopper!();
    expect(await parole).toBe(true);
    expect(speech.stop).toHaveBeenCalled();
  });
});
