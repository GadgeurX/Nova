import * as React from 'react';

import type { ComposerTextStore } from '@/components/sessions/agentInput/composerTextStore';

import { getNovaLiveTranscript, subscribeNovaLiveTranscript, type NovaLiveTranscript } from './novaLiveTranscript';

/**
 * Nova: shows the live dictation text in one composer. The text typed before dictation is kept as
 * a prefix. When dictation ends the composer gets that text back (the voice turn sent the spoken
 * message itself), unless the user edited the composer in the meantime.
 */
const activeMirrors = new Set<{ sessionId: string; release: () => void }>();

/**
 * The composer text was sent by hand: the mirrors of that session let go of it (no restore of the
 * text typed before the dictation, no more dictation written into the emptied field).
 */
export function releaseNovaLiveComposerMirrors(sessionId: string): void {
  for (const entry of activeMirrors) if (entry.sessionId === sessionId) entry.release();
}

export type LiveComposerMirror = ((live: NovaLiveTranscript) => void) & Readonly<{ dispose: () => void }>;

export function createLiveComposerMirror(params: Readonly<{
  sessionId: string;
  store: ComposerTextStore;
  /** Nova: the user changed the composer text while it showed the dictation (typing, deleting, pasting). */
  onUserEdit?: (textLength: number) => void;
}>): LiveComposerMirror {
  let base: string | null = null;
  let written: string | null = null;
  // Once the user edits the text, the rest of this dictation no longer writes into the composer.
  let userTookOver = false;

  const unsubscribe = params.store.subscribe(() => {
    if (base === null || written === null) return;
    const prompt = params.store.getPrompt();
    if (prompt === written) return; // the mirror's own write
    base = null;
    written = null;
    userTookOver = true;
    params.onUserEdit?.(prompt.length);
  });

  const mirror = (live: NovaLiveTranscript) => {
    if (live.sessionId === params.sessionId && live.text) {
      if (userTookOver) return;
      if (base === null) base = params.store.getPrompt();
      const prefix = base.replace(/\s+$/u, '');
      const next = prefix ? `${prefix} ${live.text}` : live.text;
      written = next;
      params.store.setPrompt(next);
      return;
    }
    userTookOver = false;
    if (base === null) return;
    if (params.store.getPrompt() === written) params.store.setPrompt(base);
    base = null;
    written = null;
  };
  const entry = {
    sessionId: params.sessionId,
    release: () => {
      if (base === null) return;
      base = null;
      written = null;
      userTookOver = true;
    },
  };
  activeMirrors.add(entry);
  return Object.assign(mirror, {
    dispose: () => {
      unsubscribe();
      activeMirrors.delete(entry);
    },
  });
}

export function useNovaLiveTranscriptInComposer(
  sessionId: string | null | undefined,
  store: ComposerTextStore,
  onUserEdit?: (textLength: number) => void,
): void {
  const onUserEditRef = React.useRef(onUserEdit);
  onUserEditRef.current = onUserEdit;
  React.useEffect(() => {
    if (!sessionId) return;
    const mirror = createLiveComposerMirror({
      sessionId,
      store,
      onUserEdit: (length) => onUserEditRef.current?.(length),
    });
    const apply = () => mirror(getNovaLiveTranscript());
    apply();
    const unsubscribe = subscribeNovaLiveTranscript(apply);
    return () => {
      unsubscribe();
      mirror({ sessionId: null, text: '' });
      mirror.dispose();
    };
  }, [sessionId, store]);
}
