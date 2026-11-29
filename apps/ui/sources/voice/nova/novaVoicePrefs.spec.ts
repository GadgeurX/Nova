import { describe, expect, it } from 'vitest';

import { defaultNovaVoicePrefs, parseNovaVoicePrefs } from './novaVoicePrefs';

describe('novaVoicePrefs', () => {
  it('turns Nova behaviors on only in Nova builds, hands-free only on web', () => {
    expect(defaultNovaVoicePrefs('web', false)).toMatchObject({ liveText: false, whisperHandsFree: false, sentenceStreaming: false });
    expect(defaultNovaVoicePrefs('web', true)).toMatchObject({ liveText: true, whisperHandsFree: true, sentenceStreaming: true });
    expect(defaultNovaVoicePrefs('ios', true)).toMatchObject({ liveText: true, whisperHandsFree: false });
    expect(defaultNovaVoicePrefs('web', true).voiceInterrupt).toBe(false);
  });

  it('keeps stored choices, clamps the silence delay and ignores invalid values', () => {
    const defaults = defaultNovaVoicePrefs('web', true);
    expect(parseNovaVoicePrefs({ liveText: false, silenceMs: 50, voiceInterrupt: 'yes' }, defaults)).toEqual({
      ...defaults,
      liveText: false,
      silenceMs: 200,
    });
  });
});
