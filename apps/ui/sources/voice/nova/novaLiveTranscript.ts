import { create } from 'zustand';

import { getLocalVoiceState, subscribeLocalVoiceState } from '@/voice/local/localVoiceState';

import { getNovaVoicePrefs } from './novaVoicePrefs';

/**
 * Nova: the text recognized so far while the user dictates, for the composer of `sessionId`.
 * It lives only while the local voice input is recording or transcribing: once the turn is sent
 * (or cancelled) it is cleared and the composer gets its own text back.
 */
export type NovaLiveTranscript = Readonly<{ sessionId: string | null; text: string }>;

const EMPTY: NovaLiveTranscript = Object.freeze({ sessionId: null, text: '' });

const useNovaLiveTranscriptStore = create<NovaLiveTranscript>(() => EMPTY);

let voiceStateBound = false;
function bindToVoiceState(): void {
  if (voiceStateBound) return;
  voiceStateBound = true;
  subscribeLocalVoiceState(() => {
    const status = getLocalVoiceState().status;
    if (status !== 'recording' && status !== 'transcribing') clearNovaLiveTranscript();
  });
}

export function setNovaLiveTranscript(sessionId: string, text: string): void {
  if (!getNovaVoicePrefs().liveText) return;
  bindToVoiceState();
  const trimmed = text.trim();
  const current = useNovaLiveTranscriptStore.getState();
  if (current.sessionId === sessionId && current.text === trimmed) return;
  useNovaLiveTranscriptStore.setState({ sessionId, text: trimmed }, true);
}

export function clearNovaLiveTranscript(): void {
  if (useNovaLiveTranscriptStore.getState() === EMPTY) return;
  useNovaLiveTranscriptStore.setState(EMPTY, true);
}

export function getNovaLiveTranscript(): NovaLiveTranscript {
  return useNovaLiveTranscriptStore.getState();
}

export function subscribeNovaLiveTranscript(listener: () => void): () => void {
  return useNovaLiveTranscriptStore.subscribe(() => listener());
}

/** The live dictation text for `sessionId` (empty when none), for the voice surface. */
export function useNovaLiveTranscriptText(sessionId: string | null | undefined): string {
  return useNovaLiveTranscriptStore((state) => (sessionId && state.sessionId === sessionId ? state.text : ''));
}
