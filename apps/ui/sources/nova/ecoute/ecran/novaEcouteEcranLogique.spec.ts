import { describe, expect, it } from 'vitest';

import type { NovaPassage } from '../novaEcouteApi';
import { appliquerCorrection, finDePause, joursDePlage, lirePlageSaisie, typeDeJours } from './novaEcouteEcranLogique';

function passage(id: string, faits: string[] = []): NovaPassage {
  return {
    id,
    source: 'micro',
    debut: '2026-12-09T09:00:00.000Z',
    texte: `texte ${id}`,
    texteAvantCorrection: null,
    corrige: false,
    locuteur: { nom: 'Voix 3', ref: 'S1', estRomain: false, corrige: null },
    scene: 'vie_courante',
    modeleStt: null,
    pourNova: false,
    faits: faits.map((f) => ({ id: f, type: 'information', enonce: f, statut: 'active' })),
  };
}

describe('appliquerCorrection', () => {
  it('changes only the corrected passage and keeps every other row identical', () => {
    const liste = [passage('e_1', ['t_1', 't_2']), passage('e_2')];
    const texte = appliquerCorrection(liste, { type: 'texte', passageId: 'e_2', texte: 'Nouveau' });
    expect(texte[0]).toBe(liste[0]);
    expect(texte[1]).toMatchObject({ texte: 'Nouveau', corrige: true });

    const moi = appliquerCorrection(liste, { type: 'locuteur', passageId: 'e_1', cEtaitMoi: true });
    expect(moi[0]?.locuteur).toMatchObject({ estRomain: true, corrige: 'romain' });
    const pasMoi = appliquerCorrection(moi, { type: 'locuteur', passageId: 'e_1', cEtaitMoi: false });
    expect(pasMoi[0]?.locuteur).toMatchObject({ estRomain: false, corrige: 'pas_romain' });

    expect(appliquerCorrection(liste, { type: 'pour_nova', passageId: 'e_1' })[0]?.pourNova).toBe(true);
    expect(appliquerCorrection(liste, { type: 'supprimer_passage', passageId: 'e_1' }).map((p) => p.id)).toEqual(['e_2']);
    const sansFait = appliquerCorrection(liste, { type: 'supprimer_fait', faitId: 't_1' });
    expect(sansFait[0]?.faits.map((f) => f.id)).toEqual(['t_2']);
    expect(sansFait[1]).toBe(liste[1]);
  });

  it('returns the same list when the correction targets nothing on screen', () => {
    const liste = [passage('e_1')];
    expect(appliquerCorrection(liste, { type: 'supprimer_fait', faitId: 'inconnu' })).toBe(liste);
  });
});

describe('plages horaires', () => {
  it('reads a typed time range, overnight included, and refuses anything else', () => {
    expect(lirePlageSaisie(' 8:00 - 19:30 ', 'semaine')).toEqual({ jours: [1, 2, 3, 4, 5], debut: '08:00', fin: '19:30' });
    expect(lirePlageSaisie('22:00-02:00', 'tous')).toEqual({ jours: [1, 2, 3, 4, 5, 6, 7], debut: '22:00', fin: '02:00' });
    expect(lirePlageSaisie('25:00-26:00', 'tous')).toBeNull();
    expect(lirePlageSaisie('08:00-08:00', 'tous')).toBeNull();
    expect(lirePlageSaisie('le matin', 'tous')).toBeNull();
  });

  it('names the day sets it writes, and recognises them back', () => {
    expect(joursDePlage('weekend')).toEqual([6, 7]);
    expect(typeDeJours([6, 7])).toBe('weekend');
    expect(typeDeJours([1, 3])).toBeNull();
  });
});

describe('finDePause', () => {
  it('ends a pause after the chosen duration, or tomorrow at 8 local time', () => {
    const maintenant = new Date('2026-12-09T09:10:00.000Z');
    expect(finDePause('15min', maintenant)).toBe('2026-12-09T09:25:00.000Z');
    expect(finDePause('2h', maintenant)).toBe('2026-12-09T11:10:00.000Z');
    const demain = new Date(finDePause('demain', maintenant));
    expect(demain.getDate()).toBe(new Date(maintenant.getTime() + 86_400_000).getDate());
    expect([demain.getHours(), demain.getMinutes()]).toEqual([8, 0]);
  });
});
