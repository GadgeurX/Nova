import * as React from 'react';

import type { ComposerTextStore } from '@/components/sessions/agentInput/composerTextStore';

import { getNovaLiveTranscript, subscribeNovaLiveTranscript, type NovaLiveTranscript } from './novaLiveTranscript';

/**
 * Nova: shows the live dictation text in one composer. The text typed before dictation is kept as
 * a prefix. When dictation ends the composer gets that text back (the voice turn sent the spoken
 * message itself), unless the user edited the composer in the meantime.
 */
export function createLiveComposerMirror(params: Readonly<{
  sessionId: string;
  store: ComposerTextStore;
}>): (live: NovaLiveTranscript) => void {
  let base: string | null = null;
  let written: string | null = null;

  return (live) => {
    if (live.sessionId === params.sessionId && live.text) {
      if (base === null) base = params.store.getPrompt();
      const prefix = base.replace(/\s+$/u, '');
      const next = prefix ? `${prefix} ${live.text}` : live.text;
      written = next;
      params.store.setPrompt(next);
      return;
    }
    if (base === null) return;
    if (params.store.getPrompt() === written) params.store.setPrompt(base);
    base = null;
    written = null;
  };
}

export function useNovaLiveTranscriptInComposer(sessionId: string | null | undefined, store: ComposerTextStore): void {
  React.useEffect(() => {
    if (!sessionId) return;
    const mirror = createLiveComposerMirror({ sessionId, store });
    const apply = () => mirror(getNovaLiveTranscript());
    apply();
    const unsubscribe = subscribeNovaLiveTranscript(apply);
    return () => {
      unsubscribe();
      mirror({ sessionId: null, text: '' });
    };
  }, [sessionId, store]);
}
