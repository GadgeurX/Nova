import { Platform } from 'react-native';
import { create } from 'zustand';

import { sync } from '@/sync/sync';
import { storage } from '@/sync/domains/state/storage';
import { resolveLocalVoiceAdapterSettings } from '@/voice/local/localVoiceSettings';
import { getLocalVoiceState } from '@/voice/local/localVoiceState';
import { pauseNovaPillListening, stopLocalVoiceSession } from '@/voice/local/localVoiceEngine';
import { speakAssistantText } from '@/voice/output/speakAssistantText';
import { resolveVoiceNetworkTimeoutMs } from '@/voice/runtime/fetchWithTimeout';
import { localVoicePlaybackController } from '@/voice/runtime/VoicePlaybackController';
import {
  captureSessionTurnBaseline,
  waitForTurnFinalAssistantText,
} from '@/voice/runtime/waitForNextAssistantTextMessage';

import {
  isNovaAppleSpeechAvailable,
  isNovaAppleSpeechSelected,
  novaSpeechDiag,
  startNovaAppleSpeech,
  type NovaAppleSpeech,
} from './fred/novaAppleSpeech';
import { clearNovaLiveTranscript, setNovaLiveTranscript } from './novaLiveTranscript';
import { releaseNovaLiveComposerMirrors } from './novaLiveComposerMirror';
import { markNovaReplyReadByTurn, releaseNovaReplyReadByTurn } from './novaSessionAnnouncer';
import { selectNovaSpokenText, withNovaSpokenLineInstruction } from './novaSpokenSummary';
import { getNovaVoicePrefs, isNovaVoiceBuild } from './novaVoicePrefs';

/**
 * Nova: dictation from a session's own composer mic, one shot and independent of the voice
 * assistant. It opens no voice session and no agent and never lights the global pill: one sentence
 * (live text in the composer), sent once as the session's message, its reply's spoken line read,
 * then the microphone is off. On Mac the end of the sentence sends it; on the iPhone, tap again.
 */
export type NovaSessionDictationPhase = 'idle' | 'listening' | 'sending' | 'speaking';
export type NovaSessionDictationState = Readonly<{ sessionId: string | null; phase: NovaSessionDictationPhase }>;

const IDLE: NovaSessionDictationState = Object.freeze({ sessionId: null, phase: 'idle' });
const useStore = create<NovaSessionDictationState>(() => IDLE);

export function getNovaSessionDictationState(): NovaSessionDictationState {
  return useStore.getState();
}

/** Nova (Mac) : l'écoute ambiante suit la dictée de session (`nova/ecoute/novaEcouteSignaux`). */
export function subscribeNovaSessionDictationState(listener: () => void): () => void {
  return useStore.subscribe(listener);
}

export function useNovaSessionDictationState(): NovaSessionDictationState {
  return useStore((state) => state);
}

// The Assistant vocal paused for a dictation in its own Nova session: resumed once the dictation ends.
let resumeVoiceAssistant: (() => Promise<void>) | null = null;

function setState(next: NovaSessionDictationState): void {
  useStore.setState(next, true);
  if (next.phase === 'idle' && resumeVoiceAssistant) {
    const resume = resumeVoiceAssistant;
    resumeVoiceAssistant = null;
    novaSpeechDiag('session dictation: the voice assistant listens again');
    void resume().catch(() => {});
  }
}

let speech: NovaAppleSpeech | null = null;
/** Longest wait for the session's reply to read it (the microphone is already off). */
const REPLY_WAIT_MS = 180_000;
let run = 0;

/** True when the session composer mic uses this one-shot dictation (Nova build, Fred's dictation chosen and available). */
export async function canUseNovaSessionDictation(): Promise<boolean> {
  if (!isNovaVoiceBuild() || !isNovaAppleSpeechSelected()) return false;
  return await isNovaAppleSpeechAvailable().catch(() => false);
}

/** Ends everything: no recognition, no playback, state back to off. */
export function stopNovaSessionDictation(): void {
  run += 1;
  speech?.cancel();
  speech = null;
  localVoicePlaybackController.interrupt();
  clearNovaLiveTranscript();
  setState(IDLE);
}

/**
 * The user edited the dictated text in the composer: no automatic send. The microphone stops, the
 * text stays in the composer, and it is sent only with the Send button (or Enter).
 */
export function cancelNovaSessionDictationAutoSend(sessionId: string, textLength: number): void {
  const current = getNovaSessionDictationState();
  if (current.phase !== 'listening' || current.sessionId !== sessionId) return;
  novaSpeechDiag(`auto-send cancelled: user edited text (${textLength} chars in the composer)`);
  run += 1;
  speech?.cancel();
  speech = null;
  clearNovaLiveTranscript();
  setState(IDLE);
}

/**
 * The composer was sent by hand during the dictation: that send is the dictation's only send. The
 * microphone stops and a late final result is ignored (it neither sends nor rewrites the field).
 */
export function markNovaSessionDictationSentManually(sessionId: string): void {
  const current = getNovaSessionDictationState();
  if (current.phase !== 'listening' || current.sessionId !== sessionId) return;
  novaSpeechDiag('auto-send cancelled: sent manually');
  releaseNovaLiveComposerMirrors(sessionId);
  run += 1;
  speech?.cancel();
  speech = null;
  clearNovaLiveTranscript();
  setState(IDLE);
}

/** Composer mic press: start a one-shot dictation, or (while it runs) send now (iPhone) / stop. */
export async function toggleNovaSessionDictation(sessionId: string): Promise<void> {
  const current = getNovaSessionDictationState();
  if (current.phase === 'listening' && current.sessionId === sessionId && speech) {
    novaSpeechDiag('session dictation: finish requested');
    speech.finish();
    return;
  }
  if (current.phase !== 'idle') {
    // A press while it listens, or right after it sent (the reply awaited or read), turns
    // everything off; it never reopens the microphone. The next press dictates again.
    novaSpeechDiag(`session dictation: stopped by the user (${current.phase})`);
    stopNovaSessionDictation();
    return;
  }

  // One microphone at a time. In the Nova session itself, the Assistant vocal only pauses while this
  // dictation runs; any other running voice assistant is ended (its pill goes off).
  const voiceAssistantSessionId = getLocalVoiceState().sessionId;
  if (voiceAssistantSessionId) {
    const resume = voiceAssistantSessionId === sessionId ? await pauseNovaPillListening(sessionId) : null;
    if (resume) {
      novaSpeechDiag('session dictation: the voice assistant pauses during the dictation');
      resumeVoiceAssistant = resume;
    } else {
      novaSpeechDiag('session dictation: ending the voice assistant first');
      await stopLocalVoiceSession().catch(() => {});
    }
  }
  const myRun = ++run;
  let delivered = false;
  setState({ sessionId, phase: 'listening' });
  novaSpeechDiag(`session dictation: start for ${sessionId}`);
  try {
    speech = await startNovaAppleSpeech({
      autoEnd: Platform.OS === 'web',
      onPartial: (text) => {
        if (run === myRun) setNovaLiveTranscript(sessionId, text);
      },
      onFinal: (text) => {
        // Exactly one send per dictation, whatever the engine delivers afterwards.
        if (run !== myRun || delivered) return;
        delivered = true;
        speech = null;
        void sendOnce(sessionId, text.trim(), myRun);
      },
    });
  } catch (error) {
    novaSpeechDiag(`session dictation: could not start: ${error instanceof Error ? error.message : String(error)}`);
    if (run === myRun) stopNovaSessionDictation();
    throw error;
  }
}

/**
 * Nova (Mac): a sentence the ambient listening judged addressed to Nova goes the way of a finished
 * dictation (sent once with the spoken-line instruction, its reply read aloud), without opening the
 * microphone. Never over a dictation that is listening: what Romain dictates goes through it.
 */
export async function sendNovaAmbientTurn(sessionId: string, text: string): Promise<void> {
  if (getNovaSessionDictationState().phase === 'listening') {
    novaSpeechDiag('ambient listening: a dictation is listening, sentence not sent');
    return;
  }
  run += 1;
  speech?.cancel();
  speech = null;
  localVoicePlaybackController.interrupt();
  novaSpeechDiag(`ambient listening: sentence sent to Nova (${text.length} chars)`);
  await sendOnce(sessionId, text.trim(), run);
}

async function sendOnce(sessionId: string, text: string, myRun: number): Promise<void> {
  clearNovaLiveTranscript();
  if (!text) {
    novaSpeechDiag('session dictation: nothing heard, microphone off');
    if (run === myRun) setState(IDLE);
    return;
  }
  setState({ sessionId, phase: 'sending' });
  const settings = storage.getState().settings as any;
  const speechMode = getNovaVoicePrefs().speechMode;
  const baseline = captureSessionTurnBaseline(sessionId);
  let submittedUserLocalId: string | undefined;
  try {
    const novaMessage = speechMode === 'summary' ? withNovaSpokenLineInstruction(text) : null;
    const submission = await sync.submitMessage(sessionId, novaMessage?.text ?? text, novaMessage?.displayText, undefined, {
      callerSurface: 'voice_turn',
      forceImmediate: true,
    });
    submittedUserLocalId = submission?.localId;
    // This dictation reads its own reply; the Nova conversation reader leaves it alone.
    markNovaReplyReadByTurn(submittedUserLocalId);
    novaSpeechDiag(`session dictation: sent once (${text.length} chars), microphone off`);
  } catch (error) {
    novaSpeechDiag(`session dictation: send failed: ${error instanceof Error ? error.message : String(error)}`);
    if (run === myRun) setState(IDLE);
    return;
  }

  const { config } = resolveLocalVoiceAdapterSettings(settings);
  if (config?.tts?.autoSpeakReplies === false || speechMode === 'off') {
    if (run === myRun) setState(IDLE);
    return;
  }
  const abort = new AbortController();
  const startedAt = Date.now();
  // The wait for the reply ends with the dictation run, or after REPLY_WAIT_MS at most.
  const stopIfCancelled = setInterval(() => {
    if (run !== myRun || Date.now() - startedAt > REPLY_WAIT_MS) abort.abort();
  }, 250);
  try {
    novaSpeechDiag('session dictation: waiting for the reply');
    const reply = await waitForTurnFinalAssistantText({ sessionId, baseline, signal: abort.signal, submittedUserLocalId });
    novaSpeechDiag(`session dictation: reply ${reply ? `received (${reply.length} chars)` : 'not received'}`);
    // Not read here (no reply yet, or a newer dictation): the Nova conversation reader reads it when it comes.
    if (!reply || run !== myRun) {
      releaseNovaReplyReadByTurn(submittedUserLocalId);
      return;
    }
    setState({ sessionId, phase: 'speaking' });
    const spokenText = speechMode === 'summary' ? selectNovaSpokenText(reply) : reply;
    novaSpeechDiag(`session dictation: speaking the reply (${spokenText.length} of ${reply.length} chars)`);
    await speakAssistantText({
      text: spokenText,
      settings,
      networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
      registerPlaybackStopper: localVoicePlaybackController.registerStopper,
      onSpeaking: () => {},
    });
  } catch (error) {
    // The reply stays on screen; reading it is best effort.
    novaSpeechDiag(`session dictation: reply not read (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    clearInterval(stopIfCancelled);
    if (run === myRun) setState(IDLE);
    novaSpeechDiag('session dictation: done, microphone and reading off');
  }
}
