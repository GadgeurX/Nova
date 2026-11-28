import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock({ Platform: { OS: 'web' } });
});

type Listener = () => void;

describe('webAudioContext gesture unlock (web)', () => {
  it('resumes the shared AudioContext on a later user gesture while it is suspended', async () => {
    const listeners = new Map<string, Listener[]>();
    (globalThis as any).document = {
      addEventListener: (type: string, fn: Listener) => {
        listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      },
    };

    // WKWebView behaviour: resume() outside a gesture leaves the context suspended.
    let inGesture = false;
    class FakeAudioContext {
      state: 'suspended' | 'running' = 'suspended';
      async resume() {
        if (inGesture) this.state = 'running';
      }
    }
    (globalThis as any).AudioContext = FakeAudioContext;

    const { getOrCreateWebAudioContext } = await import('@/voice/output/webAudioContext');
    const ctx = getOrCreateWebAudioContext();
    await ctx.resume();
    expect(ctx.state).toBe('suspended');

    inGesture = true;
    for (const fn of listeners.get('pointerdown') ?? []) fn();
    await Promise.resolve();

    expect(ctx.state).toBe('running');
  });
});
