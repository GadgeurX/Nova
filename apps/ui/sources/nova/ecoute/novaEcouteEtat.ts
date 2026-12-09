import * as React from 'react';
import { create } from 'zustand';

import { invokeTauri, isTauriDesktop, listenTauriEvent } from '@/utils/platform/tauri';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

/**
 * Nova (Mac): the live state of the ambient listening, as the `nova-ecoute` sidecar publishes it
 * through the app (`nova_ecoute_etat`, then the `nova-ecoute-etat` event). One owner for every
 * reader (the pet's dot, the « Écoute ambiante » screen); the event is followed only while one of
 * them is mounted. Elsewhere (iPhone, Happier builds) it stays null.
 */
export type NovaEcouteEtat = Readonly<{
  ecoute: boolean;
  /** `auto`, `forcee_active`, `forcee_coupee`. */
  mode: string | null;
  /** Why it listens or not, in words (« wifi « Maison » », « en pause jusqu'à 11:00 »). */
  raison: string | null;
  modele: string | null;
  /** What is loading (models), null when ready. */
  chargement: string | null;
  erreur: string | null;
  /** Passages waiting to be sent to the PC. */
  enAttente: number;
  envoyes: number;
  erreurEnvoi: string | null;
  /** Call app whose other side is captured too. */
  appel: string | null;
}>;

function texte(valeur: unknown): string | null {
  return typeof valeur === 'string' && valeur.trim() ? valeur.trim() : null;
}

function entier(valeur: unknown): number {
  return typeof valeur === 'number' && Number.isFinite(valeur) ? valeur : 0;
}

export function parseNovaEcouteEtat(brut: unknown): NovaEcouteEtat | null {
  if (!brut || typeof brut !== 'object') return null;
  const e = brut as Record<string, unknown>;
  return {
    ecoute: e.ecoute === true,
    mode: texte(e.mode),
    raison: texte(e.raison),
    modele: texte(e.modele),
    chargement: texte(e.chargement),
    erreur: texte(e.erreur),
    enAttente: entier(e.en_attente),
    envoyes: entier(e.envoyes),
    erreurEnvoi: texte(e.erreur_envoi),
    appel: texte(e.appel),
  };
}

const useEtatStore = create<Readonly<{ etat: NovaEcouteEtat | null }>>(() => ({ etat: null }));

function memeEtat(a: NovaEcouteEtat | null, b: NovaEcouteEtat | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (Object.keys(a) as Array<keyof NovaEcouteEtat>).every((cle) => a[cle] === b[cle]);
}

/** A state from the app: published only when it differs, so readers keep their identities. */
export function recevoirEtatEcoute(brut: unknown): void {
  const etat = parseNovaEcouteEtat(brut);
  if (memeEtat(useEtatStore.getState().etat, etat)) return;
  useEtatStore.setState({ etat });
}

export function lireEtatEcouteCourant(): NovaEcouteEtat | null {
  return useEtatStore.getState().etat;
}

let lecteurs = 0;
let arreter: (() => void) | null = null;

function suivre(): void {
  let fini = false;
  void invokeTauri<unknown>('nova_ecoute_etat').then(recevoirEtatEcoute).catch(() => undefined);
  void listenTauriEvent<unknown>('nova-ecoute-etat', recevoirEtatEcoute).then((fin) => {
    if (fini) fin();
    else arreter = () => { fini = true; fin(); };
  }).catch(() => undefined);
  arreter = () => { fini = true; };
}

/** Follows the live state while the calling component is mounted; reads one projection of it. */
export function useNovaEcouteEtat<T>(choisir: (etat: NovaEcouteEtat | null) => T): T {
  React.useEffect(() => {
    if (!isNovaVoiceBuild() || !isTauriDesktop()) return;
    lecteurs += 1;
    if (lecteurs === 1) suivre();
    return () => {
      lecteurs -= 1;
      if (lecteurs === 0) {
        arreter?.();
        arreter = null;
      }
    };
  }, []);
  return useEtatStore((etat) => choisir(etat.etat));
}

const choisirActive = (etat: NovaEcouteEtat | null) => etat?.ecoute === true;

/** Nova (Mac): is the ambient listening running? */
export function useNovaEcouteActive(): boolean {
  return useNovaEcouteEtat(choisirActive);
}
