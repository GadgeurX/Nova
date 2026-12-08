import { describe, expect, it } from 'vitest';

import { summarizeReplyForNotification } from '@happier-dev/protocol';

import { normalizeTurnAssistantText } from './normalizeTurnAssistantText';

describe('normalizeTurnAssistantText', () => {
  it('keeps the reply’s lines, so a notification can tell a table or a heading from a sentence', () => {
    const reply = '## Bilan\r\n\r\n\r\n| A | B |\n|---|---|\n\nLa session   Build iOS attend ton accord.  \n🔊 Le build attend ton accord.';
    expect(normalizeTurnAssistantText(reply, { maxTextChars: 4096 }))
      .toBe('## Bilan\n\n| A | B |\n|---|---|\n\nLa session Build iOS attend ton accord.\n🔊 Le build attend ton accord.');
  });

  it('a reply over the limit keeps its end too, where the spoken line is', () => {
    const reply = `${'Une phrase de détail assez longue pour remplir. '.repeat(200)}\n🔊 Tout est prêt.`;
    const kept = normalizeTurnAssistantText(reply, { maxTextChars: 4096 })!;
    expect(kept.length).toBeLessThanOrEqual(4096);
    expect(summarizeReplyForNotification(kept)).toBe('Tout est prêt.');
  });
});
