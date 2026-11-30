import { describe, expect, it } from 'vitest';

import {
  NOVA_CODE_ON_SCREEN,
  NOVA_NOTHING_TO_SAY,
  extractNovaSpokenLine,
  selectNovaSpokenText,
  withNovaSpokenLineInstruction,
} from './novaSpokenSummary';

const longReply = [
  '## Résumé des changements',
  '',
  "J'ai corrigé le bug de connexion dans **Lexium** : le jeton expirait trop tôt.",
  '',
  '| Fichier | Statut |',
  '|---|---|',
  '| auth.ts | modifié |',
  '',
  '```ts',
  'export const x = 1;',
  '```',
].join('\n');

describe('Nova spoken summary', () => {
  it('reads only the spoken line written by the agent', () => {
    const reply = `${longReply}\n\n🔊 C'est corrigé, le jeton durait trop peu. Je déploie ?`;
    expect(selectNovaSpokenText(reply)).toBe("C'est corrigé, le jeton durait trop peu. Je déploie ?");
    expect(extractNovaSpokenLine('**🔊 Tout est vert.**')).toBe('Tout est vert.');
  });

  it('falls back to the first useful sentence, never a heading, table or code', () => {
    expect(selectNovaSpokenText(longReply)).toBe("J'ai corrigé le bug de connexion dans Lexium : le jeton expirait trop tôt.");
    expect(selectNovaSpokenText('```sh\nyarn test\n```')).toBe(NOVA_CODE_ON_SCREEN);
    expect(selectNovaSpokenText('| a | b |\n|---|---|')).toBe(NOVA_NOTHING_TO_SAY);
  });

  it('cuts a long first sentence at a word boundary', () => {
    const spoken = selectNovaSpokenText(`${'mot '.repeat(120)}fin.`);
    expect(spoken.length).toBeLessThanOrEqual(201);
    expect(spoken.endsWith('…')).toBe(true);
  });

  it('sends the instruction with the voice message but shows only the user words', () => {
    const message = withNovaSpokenLineInstruction('Corrige le bug');
    expect(message.displayText).toBe('Corrige le bug');
    expect(message.text.startsWith('Corrige le bug\n\n(Consigne vocale')).toBe(true);
    expect(message.text).toContain('🔊');
  });

  it('reads only the 🔊 line of an agent reply (greeting, paragraph and sources stay on screen)', () => {
    const reply = [
      'Bonjour Romain !',
      '',
      'À Neuilly, il fait 4 °C ce matin sous un ciel couvert, avec un vent faible.',
      '',
      'Source : Open-Meteo.',
      '',
      '🔊 Il fait 4 degrés à Neuilly, ciel couvert.',
    ].join('\n');
    expect(selectNovaSpokenText(reply)).toBe('Il fait 4 degrés à Neuilly, ciel couvert.');
  });

  it('reads at most the first sentence when the agent wrote no 🔊 line', () => {
    expect(selectNovaSpokenText('Il fait beau. Le vent souffle. Sources : Open-Meteo.')).toBe('Il fait beau.');
  });
});
