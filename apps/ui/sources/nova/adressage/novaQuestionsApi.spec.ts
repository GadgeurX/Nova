import { describe, expect, it, vi } from 'vitest';

import { novaCerveauUrl } from '../cerveau/novaCerveauHttp';
import { fetchNovaQuestionsEnAttente, repondreNovaQuestion } from './novaQuestionsApi';

const ARTEFACTS = 'https://nova.example.ts.net/artefacts/';

function reponse(status: number, body: unknown = null, type: ResponseType = 'basic'): Response {
  return { status, ok: status >= 200 && status < 300, type, json: async () => body } as Response;
}

describe('novaQuestionsApi', () => {
  it('derives the cerveau address from the artefacts host', () => {
    expect(novaCerveauUrl(ARTEFACTS, 'v1/adressage/en-attente')).toBe('https://nova.example.ts.net/cerveau/v1/adressage/en-attente');
    expect(novaCerveauUrl('pas une url', 'x')).toBeNull();
  });

  it('lists the waiting questions with the Bearer token and drops unusable entries', async () => {
    const fetchImpl = vi.fn(async () => reponse(200, {
      questions: [
        { id: 'adr-1', le: '2026-12-08T10:00:00Z', texte: ' On part à quelle heure ? ', score: 0.52 },
        { id: 'adr-2', le: '2026-12-08T10:01:00Z', texte: '' },
        { le: 'x', texte: 'sans id' },
      ],
    }));
    const resultat = await fetchNovaQuestionsEnAttente({ artefactsUrl: ARTEFACTS, jeton: 'secret', fetchImpl });
    expect(resultat).toEqual({
      kind: 'ok',
      questions: [{ id: 'adr-1', le: '2026-12-08T10:00:00Z', texte: 'On part à quelle heure ?', score: 0.52 }],
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://nova.example.ts.net/cerveau/v1/adressage/en-attente',
      expect.objectContaining({ headers: { authorization: 'Bearer secret' } }),
    );
  });

  it('tells a refused token apart from an unreachable PC', async () => {
    expect(await fetchNovaQuestionsEnAttente({ artefactsUrl: ARTEFACTS, jeton: 'faux', fetchImpl: async () => reponse(401) }))
      .toEqual({ kind: 'jeton_refuse' });
    expect(await fetchNovaQuestionsEnAttente({ artefactsUrl: ARTEFACTS, jeton: 'x', fetchImpl: async () => { throw new Error('réseau'); } }))
      .toEqual({ kind: 'injoignable' });
  });

  it('takes the 303 (or the browser opaque redirect) as a recorded answer, not an error', async () => {
    const fetchImpl = vi.fn(async () => reponse(303));
    expect(await repondreNovaQuestion({ artefactsUrl: ARTEFACTS, jeton: 'secret', id: 'adr 1', oui: true, fetchImpl })).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://nova.example.ts.net/cerveau/adressage/adr%201/oui',
      expect.objectContaining({ method: 'POST', redirect: 'manual' }),
    );
    expect(await repondreNovaQuestion({ artefactsUrl: ARTEFACTS, jeton: 's', id: 'a', oui: false, fetchImpl: async () => reponse(0, null, 'opaqueredirect') })).toBe(true);
    expect(await repondreNovaQuestion({ artefactsUrl: ARTEFACTS, jeton: 's', id: 'a', oui: false, fetchImpl: async () => reponse(404) })).toBe(false);
  });
});
