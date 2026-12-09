import type { NovaCorrection, NovaPassage, NovaPlageHoraire } from '../novaEcouteApi';

/**
 * The passages on screen after a correction the PC accepted: only the touched passage changes, every
 * other row keeps its identity (the list does not re-render them).
 */
export function appliquerCorrection(passages: ReadonlyArray<NovaPassage>, correction: NovaCorrection): ReadonlyArray<NovaPassage> {
  if (correction.type === 'supprimer_passage') {
    const reste = passages.filter((p) => p.id !== correction.passageId);
    return reste.length === passages.length ? passages : reste;
  }
  let change = false;
  const suite = passages.map((p) => {
    const nouveau = corrigerUn(p, correction);
    if (nouveau !== p) change = true;
    return nouveau;
  });
  return change ? suite : passages;
}

function corrigerUn(p: NovaPassage, c: Exclude<NovaCorrection, { type: 'supprimer_passage' }>): NovaPassage {
  if (c.type === 'supprimer_fait') {
    const faits = p.faits.filter((f) => f.id !== c.faitId);
    return faits.length === p.faits.length ? p : { ...p, faits };
  }
  if (p.id !== c.passageId) return p;
  switch (c.type) {
    case 'texte':
      return { ...p, texte: c.texte, corrige: true };
    case 'locuteur':
      return { ...p, locuteur: { ...p.locuteur, estRomain: c.cEtaitMoi, corrige: c.cEtaitMoi ? 'romain' : 'pas_romain' } };
    case 'pour_nova':
      return { ...p, pourNova: true };
  }
}

/** The day sets a time range can apply to. 1 = Monday … 7 = Sunday, as on the PC and the Mac. */
export type NovaTypeDeJours = 'tous' | 'semaine' | 'weekend';

const JOURS: Record<NovaTypeDeJours, ReadonlyArray<number>> = {
  tous: [1, 2, 3, 4, 5, 6, 7],
  semaine: [1, 2, 3, 4, 5],
  weekend: [6, 7],
};

export function joursDePlage(type: NovaTypeDeJours): number[] {
  return [...JOURS[type]];
}

/** The named set these days are, or null for another combination (set elsewhere). */
export function typeDeJours(jours: ReadonlyArray<number>): NovaTypeDeJours | null {
  const cle = [...jours].sort((a, b) => a - b).join(',');
  for (const [type, liste] of Object.entries(JOURS) as Array<[NovaTypeDeJours, ReadonlyArray<number>]>) {
    if (liste.join(',') === cle) return type;
  }
  return null;
}

function heure(texte: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/u.exec(texte.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** `08:00-19:30` (an end before the start runs past midnight). Null when it cannot be read. */
export function lirePlageSaisie(saisie: string, jours: NovaTypeDeJours): NovaPlageHoraire | null {
  const morceaux = saisie.split('-');
  if (morceaux.length !== 2) return null;
  const debut = heure(morceaux[0] ?? '');
  const fin = heure(morceaux[1] ?? '');
  if (!debut || !fin || debut === fin) return null;
  return { jours: joursDePlage(jours), debut, fin };
}

export type NovaChoixPause = '15min' | '1h' | '2h' | 'demain';

/** When a pause chosen now ends, as an ISO date for the PC. « demain » is tomorrow at 8:00 local. */
export function finDePause(choix: NovaChoixPause, maintenant: Date = new Date()): string {
  const minutes = { '15min': 15, '1h': 60, '2h': 120 } as const;
  if (choix !== 'demain') return new Date(maintenant.getTime() + minutes[choix] * 60_000).toISOString();
  const demain = new Date(maintenant);
  demain.setDate(demain.getDate() + 1);
  demain.setHours(8, 0, 0, 0);
  return demain.toISOString();
}
