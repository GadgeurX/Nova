import { describe, expect, it } from 'vitest';

import { NOVA_DEFAULT_ARTEFACTS_URL, parseNovaAppPrefs } from './novaAppPrefs';

describe('Nova app preferences', () => {
  it('defaults to the tailnet artifact pages and no floating companion, ignoring old coordinator fields', () => {
    expect(parseNovaAppPrefs({ coordinatorMachine: 'PC', dailyRenewal: false })).toEqual({
      artefactsUrl: NOVA_DEFAULT_ARTEFACTS_URL,
      companionPip: false,
    });
    expect(parseNovaAppPrefs({ artefactsUrl: 'ftp://x', companionPip: true })).toEqual({
      artefactsUrl: NOVA_DEFAULT_ARTEFACTS_URL,
      companionPip: true,
    });
  });
});
