import { describe, expect, it, vi } from 'vitest';

import { createReactNativeAppStateEmitter } from '@/dev/testkit';

import type { NovaCompanionPushToken } from './novaCompanionNative';
import { startNovaActivityTokenRelay } from './novaCompanionTokenRelay';

/** Stands in for the iOS module (native boundary): it re-sends its known tokens on each observe call. */
function fakeNative(tokens: NovaCompanionPushToken[]) {
  let listener: ((token: NovaCompanionPushToken) => void) | null = null;
  const calls: string[] = [];
  return {
    calls,
    native: {
      keepSingleActivity: vi.fn(async () => {
        calls.push('keepSingleActivity');
      }),
      observeActivityPushTokens: vi.fn(async () => {
        calls.push('observe');
        for (const token of tokens) listener?.(token);
      }),
      addListener: (_event: 'onActivityPushToken', next: (token: NovaCompanionPushToken) => void) => {
        listener = next;
        return { remove: () => { listener = null; } };
      },
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startNovaActivityTokenRelay', () => {
  it('keeps one activity, then hands its tokens to the PC, and does it again each time the app comes back', async () => {
    const tokens: NovaCompanionPushToken[] = [
      { type: 'demarrage', token: 'start1', env: 'sandbox' },
      { type: 'activite', token: 'maj1', env: 'sandbox' },
    ];
    const { native, calls } = fakeNative(tokens);
    const emitter = createReactNativeAppStateEmitter('active');
    const send = vi.fn(async (_token: NovaCompanionPushToken) => true);

    const stop = startNovaActivityTokenRelay({ native, appState: emitter.appState, send });
    await flush();

    expect(calls).toEqual(['keepSingleActivity', 'observe']);
    expect(send.mock.calls.map(([token]) => token)).toEqual(tokens);

    // A token the PC missed (unreachable) is sent again when the app comes back to the foreground.
    emitter.emit('background');
    emitter.emit('active');
    await flush();
    expect(calls).toEqual(['keepSingleActivity', 'observe', 'keepSingleActivity', 'observe']);
    expect(send).toHaveBeenCalledTimes(4);

    stop();
    expect(emitter.getListenerCount()).toBe(0);
  });
});
