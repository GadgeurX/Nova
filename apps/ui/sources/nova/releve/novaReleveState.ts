import { create } from 'zustand';

/**
 * The relève under way, for the whole app (one at a time; Nova answers 409 to another device).
 * Holds the old coordinator while Nova hands it over: nothing more is sent to it.
 */
export const useNovaReleveStore = create<Readonly<{ sessionId: string | null }>>(() => ({ sessionId: null }));

export function isNovaReleveRunning(): boolean {
  return useNovaReleveStore.getState().sessionId !== null;
}
