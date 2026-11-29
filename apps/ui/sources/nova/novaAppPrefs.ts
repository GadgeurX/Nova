import { MMKV } from 'react-native-mmkv';
import { create } from 'zustand';

/**
 * Nova per-device preferences: where the artifact pages are served (Romain's tailnet by default) and
 * the trial floating companion on the iPhone.
 */
export type NovaAppPrefs = Readonly<{
  artefactsUrl: string;
  /** iPhone: the pet companion in a Picture in Picture window when leaving the app (trial). */
  companionPip: boolean;
}>;

export const NOVA_DEFAULT_ARTEFACTS_URL = 'https://nova.tail9bf1b2.ts.net/artefacts/';

const STORAGE_KEY = 'nova-app-prefs-v2';

export function parseNovaAppPrefs(raw: unknown): NovaAppPrefs {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const artefactsUrl = typeof obj.artefactsUrl === 'string' && obj.artefactsUrl.trim() ? obj.artefactsUrl.trim() : NOVA_DEFAULT_ARTEFACTS_URL;
  return {
    artefactsUrl: /^https?:\/\//iu.test(artefactsUrl) ? artefactsUrl : NOVA_DEFAULT_ARTEFACTS_URL,
    companionPip: obj.companionPip === true,
  };
}

let mmkv: MMKV | null = null;
export function novaStorage(): MMKV | null {
  if (mmkv) return mmkv;
  try {
    mmkv = new MMKV();
  } catch {
    mmkv = null;
  }
  return mmkv;
}

function load(): NovaAppPrefs {
  try {
    const raw = novaStorage()?.getString(STORAGE_KEY);
    return parseNovaAppPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return parseNovaAppPrefs(null);
  }
}

const useNovaAppPrefsStore = create<NovaAppPrefs>(() => load());

export function getNovaAppPrefs(): NovaAppPrefs {
  return useNovaAppPrefsStore.getState();
}

export function useNovaAppPrefs(): NovaAppPrefs {
  return useNovaAppPrefsStore((state) => state);
}

export function setNovaAppPrefs(patch: Partial<NovaAppPrefs>): void {
  const current = getNovaAppPrefs();
  const next = parseNovaAppPrefs({ ...current, ...patch });
  if ((Object.keys(next) as (keyof NovaAppPrefs)[]).every((key) => next[key] === current[key])) return;
  useNovaAppPrefsStore.setState(next, true);
  try {
    novaStorage()?.set(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Applies for this run.
  }
}
