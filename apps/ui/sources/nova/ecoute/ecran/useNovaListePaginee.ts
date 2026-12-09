import * as React from 'react';
import { AppState } from 'react-native';

import { fireAndForget } from '@/utils/system/fireAndForget';

type Echec = Readonly<{ kind: 'jeton_refuse' }> | Readonly<{ kind: 'erreur'; status: number; message: string | null }> | Readonly<{ kind: 'injoignable' }>;
type Page<T> = Readonly<{ kind: 'ok'; elements: ReadonlyArray<T>; suite: string | null }> | Echec;

export type NovaListePaginee<T> = Readonly<{
  elements: ReadonlyArray<T>;
  /** True until the first page answered (success or failure). */
  premierChargement: boolean;
  /** Last read failed: the list keeps what it had (last-known-good). */
  echec: 'jeton_refuse' | 'injoignable' | null;
  plusAncien: boolean;
  chargementPlus: boolean;
  recharger: () => void;
  chargerPlus: () => void;
  /** Patches the list after an accepted correction (same identities for untouched rows). */
  modifier: (changer: (elements: ReadonlyArray<T>) => ReadonlyArray<T>) => void;
}>;

/**
 * A PC list read page by page, newest first. Read on show and when the app comes back to the
 * foreground; a newer reload supersedes an older one still in flight.
 */
export function useNovaListePaginee<T>(lire: (avant: string | null) => Promise<Page<T>>): NovaListePaginee<T> {
  const [elements, setElements] = React.useState<ReadonlyArray<T>>([]);
  const [premierChargement, setPremierChargement] = React.useState(true);
  const [echec, setEchec] = React.useState<'jeton_refuse' | 'injoignable' | null>(null);
  const [suite, setSuite] = React.useState<string | null>(null);
  const [chargementPlus, setChargementPlus] = React.useState(false);
  const generation = React.useRef(0);

  const recharger = React.useCallback(() => {
    const moi = ++generation.current;
    fireAndForget(lire(null).then((page) => {
      if (moi !== generation.current) return;
      setPremierChargement(false);
      if (page.kind === 'ok') {
        setEchec(null);
        setElements(page.elements);
        setSuite(page.suite);
      } else {
        setEchec(page.kind === 'jeton_refuse' ? 'jeton_refuse' : 'injoignable');
      }
    }), { tag: 'useNovaListePaginee.recharger' });
  }, [lire]);

  const chargerPlus = React.useCallback(() => {
    if (!suite || chargementPlus) return;
    const moi = generation.current;
    setChargementPlus(true);
    fireAndForget(lire(suite).then((page) => {
      setChargementPlus(false);
      if (moi !== generation.current) return;
      if (page.kind === 'ok') {
        setElements((avant) => [...avant, ...page.elements]);
        setSuite(page.suite);
      } else {
        setEchec(page.kind === 'jeton_refuse' ? 'jeton_refuse' : 'injoignable');
      }
    }), { tag: 'useNovaListePaginee.chargerPlus' });
  }, [chargementPlus, lire, suite]);

  React.useEffect(() => {
    recharger();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') recharger();
    });
    return () => abonnement.remove();
  }, [recharger]);

  const modifier = React.useCallback((changer: (elements: ReadonlyArray<T>) => ReadonlyArray<T>) => {
    setElements(changer);
  }, []);

  return { elements, premierChargement, echec, plusAncien: suite !== null, chargementPlus, recharger, chargerPlus, modifier };
}
