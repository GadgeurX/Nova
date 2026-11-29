import { describe, expect, it } from 'vitest';

import { DEFAULT_SPEECH_CORRECTIONS, createSpeechVocabulary, parseSpeechCorrections, parseSpeechTerms } from './speechVocabulary';

const vocabulary = createSpeechVocabulary({
  terms: ['GitHub', 'Home Assistant', 'BluritService'],
  corrections: [...DEFAULT_SPEECH_CORRECTIONS, ...parseSpeechCorrections('Hamet → Anna-May')],
});

describe('speech vocabulary (Fred)', () => {
  it('fixes whole words, ignoring case and accents', () => {
    expect(vocabulary.correct('Tu peux faire une pool request sur cloud code ?')).toBe('Tu peux faire une pull request sur Claude Code ?');
    expect(vocabulary.correct('Écris à hamet')).toBe('Écris à Anna-May');
    expect(vocabulary.correct('Hametov reste tel quel')).toBe('Hametov reste tel quel');
  });

  it('keeps the capital at a sentence start', () => {
    expect(vocabulary.correct('Comique et émerge.')).toBe('Commit et merge.');
  });

  it('gives known terms their spelling back', () => {
    expect(vocabulary.correct('pousse sur git hub')).toBe('pousse sur GitHub');
    expect(vocabulary.correct('allume home assistant')).toBe('allume Home Assistant');
  });

  it('catches compound names barely mangled', () => {
    expect(vocabulary.correct('les logs de Blurrit Service')).toBe('les logs de BluritService');
  });

  it('reads "commis" as commit only in a dev sentence', () => {
    expect(vocabulary.correct('Commis, merge et réinstalle.')).toBe('Commit, merge et réinstalle.');
    expect(vocabulary.correct('Il a commis une erreur.')).toBe('Il a commis une erreur.');
  });

  it('favors Nova first, then the terms, at most 100', () => {
    expect(vocabulary.contextualStrings[0]).toBe('Nova');
    expect(vocabulary.contextualStrings).toContain('GitHub');
    const many = createSpeechVocabulary({ terms: Array.from({ length: 150 }, (_, i) => `Terme${i}`), corrections: [] });
    expect(many.contextualStrings).toHaveLength(100);
  });

  it('parses the settings text', () => {
    expect(parseSpeechCorrections('a -> b\nincomplet\nc => d')).toEqual([{ heard: 'a', meant: 'b' }, { heard: 'c', meant: 'd' }]);
    expect(parseSpeechTerms('GitHub, Xcode\nNova')).toEqual(['GitHub', 'Xcode', 'Nova']);
  });
});
