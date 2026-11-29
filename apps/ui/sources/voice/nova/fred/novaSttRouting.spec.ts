import { describe, expect, it } from 'vitest';

import { resolveNovaSttRouting } from './novaSttRouting';

describe('resolveNovaSttRouting', () => {
  it("runs Fred's dictation through the device input when it is chosen and available", () => {
    expect(resolveNovaSttRouting({ appleSelected: true, appleAvailable: true, settingsProvider: 'openai_compat' }))
      .toEqual({ kind: 'provider', provider: 'device' });
  });

  it('never falls back silently to another recognizer when Fred is chosen but unavailable', () => {
    expect(resolveNovaSttRouting({ appleSelected: true, appleAvailable: false, settingsProvider: 'openai_compat' }))
      .toEqual({ kind: 'error', code: 'nova_apple_speech_unavailable' });
  });

  it('keeps the voice settings provider when Fred is not chosen', () => {
    expect(resolveNovaSttRouting({ appleSelected: false, appleAvailable: true, settingsProvider: 'openai_compat' }))
      .toEqual({ kind: 'provider', provider: 'openai_compat' });
  });
});
