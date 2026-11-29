import { MMKV } from 'react-native-mmkv';
import { create } from 'zustand';

/**
 * Nova (phase 6) per-device preferences: where the daily Nova coordinator session runs and where
 * the artifact pages are served. Defaults point at Romain's PC and tailnet.
 */
export type NovaAppPrefs = Readonly<{
  /** Machine id, host name or display name of the coordinator machine. */
  coordinatorMachine: string;
  coordinatorDirectory: string;
  /** A new coordinator session every day (otherwise the last one is kept). */
  dailyRenewal: boolean;
  artefactsUrl: string;
  /** iPhone: the pet companion in a Picture in Picture window when leaving the app (trial). */
  companionPip: boolean;
}>;

export const NOVA_DEFAULT_COORDINATOR_MACHINE = 'DESKTOP-RNU4KGO';
export const NOVA_DEFAULT_COORDINATOR_DIRECTORY = 'C:\\Users\\romai\\assistant';
export const NOVA_DEFAULT_ARTEFACTS_URL = 'https://nova.tail9bf1b2.ts.net/artefacts/';

const STORAGE_KEY = 'nova-app-prefs-v2';

export function parseNovaAppPrefs(raw: unknown): NovaAppPrefs {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const text = (value: unknown, fallback: string) => (typeof value === 'string' && value.trim() ? value.trim() : fallback);
  const artefactsUrl = text(obj.artefactsUrl, NOVA_DEFAULT_ARTEFACTS_URL);
  return {
    coordinatorMachine: text(obj.coordinatorMachine, NOVA_DEFAULT_COORDINATOR_MACHINE),
    coordinatorDirectory: text(obj.coordinatorDirectory, NOVA_DEFAULT_COORDINATOR_DIRECTORY),
    dailyRenewal: typeof obj.dailyRenewal === 'boolean' ? obj.dailyRenewal : true,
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
