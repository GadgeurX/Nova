import { describe, expect, it } from 'vitest';

import { containsNovaWakeWord, extractNovaWakeRequest } from './novaWakeWord';

describe('novaWakeWord', () => {
  it('finds the name as a whole word, case and accents ignored', () => {
    expect(containsNovaWakeWord('Nova, quelle heure est-il ?')).toBe(true);
    expect(containsNovaWakeWord('dis NOVA')).toBe(true);
    expect(containsNovaWakeWord('les novateurs et la bossa nova')).toBe(true);
    expect(containsNovaWakeWord('les novateurs parlent')).toBe(false);
    expect(containsNovaWakeWord('quelle heure est-il à Paris ?')).toBe(false);
  });

  it('keeps only the request said after the name', () => {
    expect(extractNovaWakeRequest('Nova, quelle heure est-il à Paris ?')).toBe('quelle heure est-il à Paris ?');
    expect(extractNovaWakeRequest('Bon, Nova. Lance la build')).toBe('Lance la build');
    expect(extractNovaWakeRequest('Nova')).toBe('');
    expect(extractNovaWakeRequest('quelle heure est-il')).toBeNull();
  });
});
