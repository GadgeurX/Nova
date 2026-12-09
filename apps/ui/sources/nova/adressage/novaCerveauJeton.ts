import { Platform } from 'react-native';
import { create } from 'zustand';

import {
  readNativeSecureStoreString,
  removeNativeSecureStoreString,
  writeNativeSecureStoreString,
} from '@/auth/storage/nativeSecureStoreWithDevFallback';
import { invokeTauri, isTauriDesktop, listenTauriEvent } from '@/utils/platform/tauri';

/**
 * Nova: the Bearer token of the PC's cerveau API.
 * Mac: the Keychain token the ambient listening already uses, handed over by the app in memory
 * (`nova_cerveau_jeton`, then `nova-cerveau-jeton-disponible` once the listening has read it);
 * a token typed in the Nova settings only stands in when the Keychain has none.
 * iPhone: the secure store, typed once in the Nova settings.
 */
const CLE = 'nova-cerveau-jeton';

type Etat = Readonly<{ jeton: string | null; charge: boolean }>;

const useJetonStore = create<Etat>(() => ({ jeton: null, charge: false }));
let chargement: Promise<void> | null = null;

async function lireDuMac(): Promise<string | null> {
  try {
    return (await invokeTauri<string | null>('nova_cerveau_jeton'))?.trim() || null;
  } catch {
    return null;
  }
}

async function lire(): Promise<string | null> {
  if (isTauriDesktop()) {
    const duTrousseau = await lireDuMac();
    if (duTrousseau) return duTrousseau;
  }
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(CLE) ?? null;
    } catch {
      return null;
    }
  }
  return await readNativeSecureStoreString(CLE);
}

function publier(jeton: string | null): void {
  const valeur = jeton?.trim() || null;
  const etat = useJetonStore.getState();
  if (etat.charge && etat.jeton === valeur) return;
  useJetonStore.setState({ jeton: valeur, charge: true });
}

export function chargerNovaCerveauJeton(): void {
  if (chargement) return;
  chargement = lire().catch(() => null).then(publier);
  if (isTauriDesktop()) {
    // The listening reads the Keychain at its start, possibly after this screen opened.
    void listenTauriEvent<unknown>('nova-cerveau-jeton-disponible', () => {
      void lire().catch(() => null).then(publier);
    }).catch(() => undefined);
  }
}

export function lireNovaCerveauJeton(): string | null {
  return useJetonStore.getState().jeton;
}

/** The token, null while loading or when there is none. */
export function useNovaCerveauJeton(): string | null {
  chargerNovaCerveauJeton();
  return useJetonStore((etat) => etat.jeton);
}

/** False until the first read finished, so screens do not flash « no token » on opening. */
export function useNovaCerveauJetonCharge(): boolean {
  chargerNovaCerveauJeton();
  return useJetonStore((etat) => etat.charge);
}

export async function setNovaCerveauJeton(valeur: string): Promise<void> {
  const jeton = valeur.trim() || null;
  if (Platform.OS === 'web') {
    try {
      if (jeton) globalThis.localStorage?.setItem(CLE, jeton);
      else globalThis.localStorage?.removeItem(CLE);
    } catch {
      // Applies for this run.
    }
  } else if (jeton) {
    await writeNativeSecureStoreString(CLE, jeton);
  } else {
    await removeNativeSecureStoreString(CLE);
  }
  // On the Mac the Keychain token keeps priority over a typed one.
  publier(isTauriDesktop() ? (await lireDuMac()) ?? jeton : jeton);
}
