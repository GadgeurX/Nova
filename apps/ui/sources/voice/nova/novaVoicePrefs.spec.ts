import { describe, expect, it } from 'vitest';

import { defaultNovaVoicePrefs, parseNovaVoicePrefs } from './novaVoicePrefs';

describe('novaVoicePrefs', () => {
  it('turns Nova behaviors on only in Nova builds, hands-free only on web', () => {
    expect(defaultNovaVoicePrefs('web', false)).toMatchObject({ liveText: false, whisperHandsFree: false, speechMode: 'original' });
    expect(defaultNovaVoicePrefs('web', true)).toMatchObject({ liveText: true, whisperHandsFree: true, speechMode: 'summary' });
    expect(defaultNovaVoicePrefs('ios', true)).toMatchObject({ liveText: true, whisperHandsFree: false });
    expect(defaultNovaVoicePrefs('web', true).voiceInterrupt).toBe(false);
  });

  it('keeps stored choices, clamps the silence delay and ignores invalid values', () => {
    const defaults = defaultNovaVoicePrefs('web', true);
    expect(parseNovaVoicePrefs({ liveText: false, silenceMs: 50, voiceInterrupt: 'yes', speechMode: 'loud' }, defaults)).toEqual({
      ...defaults,
      liveText: false,
      silenceMs: 200,
    });
    expect(parseNovaVoicePrefs({ speechMode: 'full' }, defaults).speechMode).toBe('full');
  });

  it('uses Apple on-device dictation by default in Nova builds only, and keeps a stored choice', () => {
    expect(defaultNovaVoicePrefs('ios', true).sttEngine).toBe('apple');
    expect(defaultNovaVoicePrefs('web', false).sttEngine).toBe('settings');
    expect(parseNovaVoicePrefs({ sttEngine: 'settings' }, defaultNovaVoicePrefs('web', true)).sttEngine).toBe('settings');
    expect(parseNovaVoicePrefs({ sttEngine: 'whatever' }, defaultNovaVoicePrefs('web', true)).sttEngine).toBe('apple');
  });

  it("uses Apple's microphone voice processing on iPhone only, like Fred on Mac", () => {
    expect(defaultNovaVoicePrefs('ios', true).speechVoiceProcessing).toBe(true);
    expect(defaultNovaVoicePrefs('web', true).speechVoiceProcessing).toBe(false);
  });
});
