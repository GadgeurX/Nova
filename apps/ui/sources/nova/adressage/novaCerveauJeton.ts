import { Platform } from 'react-native';
import { create } from 'zustand';

import {
  readNativeSecureStoreString,
  removeNativeSecureStoreString,
  writeNativeSecureStoreString,
} from '@/auth/storage/nativeSecureStoreWithDevFallback';

/**
 * Nova: the Bearer token of the PC's cerveau API, typed once per device in the Nova settings.
 * iPhone: the secure store. Mac (Tauri web view): the web view's local storage.
 */
const CLE = 'nova-cerveau-jeton';

type Etat = Readonly<{ jeton: string | null; charge: boolean }>;

const useJetonStore = create<Etat>(() => ({ jeton: null, charge: false }));
let chargement: Promise<void> | null = null;

async function lire(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(CLE) ?? null;
    } catch {
      return null;
    }
  }
  return await readNativeSecureStoreString(CLE);
}

function charger(): void {
  chargement ??= lire()
    .catch(() => null)
    .then((jeton) => useJetonStore.setState({ jeton: jeton?.trim() || null, charge: true }));
}

/** The token, null while loading or when none was typed. */
export function useNovaCerveauJeton(): string | null {
  charger();
  return useJetonStore((etat) => etat.jeton);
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
  useJetonStore.setState({ jeton, charge: true });
}
