import { describe, expect, it } from 'vitest';

import { lireEtatEcouteCourant, parseNovaEcouteEtat, recevoirEtatEcoute } from './novaEcouteEtat';

describe('novaEcouteEtat', () => {
  it("reads the Mac listening's live state, with nulls for what it does not say", () => {
    expect(parseNovaEcouteEtat({
      type: 'etat',
      ecoute: true,
      mode: 'auto',
      raison: 'wifi « Maison »',
      modele: 'parakeet-tdt-0.6b-v3+large-v3-v20240930_turbo',
      chargement: null,
      erreur: null,
      en_attente: 3,
      envoyes: 120,
      erreur_envoi: 'PC : HTTP 502',
      pause_jusqu_a: null,
      appel: 'teams',
    })).toEqual({
      ecoute: true,
      mode: 'auto',
      raison: 'wifi « Maison »',
      modele: 'parakeet-tdt-0.6b-v3+large-v3-v20240930_turbo',
      chargement: null,
      erreur: null,
      enAttente: 3,
      envoyes: 120,
      erreurEnvoi: 'PC : HTTP 502',
      appel: 'teams',
    });
    expect(parseNovaEcouteEtat(null)).toBeNull();
  });

  it('publishes a new state only when something changed', () => {
    recevoirEtatEcoute({ ecoute: true, raison: 'wifi « Maison »', en_attente: 0 });
    const premier = lireEtatEcouteCourant();
    recevoirEtatEcoute({ ecoute: true, raison: 'wifi « Maison »', en_attente: 0, type: 'etat' });
    expect(lireEtatEcouteCourant()).toBe(premier);
    recevoirEtatEcoute({ ecoute: false, raison: 'en pause jusqu’à 11:00', en_attente: 0 });
    expect(lireEtatEcouteCourant()?.ecoute).toBe(false);
  });
});
