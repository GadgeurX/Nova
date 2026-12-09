import { describe, expect, it, vi } from 'vitest';

import {
  confirmerNovaDecision,
  corrigerNovaDecision,
  corrigerNovaPassage,
  ecrireNovaEcouteReglages,
  finirNovaReunion,
  lireNovaDecisions,
  lireNovaEcouteReglages,
  lireNovaPassages,
  sensibiliteDepuisSeuils,
  SENSIBILITES,
} from './novaEcouteApi';

const ARTEFACTS = 'https://nova.example.ts.net/artefacts/';
const BASE = 'https://nova.example.ts.net/cerveau';

function reponse(status: number, body: unknown = null): Response {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response;
}

const passageBrut = {
  id: 'e_1',
  source_id: 'mac-1',
  source: 'micro',
  debut: '2026-12-09T09:00:00.000Z',
  fin: '2026-12-09T09:00:04.000Z',
  texte: ' On passe chez Flo ce soir. ',
  texte_brut: null,
  corrige: false,
  locuteur: { grappe: 'g_1', ref: 'S1', nom: 'Romain', est_romain: true, corrige: null },
  scene: 'vie_courante',
  modele_stt: 'parakeet-tdt-0.6b-v3',
  conversation_id: 'c_1',
  pour_nova: false,
  adressage: { id: 'a_1', decision: 'rien', retour: null },
  faits: [
    { id: 't_1', type: 'evenement_prevu', enonce: 'Passer chez Flo ce soir', statut: 'active' },
    { id: '', enonce: 'sans id' },
  ],
};

describe('novaEcouteApi', () => {
  it('reads the latest passages with their speaker and facts, and the next page cursor', async () => {
    const fetchImpl = vi.fn(async () => reponse(200, {
      passages: [passageBrut, { id: 'e_2', texte: '' }, 'déchet'],
      suite: '2026-12-09T08:00:00.000Z',
    }));
    const resultat = await lireNovaPassages({ artefactsUrl: ARTEFACTS, jeton: 'secret', avant: '2026-12-10T00:00:00.000Z', fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BASE}/v1/ecoute/passages?limite=50&avant=2026-12-10T00%3A00%3A00.000Z`,
      expect.objectContaining({ method: 'GET', headers: { authorization: 'Bearer secret' } }),
    );
    expect(resultat).toEqual({
      kind: 'ok',
      suite: '2026-12-09T08:00:00.000Z',
      passages: [{
        id: 'e_1',
        source: 'micro',
        debut: '2026-12-09T09:00:00.000Z',
        texte: 'On passe chez Flo ce soir.',
        texteAvantCorrection: null,
        corrige: false,
        locuteur: { nom: 'Romain', ref: 'S1', estRomain: true, corrige: null },
        scene: 'vie_courante',
        modeleStt: 'parakeet-tdt-0.6b-v3',
        pourNova: false,
        faits: [{ id: 't_1', type: 'evenement_prevu', enonce: 'Passer chez Flo ce soir', statut: 'active' }],
      }],
    });
  });

  it('sends each correction to its route, with a strict body', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reponse(200, {}));
    const appel = (correction: Parameters<typeof corrigerNovaPassage>[0]['correction']) =>
      corrigerNovaPassage({ artefactsUrl: ARTEFACTS, jeton: 'j', correction, fetchImpl });

    await appel({ type: 'texte', passageId: 'e_1', texte: 'Corrigé' });
    await appel({ type: 'locuteur', passageId: 'e_1', cEtaitMoi: false });
    await appel({ type: 'pour_nova', passageId: 'e/1' });
    await appel({ type: 'supprimer_passage', passageId: 'e_1' });
    await appel({ type: 'supprimer_fait', faitId: 't_1' });

    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method, init?.body ?? null])).toEqual([
      [`${BASE}/v1/ecoute/passages/e_1/texte`, 'POST', '{"texte":"Corrigé"}'],
      [`${BASE}/v1/ecoute/passages/e_1/locuteur`, 'POST', '{"c_etait_moi":false}'],
      [`${BASE}/v1/ecoute/passages/e%2F1/pour-nova`, 'POST', '{}'],
      [`${BASE}/v1/ecoute/passages/e_1`, 'DELETE', null],
      [`${BASE}/v1/ecoute/faits/t_1`, 'DELETE', null],
    ]);
  });

  it("surfaces the PC's refusal message instead of pretending it worked", async () => {
    const resultat = await corrigerNovaPassage({
      artefactsUrl: ARTEFACTS,
      jeton: 'j',
      correction: { type: 'locuteur', passageId: 'e_1', cEtaitMoi: true },
      fetchImpl: async () => reponse(400, { error: 'phrase de test : pas d’empreinte' }),
    });
    expect(resultat).toEqual({ kind: 'erreur', status: 400, message: 'phrase de test : pas d’empreinte' });
    expect(await lireNovaPassages({ artefactsUrl: ARTEFACTS, jeton: 'faux', fetchImpl: async () => reponse(401) }))
      .toEqual({ kind: 'jeton_refuse' });
  });

  it('reads the listening settings with safe defaults, and writes only the changed keys', async () => {
    const lu = await lireNovaEcouteReglages({
      artefactsUrl: ARTEFACTS,
      jeton: 'j',
      fetchImpl: async () => reponse(200, {
        wifi_ecoute: ['Maison'],
        pause_jusqu_a: '2026-12-09T12:00:00.000Z',
        plages: [{ jours: [1, 2], debut: '08:00', fin: '19:30' }, { debut: 'midi' }],
        modele_batterie: 'parakeet',
        lieux_exclus: ['Bureau'],
        conservation_jours: 90,
        adressage: { seuil_parler: 0.7, seuil_carte: 0.4 },
        reglages_maj_le: '2026-12-09T09:00:00.000Z',
      }),
    });
    expect(lu).toEqual({
      kind: 'ok',
      reglages: {
        ecoute_autorisee: true,
        pause_jusqu_a: '2026-12-09T12:00:00.000Z',
        plages: [{ jours: [1, 2], debut: '08:00', fin: '19:30' }],
        modele_batterie: 'parakeet',
        applis_exclues: [],
        lieux_exclus: ['Bureau'],
        conservation_jours: 90,
        wifi_ecoute: ['Maison'],
        seuil_parler: 0.7,
        seuil_carte: 0.4,
      },
    });

    const fetchImpl = vi.fn(async () => reponse(200, { ecoute_autorisee: false }));
    const ecrit = await ecrireNovaEcouteReglages({ artefactsUrl: ARTEFACTS, jeton: 'j', changements: { ecoute_autorisee: false, seuil_parler: 0.6 }, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(`${BASE}/v1/reglages`, expect.objectContaining({
      method: 'POST',
      body: '{"ecoute_autorisee":false,"adressage":{"seuil_parler":0.6}}',
    }));
    expect(ecrit.kind === 'ok' && ecrit.reglages.ecoute_autorisee).toBe(false);
  });

  it('maps the trigger thresholds to the three sensitivity levels', () => {
    expect(sensibiliteDepuisSeuils(0.7, 0.4)).toBe('normale');
    expect(sensibiliteDepuisSeuils(SENSIBILITES.reservee.seuil_parler, SENSIBILITES.reservee.seuil_carte)).toBe('reservee');
    expect(sensibiliteDepuisSeuils(0.65, 0.2)).toBeNull();
  });

  it('reads the decisions and commitments drawn from captured conversations', async () => {
    const fetchImpl = vi.fn(async () => reponse(200, {
      decisions: [
        {
          id: 't_9', type: 'engagement', le: '2026-12-08T18:00:00.000Z', enonce: 'Appeler le plombier', enonce_origine: null,
          citation: '« je l’appelle demain »', passage_id: 'e_4', statut: 'incertaine', confirme: false,
          echeance: '2026-12-09T09:00:00.000Z', qui: 'Romain',
        },
        {
          id: 't_11', type: 'engagement', le: '2026-12-09T10:00:00.000Z', enonce: 'Envoyer le devis', statut: 'en_attente_condition',
          confirme: false, dit_par: 'Voix 2', certitude: 0.8,
          condition: { type: 'quand', texte: 'quand Paul aura validé', declencheur: 'validation de Paul', date: null },
        },
        { id: 't_12', type: 'decision', le: '2026-12-09T10:00:00.000Z', enonce: 'Garder la v2', condition: { type: 'bizarre' }, certitude: 3 },
        { id: 't_10', type: 'autre', enonce: '' },
      ],
      suite: null,
    }));
    const resultat = await lireNovaDecisions({ artefactsUrl: ARTEFACTS, jeton: 'j', fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(`${BASE}/v1/ecoute/decisions?limite=50`, expect.anything());
    expect(resultat).toEqual({
      kind: 'ok',
      suite: null,
      decisions: [{
        id: 't_9', type: 'engagement', le: '2026-12-08T18:00:00.000Z', enonce: 'Appeler le plombier', enonceOrigine: null,
        citation: '« je l’appelle demain »', passageId: 'e_4', statut: 'incertaine', confirme: false,
        echeance: '2026-12-09T09:00:00.000Z', qui: 'Romain', ditPar: null, condition: null, certitude: null,
      }, {
        id: 't_11', type: 'engagement', le: '2026-12-09T10:00:00.000Z', enonce: 'Envoyer le devis', enonceOrigine: null,
        citation: null, passageId: null, statut: 'en_attente_condition', confirme: false, echeance: null, qui: null,
        ditPar: 'Voix 2', certitude: 0.8,
        condition: { type: 'quand', texte: 'quand Paul aura validé', declencheur: 'validation de Paul', date: null },
      }, {
        id: 't_12', type: 'decision', le: '2026-12-09T10:00:00.000Z', enonce: 'Garder la v2', enonceOrigine: null,
        citation: null, passageId: null, statut: 'active', confirme: false, echeance: null, qui: null,
        ditPar: null, condition: null, certitude: null,
      }],
    });
  });

  it('ends the meeting under way on the PC', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reponse(200, { closes: ['c_1'] }));
    const resultat = await finirNovaReunion({ artefactsUrl: ARTEFACTS, jeton: 'j', fetchImpl });
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [`${BASE}/v1/ecoute/fin-reunion`, 'POST', '{}'],
    ]);
    expect(resultat).toEqual({ kind: 'ok', closes: 1 });
  });

  it('confirms or corrects a decision and hands back the updated one', async () => {
    const maj = { id: 't_9', type: 'decision', le: '2026-12-08T18:00:00.000Z', enonce: 'Partir à 8 h', enonce_origine: 'Partir à 9 h', statut: 'active', confirme: true };
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reponse(200, maj));
    const confirme = await confirmerNovaDecision({ artefactsUrl: ARTEFACTS, jeton: 'j', id: 't_9', fetchImpl });
    const corrige = await corrigerNovaDecision({ artefactsUrl: ARTEFACTS, jeton: 'j', id: 't_9', enonce: 'Partir à 8 h', fetchImpl });
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
      [`${BASE}/v1/ecoute/decisions/t_9/confirmer`, '{}'],
      [`${BASE}/v1/ecoute/decisions/t_9/corriger`, '{"enonce":"Partir à 8 h"}'],
    ]);
    expect(confirme.kind === 'ok' && confirme.decision.confirme).toBe(true);
    expect(corrige.kind === 'ok' && corrige.decision.enonceOrigine).toBe('Partir à 9 h');
  });
});
