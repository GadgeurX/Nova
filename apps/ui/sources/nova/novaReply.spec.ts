import { describe, expect, it } from 'vitest';

import { novaReplyDisplayText } from './novaReply';

describe('novaReplyDisplayText', () => {
  it('hides the spoken line from the written reply', () => {
    expect(novaReplyDisplayText('Bonne nuit, Romain.\n\n🔊 Bonne nuit, reposez-vous bien.')).toBe('Bonne nuit, Romain.');
  });

  it('keeps the spoken line, without its marker, when it is the whole reply', () => {
    expect(novaReplyDisplayText('🔊 Bonne nuit, reposez-vous bien.')).toBe('Bonne nuit, reposez-vous bien.');
  });

  it('leaves a reply without spoken line untouched', () => {
    expect(novaReplyDisplayText('| a | b |\n|---|---|\n| **1** | 2 |')).toBe('| a | b |\n|---|---|\n| **1** | 2 |');
  });
});
