import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Boundaries only: platform (react-native), audio player (expo-audio), file system and network.
vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock({ Platform: { OS: 'ios' } });
});

vi.mock('expo-file-system', async () => {
  const { createExpoFileSystemMock } = await import('@/dev/testkit/mocks/expoFileSystem');
  return createExpoFileSystemMock().module;
});

const players = vi.hoisted(() => [] as Array<{ finish: () => void }>);
vi.mock('expo-audio', () => ({
  createAudioPlayer: () => {
    let listener: ((status: unknown) => void) | null = null;
    const player = {
      addListener: (_event: string, cb: (status: unknown) => void) => {
        listener = cb;
        return { remove() {} };
      },
      play: () => {},
      pause: () => {},
      remove() {},
    };
    players.push({ finish: () => listener?.({ didJustFinish: true }) });
    return player;
  },
}));

import { speakAssistantText } from '@/voice/output/speakAssistantText';
import { setNovaVoicePrefs } from '@/voice/nova/novaVoicePrefs';

const fetchMock = vi.fn<typeof fetch>();

function settings() {
  return {
    voice: {
      providerId: 'local_conversation',
      adapters: {
        local_conversation: {
          tts: {
            provider: 'openai_compat',
            openaiCompat: { baseUrl: 'https://tts.test/v1', apiKey: null, model: 'tts-1', voice: 'fr-FR-HenriNeural', format: 'mp3' },
          },
        },
      },
    },
  };
}

function requestedInputs(): string[] {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body ?? '{}')).input as string);
}

beforeEach(() => {
  players.length = 0;
  fetchMock.mockReset().mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Nova sentence-by-sentence replies', () => {
  const reply = 'Bonjour Romain. La build est terminée. Tout est vert.';

  it('synthesizes the first sentence alone and the next one while it plays', async () => {
    setNovaVoicePrefs({ speechMode: 'full' });
    const speaking = speakAssistantText({
      text: reply,
      settings: settings(),
      networkTimeoutMs: 5_000,
      registerPlaybackStopper: () => () => {},
      onSpeaking: () => {},
    });
    await vi.waitFor(() => expect(players).toHaveLength(1));
    expect(requestedInputs()[0]).toBe('Bonjour Romain.');
    // The second request is already out while the first sentence is still playing.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    for (let index = 0; index < 3; index += 1) {
      await vi.waitFor(() => expect(players).toHaveLength(index + 1));
      players[index]!.finish();
    }
    await expect(speaking).resolves.toBe(true);
    expect(requestedInputs()).toEqual(['Bonjour Romain.', 'La build est terminée.', 'Tout est vert.']);
  });

  it('keeps Happier\'s single request in the original mode', async () => {
    setNovaVoicePrefs({ speechMode: 'original' });
    const speaking = speakAssistantText({
      text: reply,
      settings: settings(),
      networkTimeoutMs: 5_000,
      registerPlaybackStopper: () => () => {},
      onSpeaking: () => {},
    });
    await vi.waitFor(() => expect(players).toHaveLength(1));
    players[0]!.finish();
    await expect(speaking).resolves.toBe(true);
    expect(requestedInputs()).toEqual([reply]);
  });

  it('reads a long markdown reply without code, tables or letterless sentences, and skips a failed sentence', async () => {
    setNovaVoicePrefs({ speechMode: 'full' });
    const longReply = [
      '## Résumé',
      '',
      "J'ai corrigé le bug de connexion.",
      '',
      '| Fichier | Statut |',
      '|---|---|',
      '| auth.ts | modifié |',
      '',
      '```ts',
      'export const x = 1;',
      '```',
      '',
      `${'Une longue phrase sans point qui continue encore et encore avec des virgules, '.repeat(20)}fin.`,
      '',
      'Veux-tu que je déploie ?',
    ].join('\n');
    let call = 0;
    fetchMock.mockImplementation(async () => {
      call += 1;
      // The second sentence fails on the server: it is skipped, the reply goes on.
      if (call === 2) return new Response('boom', { status: 500 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    });
    const speaking = speakAssistantText({
      text: longReply,
      settings: settings(),
      networkTimeoutMs: 5_000,
      registerPlaybackStopper: () => () => {},
      onSpeaking: () => {},
    });
    let finished = 0;
    while (!(await Promise.race([speaking.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 20))]))) {
      while (finished < players.length) players[finished++]!.finish();
    }
    await expect(speaking).resolves.toBe(true);
    const inputs = requestedInputs();
    expect(inputs.every((input) => /\p{L}/u.test(input))).toBe(true);
    expect(inputs.some((input) => input.includes('|'))).toBe(false);
    expect(inputs.some((input) => input.includes('export const'))).toBe(false);
    expect(inputs).toContain("J'ai mis le code à l'écran.");
    expect(Math.max(...inputs.map((input) => input.length))).toBeLessThanOrEqual(200);
    expect(inputs.at(-1)).toBe('Veux-tu que je déploie ?');
  });
});
