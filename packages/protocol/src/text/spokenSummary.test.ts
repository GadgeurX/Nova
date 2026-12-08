import { describe, expect, it } from 'vitest';

import { summarizeReplyForNotification } from './spokenSummary.js';

describe('summarizeReplyForNotification', () => {
  it('takes the spoken line (🔊) when the reply has one', () => {
    const reply = [
      '## Résultat des tests',
      '',
      'Les **142 tests** passent sur la branche `nova`, deux sont lents :',
      '- `syncTranscript` (4,2 s)',
      '- `voiceEngine` (3,9 s)',
      '',
      '🔊 Tous les tests de l’Atelier passent, deux sont un peu lents.',
    ].join('\n');
    expect(summarizeReplyForNotification(reply)).toBe('Tous les tests de l’Atelier passent, deux sont un peu lents.');
  });

  it('long Markdown without spoken line: the first useful sentence, plain, cut near 100 characters', () => {
    const reply = [
      '# Bilan de la journée',
      '',
      '**Voici ce que j’ai fait** sur [le dépôt](https://github.com/example/nova) pendant ton absence, en détail et dans l’ordre où les sessions ont terminé leur travail. Ensuite le reste.',
      '',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');
    const body = summarizeReplyForNotification(reply)!;
    expect(body.length).toBeLessThanOrEqual(101);
    expect(body.endsWith('…')).toBe(true);
    expect(body.startsWith('Voici ce que j’ai fait sur le dépôt pendant ton absence')).toBe(true);
    expect(body).not.toMatch(/[*#`[\]()]|https?:/u);
  });

  it('never shows a table: its rows are skipped for the sentence after it', () => {
    const reply = [
      '| Session | État |',
      '|---|---|',
      '| Build iOS | attend une permission |',
      '| Tests | fini |',
      '',
      'La session Build iOS attend ton accord.',
    ].join('\n');
    expect(summarizeReplyForNotification(reply)).toBe('La session Build iOS attend ton accord.');
  });

  it('a quoted surveillant report is not the news: Nova’s own sentence is', () => {
    const reply = [
      '[Surveillant Nova] La session « Tests Atelier » a fini son tour (142 tests, 0 échec, durée 6 min 12 s).',
      '',
      'Les tests de l’Atelier sont verts, je passe au build.',
    ].join('\n');
    expect(summarizeReplyForNotification(reply)).toBe('Les tests de l’Atelier sont verts, je passe au build.');
    expect(summarizeReplyForNotification('[Surveillant Nova] La session « Tests » a fini son tour.')).toBeNull();
  });

  it('nothing readable: null (the caller keeps its fallback)', () => {
    expect(summarizeReplyForNotification('```\nnpm test\n```')).toBeNull();
    expect(summarizeReplyForNotification('   ')).toBeNull();
  });

  it('a sentence wrapped over two lines is read whole', () => {
    expect(summarizeReplyForNotification('La session Build iOS\nattend ton accord. Le reste suit.')).toBe('La session Build iOS attend ton accord.');
  });

  it('keeps French spacing before : and ?', () => {
    expect(summarizeReplyForNotification('🔊 C’est corrigé : le jeton durait trop peu. Je déploie ?')).toBe('C’est corrigé : le jeton durait trop peu. Je déploie ?');
  });
});
