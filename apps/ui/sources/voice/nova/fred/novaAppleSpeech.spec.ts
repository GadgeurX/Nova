import { beforeEach, describe, expect, it, vi } from 'vitest';

const platformState = vi.hoisted(() => ({ os: 'web', tauri: false, available: true }));

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>();
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return platformState.os;
      },
    },
  };
});

// The Tauri bridge is the desktop host boundary.
vi.mock('@/utils/platform/tauri', () => ({
  isTauriDesktop: () => platformState.tauri,
  invokeTauri: vi.fn(async (command: string) => (command === 'nova_speech_is_available' ? platformState.available : undefined)),
  listenTauriEvent: vi.fn(async () => () => {}),
}));

describe('isNovaAppleSpeechAvailable on Mac', () => {
  beforeEach(() => {
    vi.resetModules();
    platformState.os = 'web';
    platformState.tauri = false;
    platformState.available = true;
  });

  it('answers again once the desktop host is ready, instead of keeping an early "no"', async () => {
    const { isNovaAppleSpeechAvailable } = await import('./novaAppleSpeech');
    expect(await isNovaAppleSpeechAvailable()).toBe(false);
    platformState.tauri = true;
    expect(await isNovaAppleSpeechAvailable()).toBe(true);
  });

  it('asks the bridge again after a "no"', async () => {
    platformState.tauri = true;
    platformState.available = false;
    const { isNovaAppleSpeechAvailable } = await import('./novaAppleSpeech');
    expect(await isNovaAppleSpeechAvailable()).toBe(false);
    platformState.available = true;
    expect(await isNovaAppleSpeechAvailable()).toBe(true);
  });
});
