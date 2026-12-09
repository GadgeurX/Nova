import { Platform } from 'react-native';
import { AudioModule, RecordingPresets } from 'expo-audio';

import { requestMicrophonePermission, showMicrophonePermissionDeniedAlert } from '@/utils/platform/microphonePermissions';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { storage } from '@/sync/domains/state/storage';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, type RpcErrorCarrier } from '@/sync/runtime/rpcErrors';
import { createDeviceSttController, type DeviceSttController } from '@/voice/input/DeviceSttController';
import { createSherpaStreamingSttController } from '@/voice/input/SherpaStreamingSttController';
import { MissingGeminiApiKeyError, MissingSttBaseUrlError, transcribeRecordedAudioWithProvider } from '@/voice/input/transcribeRecordedAudioWithProvider';
import { resolveSttFailureCode } from '@/voice/input/sttRequestError';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { findVoiceConversationSessionId } from '@/voice/sessionBinding/voiceConversationSession';
import { voiceAgentSessions } from '@/voice/agent/voiceAgentSessions';
import { speakAssistantText } from '@/voice/output/speakAssistantText';
import { captureNovaConversationSeq, markNovaConversationHeard } from '@/nova/unread/markNovaConversationHeard';
import { resolveVoiceNetworkTimeoutMs } from '@/voice/runtime/fetchWithTimeout';
import { localVoicePlaybackController as playbackController } from '@/voice/runtime/VoicePlaybackController';
import { voiceActivityController } from '@/voice/activity/voiceActivityController';
import { resetVoiceAgentPersistenceState } from '@/voice/persistence/resetVoiceAgentPersistenceState';
import { appendVoiceConversationAssistantText } from '@/voice/sessionBinding/voiceConversationTranscript';
import {
  resolveVoiceSessionBindingByControlSessionId,
  resolveVoiceSessionBindingByConversationSessionId,
} from '@/voice/sessionBinding/resolveVoiceSessionBinding';

import type { LocalVoiceState, LocalVoiceStatus } from './localVoiceState';
import {
  getLocalVoiceState,
  patchLocalVoiceState,
  resolveLocalVoiceError,
} from './localVoiceState';
import {
  isHandsFreeSttEnabled,
  isVoiceBargeInEnabled,
  resolveLocalSttProvider,
  resolveLocalVoiceAdapterSettings,
} from './localVoiceSettings';
import { prepareVoiceTextTurn, sendVoiceTextTurn as sendVoiceTextTurnImpl } from './sendVoiceTextTurn';
import { stopReadAloud } from './readAloudState';
import { setNovaLiveTranscript } from '@/voice/nova/novaLiveTranscript';
import { getNovaVoicePrefs, isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';
import { armNovaVoiceInterrupt } from '@/voice/nova/novaVoiceInterrupt';
import { createNovaWhisperInput } from '@/voice/nova/novaWhisperInput';
import { createNovaAppleSttController } from '@/voice/nova/fred/NovaAppleSttController';
import { isNovaAppleSpeechAvailable, isNovaAppleSpeechSelected, novaSpeechDiag } from '@/voice/nova/fred/novaAppleSpeech';
import { resolveNovaSttRouting } from '@/voice/nova/fred/novaSttRouting';
import { extractNovaWakeRequest, containsNovaWakeWord } from '@/voice/nova/novaWakeWord';
import { playNovaWakeChime } from '@/voice/nova/novaWakeChime';
import { clearNovaSessionVoiceStart, isNovaDirectSessionVoice, isNovaPillSession } from '@/voice/nova/novaSessionVoiceRoute';
import { getNovaVoiceState, novaVoiceTransition } from '@/voice/nova/novaVoiceStateMachine';
import { selectNovaSpokenText } from '@/voice/nova/novaSpokenSummary';

export type { LocalVoiceState, LocalVoiceStatus } from './localVoiceState';
export { getLocalVoiceState, useLocalVoiceStatus, subscribeLocalVoiceState } from './localVoiceState';

let recorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
let inFlight: Promise<void> | null = null;
// Input startup can be awaiting native permission/preparation before status becomes recording.
let inputStartup: Promise<void> | null = null;
let inputShutdown: Promise<unknown> | null = null;
let activeTurnAbortController: AbortController | null = null;
let activeTurnAbortSessionId: string | null = null;

const expoDeviceSttController = createDeviceSttController({
  setState: patchLocalVoiceState,
  getSettings: () => storage.getState().settings as any,
  onTranscript: setNovaLiveTranscript,
  canAutoStopTurn: () => !inFlight,
  onAutoStopTurn: (sessionId: string) => {
    if (inFlight) return;
    inFlight = stopDeviceSpeechRecognitionAndSend(sessionId)
      .catch((error) => {
        // Hands-free auto-stop has no awaiting caller; surface the failure on the voice surface.
        patchLocalVoiceState({ status: 'idle', ...resolveLocalVoiceError(error, 'stt_failed') });
      })
      .finally(() => {
        inFlight = null;
      });
  },
});
// Nova: Fred's on-device dictation (Apple), chosen in the Nova voice settings, takes the place of the
// device recognizer whatever STT provider the voice settings name.
const novaAppleSttController = createNovaAppleSttController({
  setState: patchLocalVoiceState,
  onTranscript: (sessionId: string, text: string) => setNovaLiveTranscript(sessionId, novaWakeLiveText(sessionId, text)),
  canAutoStopTurn: () => !inFlight,
  onAutoStopTurn: (sessionId: string) => {
    if (inFlight) return;
    inFlight = stopDeviceSpeechRecognitionAndSend(sessionId)
      .catch((error) => {
        patchLocalVoiceState({ status: 'idle', ...resolveLocalVoiceError(error, 'stt_failed') });
      })
      .finally(() => {
        inFlight = null;
      });
  },
});
let novaAppleSpeechAvailable = false;
/** Asked when a voice turn starts: the desktop bridge is not ready when this module loads. */
async function refreshNovaAppleSpeechAvailability(): Promise<void> {
  if (!isNovaAppleSpeechSelected()) return;
  novaAppleSpeechAvailable = await isNovaAppleSpeechAvailable().catch(() => false);
}
function isNovaAppleSttInUse(): boolean {
  return isNovaVoiceBuild() && novaAppleSpeechAvailable && isNovaAppleSpeechSelected();
}
const deviceSttController: DeviceSttController = {
  start: (sessionId) => (isNovaAppleSttInUse() ? novaAppleSttController : expoDeviceSttController).start(sessionId),
  stop: async (sessionId) => {
    const [apple, device] = await Promise.all([novaAppleSttController.stop(sessionId), expoDeviceSttController.stop(sessionId)]);
    return apple || device;
  },
  setHandsFreeSession: (sessionId) => {
    novaAppleSttController.setHandsFreeSession(sessionId);
    expoDeviceSttController.setHandsFreeSession(sessionId);
  },
  clearHandsFreeSession: (sessionId) => {
    novaAppleSttController.clearHandsFreeSession(sessionId);
    expoDeviceSttController.clearHandsFreeSession(sessionId);
  },
  isHandsFreeSession: (sessionId) =>
    novaAppleSttController.isHandsFreeSession(sessionId) || expoDeviceSttController.isHandsFreeSession(sessionId),
};
/** The STT provider to run: the device input when Fred's dictation is in use. */
function resolveEngineSttProvider(settings: unknown): ReturnType<typeof resolveLocalSttProvider> {
  const routing = resolveNovaSttRouting({
    appleSelected: isNovaVoiceBuild() && isNovaAppleSpeechSelected(),
    appleAvailable: novaAppleSpeechAvailable,
    settingsProvider: resolveLocalSttProvider(settings as any),
  });
  return routing.kind === 'provider' ? routing.provider : 'device';
}
/** Fred's dictation is chosen but cannot run here: a visible error, never a silent other recognizer. */
function novaAppleSpeechUnavailable(): boolean {
  return isNovaVoiceBuild() && isNovaAppleSpeechSelected() && !novaAppleSpeechAvailable;
}
const sherpaSttController = createSherpaStreamingSttController({
  setState: patchLocalVoiceState,
  getSettings: () => storage.getState().settings as any,
  canAutoStopTurn: () => !inFlight,
  onAutoStopTurn: (sessionId: string) => {
    if (inFlight) return;
    inFlight = stopSherpaSpeechRecognitionAndSend(sessionId).finally(() => {
      inFlight = null;
    });
  },
});

/** Nova: transcribes a recorded web blob with the configured STT provider (live partials). */
async function transcribeNovaRecording(blob: Blob): Promise<string | null> {
  const uri = URL.createObjectURL(blob);
  try {
    return await transcribeRecordedAudioWithProvider({ uri, settings: storage.getState().settings as any });
  } finally {
    URL.revokeObjectURL(uri);
  }
}

// Nova: Whisper (openai_compat) input on web with live partial text and hands-free endpointing.
const novaWhisperInput = createNovaWhisperInput({
  getPrefs: getNovaVoicePrefs,
  transcribeSnapshot: transcribeNovaRecording,
  onPartial: setNovaLiveTranscript,
  canAutoStopTurn: () => !inFlight,
  onAutoStopTurn: (sessionId: string) => {
    if (inFlight) return;
    inFlight = stopAndSendRecordedTurn(sessionId)
      .catch((error) => {
        patchLocalVoiceState({ status: 'idle', ...resolveLocalVoiceError(error, 'stt_failed') });
      })
      .finally(() => {
        inFlight = null;
      });
  },
});

/** Nova input replaces the recorder for Whisper on web, unless both of its features are off. */
function shouldUseNovaWhisperInput(provider: ReturnType<typeof resolveLocalSttProvider>): boolean {
  if (provider !== 'openai_compat' || !novaWhisperInput.isSupported()) return false;
  const prefs = getNovaVoicePrefs();
  return prefs.liveText || prefs.whisperHandsFree;
}

function isUnsupportedVoiceAgentPrewarmError(error: unknown): boolean {
  const carrier: RpcErrorCarrier =
    error && typeof error === 'object'
      ? (error as RpcErrorCarrier)
      : { message: typeof error === 'string' ? error : undefined };
  return isRpcMethodNotAvailableError(carrier) || isRpcMethodNotFoundError(carrier);
}

function isAbortedVoiceTurnError(error: unknown): boolean {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return error instanceof Error && error.message === 'turn_aborted';
}

/**
 * Runs one voice turn. Failures never reject: they are surfaced through the local voice error state
 * (rendered by the voice surface) so hands-free loops keep running and fire-and-forget callers do
 * not produce unhandled rejections. A more specific error already recorded by the turn is kept.
 */
async function runVoiceTurnWithSendFailureHandling(
  sessionId: string,
  runner: (signal: AbortSignal) => Promise<void>,
): Promise<{ bargedIn: boolean }> {
  patchLocalVoiceState({ error: null });
  let signal: AbortSignal | null = null;
  // Nova: speaking over the reply (preference, off by default) stops it; the caller then listens.
  const voiceInterrupt = armNovaVoiceInterrupt({ sessionId, interrupt: () => playbackController.interrupt() });
  try {
    await runAbortableVoiceTurn(sessionId, (turnSignal) => {
      signal = turnSignal;
      return runner(turnSignal);
    });
  } catch (error) {
    if (isAbortedVoiceTurnError(error) || (signal as AbortSignal | null)?.aborted) {
      return { bargedIn: false };
    }
    if (!getLocalVoiceState().error) {
      patchLocalVoiceState({ status: 'idle', sessionId, ...resolveLocalVoiceError(error, 'send_failed') });
    }
  } finally {
    voiceInterrupt.dispose();
  }
  return { bargedIn: voiceInterrupt.triggered() };
}

async function startRecording(sessionId: string): Promise<void> {
  const permission = await requestMicrophonePermission();
  if (!permission.granted) {
    showMicrophonePermissionDeniedAlert(permission.canAskAgain);
    return;
  }

  // Expo's types describe the native module; its web namespace exposes AudioRecorderWeb.
  const audioModule = AudioModule as typeof AudioModule & {
    AudioRecorderWeb?: typeof AudioModule.AudioRecorder;
  };
  const Recorder = audioModule.AudioRecorderWeb ?? audioModule.AudioRecorder;
  const nextRecorder = new Recorder(RecordingPresets.HIGH_QUALITY);
  try {
    await nextRecorder.prepareToRecordAsync();
    nextRecorder.record();
    recorder = nextRecorder;
    patchLocalVoiceState({ status: 'recording', sessionId, error: null });
  } catch (error) {
    try {
      await nextRecorder.stop?.();
    } catch {
      // best-effort
    }
    recorder = null;
    patchLocalVoiceState({ status: 'idle', sessionId: null, error: 'recording_start_failed' });
    throw error;
  }
}

async function startNovaWhisperRecording(sessionId: string): Promise<void> {
  const permission = await requestMicrophonePermission();
  if (!permission.granted) {
    novaWhisperInput.clearHandsFreeSession(sessionId);
    showMicrophonePermissionDeniedAlert(permission.canAskAgain);
    return;
  }
  try {
    await novaWhisperInput.start(sessionId);
    patchLocalVoiceState({ status: 'recording', sessionId, error: null });
  } catch (error) {
    novaWhisperInput.clearHandsFreeSession(sessionId);
    patchLocalVoiceState({ status: 'idle', sessionId: null, error: 'recording_start_failed' });
    throw error;
  }
}

function prepareLocalVoiceTextTurn(sessionId: string) {
  return prepareVoiceTextTurn({ sessionId, playbackController, voiceAgentSessions });
}

function trackInputShutdown<T>(stopping: Promise<T>): Promise<T> {
  const owned = stopping.finally(() => {
    if (inputShutdown === owned) inputShutdown = null;
  });
  inputShutdown = owned;
  return owned;
}

async function stopAndSendRecordedTurn(sessionId: string): Promise<void> {
  if (novaWhisperInput.isActive(sessionId)) {
    await stopAndSendNovaWhisperTurn(sessionId);
    return;
  }
  if (!recorder) {
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return;
  }

  const dispatch = prepareLocalVoiceTextTurn(sessionId);
  patchLocalVoiceState({ status: 'transcribing', error: null });
  let uri: string | null = null;
  try {
    await trackInputShutdown(recorder.stop());
    uri = recorder.uri;
  } catch {
    recorder = null;
    patchLocalVoiceState({ status: 'idle', sessionId, error: 'recording_stop_failed' });
    return;
  }
  recorder = null;

  if (!uri) {
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return;
  }

  const settings = storage.getState().settings as any;
  const text = await transcribeRecordedTurnAudio(sessionId, uri, settings);
  if (!text) return;

  const { bargedIn } = await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    dispatch({
      settings,
      userText: text,
      signal,
    }),
  );
  if (bargedIn) await startLocalVoiceInput(sessionId, resolveEngineSttProvider(storage.getState().settings));
}

/**
 * Transcribes a finished recording. Returns null (state already patched) when there is no text or
 * the provider failed; missing configuration is rethrown for the caller.
 */
async function transcribeRecordedTurnAudio(sessionId: string, uri: string, settings: any): Promise<string | null> {
  let text: string | null = null;
  try {
    text = await transcribeRecordedAudioWithProvider({ uri, settings });
  } catch (error) {
    if (error instanceof MissingSttBaseUrlError) {
      patchLocalVoiceState({ status: 'idle', sessionId, error: 'missing_stt_base_url' });
      throw error;
    }
    if (error instanceof MissingGeminiApiKeyError) {
      patchLocalVoiceState({ status: 'idle', sessionId, error: 'missing_stt_api_key' });
      throw error;
    }
    patchLocalVoiceState({ status: 'idle', sessionId, error: resolveSttFailureCode(error) });
    return null;
  }

  if (!text) {
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return null;
  }
  return text;
}

function isNovaWhisperHandsFree(sessionId: string): boolean {
  return novaWhisperInput.isHandsFreeSession(sessionId) && getNovaVoicePrefs().whisperHandsFree;
}

/** Nova: one Whisper turn from the web capture; hands-free listens again once the reply is spoken. */
async function stopAndSendNovaWhisperTurn(sessionId: string): Promise<void> {
  const dispatch = prepareLocalVoiceTextTurn(sessionId);
  patchLocalVoiceState({ status: 'transcribing', error: null });
  const blob = await trackInputShutdown(novaWhisperInput.stop(sessionId));
  if (!blob) {
    if (isNovaWhisperHandsFree(sessionId)) {
      await startLocalVoiceInput(sessionId, 'openai_compat');
      return;
    }
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return;
  }

  const settings = storage.getState().settings as any;
  const uri = URL.createObjectURL(blob);
  let text: string | null;
  try {
    text = await transcribeRecordedTurnAudio(sessionId, uri, settings);
  } finally {
    URL.revokeObjectURL(uri);
  }
  if (!text) {
    // Noise or an empty transcript: keep listening in hands-free (a provider error stops the loop).
    if (isNovaWhisperHandsFree(sessionId) && !getLocalVoiceState().error) {
      await startLocalVoiceInput(sessionId, 'openai_compat');
    }
    return;
  }
  setNovaLiveTranscript(sessionId, text);

  const { bargedIn } = await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    dispatch({
      settings,
      userText: text,
      signal,
    }),
  );

  // The reply has finished playing here: listening again cannot capture Nova's own voice.
  if (isNovaWhisperHandsFree(sessionId) || bargedIn) {
    await startLocalVoiceInput(sessionId, 'openai_compat');
  }
}

async function startLocalVoiceInput(sessionId: string, provider: ReturnType<typeof resolveLocalSttProvider>): Promise<void> {
  stopReadAloud();
  const starting = provider === 'device' ? deviceSttController.start(sessionId)
    : provider === 'local_neural' ? sherpaSttController.start(sessionId)
      : shouldUseNovaWhisperInput(provider) ? startNovaWhisperRecording(sessionId) : startRecording(sessionId);
  inputStartup = starting;
  try {
    await starting;
  } finally {
    if (inputStartup === starting) inputStartup = null;
  }
}

async function stopLocalVoiceInput(sessionId: string): Promise<void> {
  // Disable endpointing before stopping recognition so discarded input cannot submit or re-arm.
  deviceSttController.clearHandsFreeSession(sessionId);
  sherpaSttController.clearHandsFreeSession(sessionId);
  novaWhisperInput.clearHandsFreeSession(sessionId);
  novaWhisperInput.cancel();
  const activeRecorder = recorder;
  const stopRecorder = async () => {
    if (!activeRecorder) return;
    await activeRecorder.stop();
    if (recorder === activeRecorder) recorder = null;
  };
  await trackInputShutdown(Promise.all([
    stopRecorder(),
    deviceSttController.stop(sessionId),
    sherpaSttController.stop(sessionId),
  ]));
}

async function stopDeviceSpeechRecognitionAndSend(sessionId: string): Promise<void> {
  const dispatch = prepareLocalVoiceTextTurn(sessionId);
  patchLocalVoiceState({ status: 'transcribing', error: null });

  const heard = await trackInputShutdown(deviceSttController.stop(sessionId));
  novaSpeechDiag(`voice turn: dictation stopped, ${heard.length} chars for session ${sessionId}`);
  const text = resolveNovaWakeTurnText(sessionId, heard);
  const novaAssistant = isNovaVoiceBuild() && isNovaPillSession(sessionId);
  if (text === null) {
    // Nova: no wake word yet, nothing leaves the Mac; listen again.
    if (novaAssistant) novaVoiceTransition('nothing_heard');
    await startLocalVoiceInput(sessionId, 'device');
    return;
  }
  // Nova: one send per utterance. The state machine accepts « heard » only while listening.
  if (novaAssistant && text && novaVoiceTransition('heard', `${text.length} chars`) !== 'sending') {
    novaSpeechDiag('voice turn: not sent, a turn is already in progress');
    return;
  }
  if (novaAssistant && !text) novaVoiceTransition('nothing_heard');
  if (!text && isNovaDirectSessionVoice(sessionId)) {
    endNovaSessionOneShot(sessionId);
    return;
  }
  if (!text) {
    if (
      !isNovaDirectSessionVoice(sessionId)
      && (novaAgentConversationContinues(sessionId)
        || (deviceSttController.isHandsFreeSession(sessionId) && isHandsFreeSttEnabled(storage.getState().settings)))
    ) {
      await startLocalVoiceInput(sessionId, 'device');
      return;
    }
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return;
  }

  const settings = storage.getState().settings as any;
  const { bargedIn } = await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    dispatch({
      settings,
      userText: text,
      signal,
    }),
  );

  // Nova: a session's composer mic is one shot (one dictation, sent, then the mic stops).
  if (isNovaDirectSessionVoice(sessionId)) {
    endNovaSessionOneShot(sessionId);
    return;
  }
  if (
    bargedIn
    || novaAgentConversationContinues(sessionId)
    || (deviceSttController.isHandsFreeSession(sessionId) && isHandsFreeSttEnabled(storage.getState().settings))
  ) {
    novaSpeechDiag('voice turn: listening again');
    if (isNovaVoiceBuild() && isNovaPillSession(sessionId)) novaVoiceTransition('listen_again');
    await startLocalVoiceInput(sessionId, 'device');
  }
}

/**
 * Nova: a session's composer mic is one shot. The voice ends right after the turn: no listening loop
 * (hands-free included), the composer and the global pill go back to off. The stop runs once this
 * turn's own in-flight work has settled (stopping from inside it would wait on itself).
 */
function endNovaSessionOneShot(sessionId: string): void {
  deviceSttController.clearHandsFreeSession(sessionId);
  sherpaSttController.clearHandsFreeSession(sessionId);
  novaWhisperInput.clearHandsFreeSession(sessionId);
  setTimeout(() => {
    void (async () => {
      if (getLocalVoiceState().sessionId === sessionId) await stopLocalVoiceSession().catch(() => {});
      if (getLocalVoiceState().sessionId === sessionId) {
        patchLocalVoiceState({ status: 'idle', sessionId: null, error: null });
      }
      clearNovaSessionVoiceStart();
      novaSpeechDiag(`voice turn: session one shot, microphone stopped (state ${getLocalVoiceState().status}, session ${getLocalVoiceState().sessionId ?? 'none'})`);
    })();
  }, 0);
}

/** Nova: the Assistant vocal's session (the shared Nova session, or the legacy voice agent id). */
function isNovaAssistantSession(sessionId: string): boolean {
  return isNovaPillSession(sessionId) || sessionId === VOICE_AGENT_GLOBAL_SESSION_ID;
}

/** Nova: the voice agent waits for « Nova » (Mac, Fred's behavior); a turn after the bare name is the request. */
let novaWakeArmed = false;
function novaWakeWordApplies(sessionId: string): boolean {
  return isNovaVoiceBuild()
    && isNovaAssistantSession(sessionId)
    && Platform.OS === 'web'
    && getNovaVoicePrefs().agentWakeWord;
}
/**
 * The text to send for this dictation: `null` to send nothing and listen again (no wake word, or
 * only « Nova » was said, which arms the next sentence), otherwise the request (possibly empty).
 */
function resolveNovaWakeTurnText(sessionId: string, heard: string): string | null {
  if (!novaWakeWordApplies(sessionId)) return heard;
  if (novaWakeArmed) {
    if (!heard) return null;
    novaWakeArmed = false;
    novaSpeechDiag(`wake: request after the name (${heard.length} chars)`);
    return heard;
  }
  const request = extractNovaWakeRequest(heard);
  if (request === null) {
    if (heard) novaSpeechDiag(`wake: ignored, no « Nova » (${heard.length} chars, nothing sent)`);
    setNovaLiveTranscript(sessionId, '');
    return null;
  }
  if (!request) {
    novaWakeArmed = true;
    novaSpeechDiag('wake: « Nova » heard, listening for the request');
    playNovaWakeChime();
    return null;
  }
  novaSpeechDiag(`wake: « Nova » heard with the request (${request.length} chars)`);
  playNovaWakeChime();
  return request;
}

/** Live text while waiting for the wake word: nothing until « Nova » is heard, then only the request. */
function novaWakeLiveText(sessionId: string, text: string): string {
  if (!novaWakeWordApplies(sessionId) || novaWakeArmed) return text;
  if (!containsNovaWakeWord(text)) return '';
  return extractNovaWakeRequest(text) ?? '';
}

/** Nova: the voice agent (Assistant vocal) is a conversation: after each reply, listen again until stopped. */
function novaAgentConversationContinues(sessionId: string): boolean {
  if (!isNovaVoiceBuild() || !isNovaAssistantSession(sessionId)) return false;
  // iPhone: push to talk (each turn starts with a tap), the microphone is not reopened on its own.
  if (Platform.OS !== 'web') return false;
  if (novaWakeWordApplies(sessionId)) {
    const current = getLocalVoiceState();
    return current.sessionId === sessionId;
  }
  const current = getLocalVoiceState();
  return current.sessionId === sessionId && !current.error;
}

async function stopSherpaSpeechRecognitionAndSend(sessionId: string): Promise<void> {
  const dispatch = prepareLocalVoiceTextTurn(sessionId);
  patchLocalVoiceState({ status: 'transcribing', error: null });

  const text = await trackInputShutdown(sherpaSttController.stop(sessionId));
  if (!text) {
    if (sherpaSttController.isHandsFreeSession(sessionId) && isHandsFreeSttEnabled(storage.getState().settings)) {
      await startLocalVoiceInput(sessionId, 'local_neural');
      return;
    }
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    return;
  }

  const settings = storage.getState().settings as any;
  const { bargedIn } = await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    dispatch({
      settings,
      userText: text,
      signal,
    }),
  );

  if (bargedIn || (sherpaSttController.isHandsFreeSession(sessionId) && isHandsFreeSttEnabled(storage.getState().settings))) {
    await startLocalVoiceInput(sessionId, 'local_neural');
  }
}

export async function stopLocalVoiceAgent(sessionId: string): Promise<void> {
  deviceSttController.clearHandsFreeSession(sessionId);
  sherpaSttController.clearHandsFreeSession(sessionId);
  novaWhisperInput.clearHandsFreeSession(sessionId);
  await voiceAgentSessions.stop(sessionId);
}

export async function resetLocalVoiceAgentPersistence(): Promise<void> {
  await resetVoiceAgentPersistenceState({
    stop: async () => await stopLocalVoiceAgent(VOICE_AGENT_GLOBAL_SESSION_ID),
  });
}

export function isLocalVoiceAgentActive(sessionId: string): boolean {
  return voiceAgentSessions.isActive(sessionId);
}

export function appendLocalVoiceAgentContextUpdate(sessionId: string, update: string): void {
  voiceAgentSessions.appendContextUpdate(sessionId, update);
}

export function announceLocalVoiceAgentAssistantText(sessionId: string, text: string): void {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return;

  voiceActivityController.appendAssistantText(sessionId, 'local_conversation', trimmed);

  const binding =
    resolveVoiceSessionBindingByControlSessionId({ controlSessionId: sessionId })
    ?? resolveVoiceSessionBindingByConversationSessionId({ conversationSessionId: sessionId })
    ?? null;
  const conversationSessionId = typeof binding?.conversationSessionId === 'string' ? binding.conversationSessionId.trim() : '';
  if (!conversationSessionId) return;

  appendVoiceConversationAssistantText({
    conversationSessionId,
    text: trimmed,
  });
}

// Nova: how long a reply Nova wrote on its own waits for the user's turn in progress to end.
const NOVA_SESSION_REPLY_WAIT_MS = 180_000;

/**
 * Nova: reads a reply Nova wrote on its own (a child session's result relayed by the PC surveillant)
 * like the reply to a voice turn. A turn in progress goes first. The microphone pauses while Nova
 * speaks so it cannot hear itself, then listening resumes as it was.
 */
async function speakNovaSessionReply(sessionId: string, reply: string): Promise<void> {
  if (!isNovaVoiceBuild() || !isNovaPillSession(sessionId)) return;
  const heardSeq = captureNovaConversationSeq(sessionId);
  const deadline = Date.now() + NOVA_SESSION_REPLY_WAIT_MS;
  while (inFlight || inputStartup || inputShutdown || activeTurnAbortController || getNovaVoiceState() !== 'listening') {
    if (!isNovaPillSession(sessionId) || getNovaVoiceState() === 'off') return;
    if (Date.now() > deadline) {
      novaSpeechDiag('session reply: not read, a voice turn kept going');
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const speechMode = getNovaVoicePrefs().speechMode;
  if (speechMode === 'off') return;

  const announcement = (async () => {
    // Yield once so inFlight below is set before the microphone stops: auto-stop then stays off.
    await null;
    const before = getLocalVoiceState();
    const wasRecording = before.sessionId === sessionId && before.status === 'recording';
    const wasHandsFree = deviceSttController.isHandsFreeSession(sessionId);
    // What was heard so far is dropped: it never carried the wake word, or the turn would have run.
    if (wasRecording) await trackInputShutdown(deviceSttController.stop(sessionId)).catch(() => '');
    novaVoiceTransition('announce', sessionId);
    const text = speechMode === 'summary' ? selectNovaSpokenText(reply) : reply;
    novaSpeechDiag(`session reply: speaking the spoken line (${text.length} of ${reply.length} chars)`);
    const settings = storage.getState().settings as any;
    const { config } = resolveLocalVoiceAdapterSettings(settings);
    const spoken = await speakAssistantText({
      text,
      settings,
      networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
      registerPlaybackStopper: playbackController.registerStopper,
      onSpeaking: () => patchLocalVoiceState({ status: 'speaking', sessionId }),
    });
    novaVoiceTransition('spoken');
    if (spoken) markNovaConversationHeard(sessionId, heardSeq);
    if (!isNovaPillSession(sessionId)) return;
    if (wasRecording) {
      if (wasHandsFree) deviceSttController.setHandsFreeSession(sessionId);
      await startLocalVoiceInput(sessionId, 'device');
    } else if (getLocalVoiceState().sessionId === sessionId && getLocalVoiceState().status === 'speaking') {
      patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    }
  })();
  const running = announcement.finally(() => {
    if (inFlight === running) inFlight = null;
  });
  inFlight = running;
  await running;
}

/**
 * Nova: reads a reply of the Nova conversation that no voice turn reads. While the Assistant vocal
 * runs in that session, it goes through the Assistant vocal (microphone paused, turn order kept);
 * otherwise it is simply said, its spoken line only in summary mode.
 */
export async function speakNovaConversationReply(sessionId: string, reply: string): Promise<void> {
  if (!isNovaVoiceBuild()) return;
  if (isNovaPillSession(sessionId) && getNovaVoiceState() !== 'off') {
    await speakNovaSessionReply(sessionId, reply);
    return;
  }
  const speechMode = getNovaVoicePrefs().speechMode;
  if (speechMode === 'off') return;
  const settings = storage.getState().settings as any;
  const { config } = resolveLocalVoiceAdapterSettings(settings);
  if (config?.tts?.autoSpeakReplies === false) return;
  const heardSeq = captureNovaConversationSeq(sessionId);
  const text = speechMode === 'summary' ? selectNovaSpokenText(reply) : reply;
  novaSpeechDiag(`session reply: speaking the spoken line (${text.length} of ${reply.length} chars)`);
  const spoken = await speakAssistantText({
    text,
    settings,
    networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
    registerPlaybackStopper: playbackController.registerStopper,
    onSpeaking: () => {},
  });
  novaSpeechDiag(`session reply: ${spoken ? 'read' : 'not read (speech failed)'}`);
  if (spoken) markNovaConversationHeard(sessionId, heardSeq);
}

/** Nova: one line said with the voice settings, outside any turn (the relève's sentence). */
export async function speakNovaNotice(text: string): Promise<void> {
  const line = String(text ?? '').trim();
  if (!line) return;
  const settings = storage.getState().settings as any;
  const { config } = resolveLocalVoiceAdapterSettings(settings);
  await speakAssistantText({
    text: line,
    settings,
    networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
    registerPlaybackStopper: playbackController.registerStopper,
    onSpeaking: () => {},
  });
}

/**
 * Nova: the composer mic of the Nova session dictates once while the Assistant vocal stays on. Its
 * listening pauses (a turn in progress ends first) and the returned function resumes it as it was.
 * Null when the session is not the Assistant vocal's.
 */
export async function pauseNovaPillListening(sessionId: string): Promise<(() => Promise<void>) | null> {
  if (!isNovaVoiceBuild() || !isNovaPillSession(sessionId)) return null;
  while (inFlight) await inFlight.catch(() => {});
  const before = getLocalVoiceState();
  const wasRecording = before.sessionId === sessionId && before.status === 'recording';
  const wasHandsFree = deviceSttController.isHandsFreeSession(sessionId);
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Held in inFlight while paused: no auto-stop, no session reply read over the dictation.
  const paused: Promise<void> = (async () => {
    await null;
    if (wasRecording) await trackInputShutdown(deviceSttController.stop(sessionId)).catch(() => '');
    await released;
  })().finally(() => {
    if (inFlight === paused) inFlight = null;
  });
  inFlight = paused;
  novaSpeechDiag(`voice turn: listening paused for a dictation in ${sessionId}`);
  return async () => {
    release();
    await paused;
    if (!wasRecording || !isNovaPillSession(sessionId) || getNovaVoiceState() === 'off') return;
    if (wasHandsFree) deviceSttController.setHandsFreeSession(sessionId);
    novaSpeechDiag('voice turn: listening again after the dictation');
    await startLocalVoiceInput(sessionId, 'device');
  };
}

export async function sendLocalVoiceAgentTextUpdate(sessionId: string, update: string): Promise<void> {
  const text = update.trim();
  if (!text) return;

  // Nova: a session event (another session ready, online, offline...) never cuts a turn the user
  // started. While a turn runs, the event joins the context of the next turn instead.
  if (isNovaVoiceBuild() && activeTurnAbortController) {
    novaSpeechDiag(`voice turn: session event kept for the next turn (${text.length} chars), the current turn goes on`);
    voiceAgentSessions.appendContextUpdate(sessionId, text);
    return;
  }

  const settings = storage.getState().settings as any;
  await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    sendVoiceTextTurnImpl({
      sessionId,
      settings,
      userText: text,
      playbackController,
      voiceAgentSessions: {
        sendTurn: (nextSessionId, userText, opts) =>
          voiceAgentSessions.sendInterruptingTextUpdate(nextSessionId, userText, opts),
      },
      signal,
    }),
  );
}

async function runAbortableVoiceTurn(sessionId: string, runner: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController();
  if (activeTurnAbortController) {
    try {
      activeTurnAbortController.abort();
    } catch {
      // ignore
    }
  }
  activeTurnAbortController = controller;
  activeTurnAbortSessionId = sessionId;
  try {
    await runner(controller.signal);
  } finally {
    if (activeTurnAbortController === controller) {
      activeTurnAbortController = null;
      activeTurnAbortSessionId = null;
    }
  }
}

/** Disarms automatic input and discards recording without ending live voice; null means no input to await. */
export function cancelLocalVoiceRecording(): Promise<void> | null {
  deviceSttController.clearHandsFreeSession();
  sherpaSttController.clearHandsFreeSession();
  novaWhisperInput.clearHandsFreeSession();
  if (inputShutdown) return inputShutdown.then(() => {});
  const starting = inputStartup;
  if (!starting && getLocalVoiceState().status !== 'recording') return null;
  return cancelRecording();

  async function cancelRecording(): Promise<void> {
    if (starting) await starting;
    if (inputShutdown) await inputShutdown;
    const current = getLocalVoiceState();
    const sessionId = current.sessionId;
    if (!sessionId) return;
    if (current.status === 'recording') {
      while (inFlight) await inFlight;
      const recording = getLocalVoiceState();
      if (recording.status === 'recording' && recording.sessionId === sessionId) {
        const stopping = stopLocalVoiceInput(sessionId);
        inFlight = stopping;
        try {
          await stopping;
        } catch (error) {
          patchLocalVoiceState(resolveLocalVoiceError(error, 'recording_stop_failed'));
          throw error;
        } finally {
          if (inFlight === stopping) inFlight = null;
        }
      }
    }

    if (getLocalVoiceState().status === 'recording' && getLocalVoiceState().sessionId === sessionId) {
      patchLocalVoiceState({ status: 'idle', sessionId, error: null });
    }
  }
}

export async function abortLocalVoiceTurn(sessionId: string): Promise<void> {
  const current = getLocalVoiceState();
  if (!current.sessionId) return;
  if (current.sessionId !== sessionId) return;

  playbackController.interrupt();
  if (activeTurnAbortController && activeTurnAbortSessionId === sessionId) {
    try {
      activeTurnAbortController.abort();
    } catch {
      // ignore
    }
  }
  await cancelLocalVoiceRecording();
  if (getLocalVoiceState().sessionId === sessionId) {
    patchLocalVoiceState({ status: 'idle', sessionId, error: null });
  }
}

export async function toggleLocalVoiceTurn(sessionId: string): Promise<void> {
  const realtimeStatus = (storage.getState() as any)?.realtimeStatus;
  if (realtimeStatus === 'connected' || realtimeStatus === 'connecting') {
    // Avoid audio-session conflicts: local voice should not start while a realtime call is active.
    return;
  }

  const initialState = getLocalVoiceState();
  const canAttemptBargeIn =
    initialState.status === 'speaking' && initialState.sessionId === sessionId && isVoiceBargeInEnabled(storage.getState().settings);
  const shouldNoopWhileSpeaking =
    initialState.status === 'speaking' && initialState.sessionId === sessionId && !isVoiceBargeInEnabled(storage.getState().settings);

  if (shouldNoopWhileSpeaking) {
    return;
  }

  if (inFlight && !canAttemptBargeIn) {
    // A tap while a turn is starting, transcribing, or waiting for its reply is not a request to
    // record once that turn finishes; cancelling a pending reply is the surface's cancel control.
    return;
  }

  const current = getLocalVoiceState();
  const prewarmLocalVoiceAgentOnConnect = (params: Readonly<{ settings: any; config: any }>): void => {
    const { config } = params;
    if (config?.conversationMode !== 'agent' || config?.agent?.prewarmOnConnect !== true) return;
    // Nova: the Assistant vocal speaks to the Nova session itself, no voice agent run to prewarm.
    if (isNovaVoiceBuild() && isNovaAssistantSession(sessionId)) return;
    const playbackEpoch = playbackController.captureEpoch();

    fireAndForget(
      (async () => {
        const networkTimeoutMs = resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000);
        const welcomeMode = config?.agent?.welcome?.mode === 'on_first_turn' ? 'on_first_turn' : 'immediate';
        const welcomeEnabled = config?.agent?.welcome?.enabled === true;
        const canSpeakWelcome = config?.tts?.autoSpeakReplies !== false;

        if (welcomeEnabled && welcomeMode === 'immediate' && canSpeakWelcome) {
          const assistantText = await voiceAgentSessions.ensureRunningAndMaybeWelcome(sessionId).catch(() => null);
          const text = typeof assistantText === 'string' ? assistantText.trim() : '';
          if (text) {
            voiceActivityController.appendAssistantText(sessionId, 'local_conversation', text);
            if (!playbackController.isEpochCurrent(playbackEpoch)) return;
            // The welcome plays while the mic is already being armed for the first turn. It only
            // owns the status when nothing else does, and hands it back when it finishes.
            let welcomeOwnsSpeakingStatus = false;
            await speakAssistantText({
              text,
              settings: params.settings,
              networkTimeoutMs,
              registerPlaybackStopper: playbackController.registerStopper,
              onSpeaking: () => {
                const state = getLocalVoiceState();
                if (state.status !== 'idle' || state.sessionId !== sessionId) return;
                welcomeOwnsSpeakingStatus = true;
                patchLocalVoiceState({ status: 'speaking' });
              },
            });
            const state = getLocalVoiceState();
            if (welcomeOwnsSpeakingStatus && state.status === 'speaking' && state.sessionId === sessionId) {
              patchLocalVoiceState({ status: 'idle' });
            }
          }
          return;
        }

        await voiceAgentSessions.ensureRunning(sessionId);
      })().catch((error) => {
        if (isUnsupportedVoiceAgentPrewarmError(error)) return;
        // The warm-up has no awaiting caller: its failure is shown on the voice surface.
        patchLocalVoiceState(resolveLocalVoiceError(error, 'voice_agent_start_failed'));
        throw error;
      }),
      { tag: 'localVoiceEngine.prewarmLocalVoiceAgentOnConnect' },
    );
  };

  if (current.status === 'speaking') {
    if (current.sessionId !== sessionId) {
      return;
    }

    if (!isVoiceBargeInEnabled(storage.getState().settings)) {
      return;
    }

    playbackController.interrupt();
    if (inFlight) {
      await inFlight.catch(() => {});
    }
  }

  if (current.status === 'idle' || current.status === 'speaking') {
    await refreshNovaAppleSpeechAvailability();
    if (novaAppleSpeechUnavailable()) {
      novaSpeechDiag('voice turn: Apple dictation chosen but unavailable');
      patchLocalVoiceState({ status: 'idle', sessionId, error: 'nova_apple_speech_unavailable', errorMessage: null });
      return;
    }
    const settings = storage.getState().settings as any;
    const { config } = resolveLocalVoiceAdapterSettings(settings);
    prewarmLocalVoiceAgentOnConnect({ settings, config });
    const sttProvider = resolveEngineSttProvider(settings);
    const useDeviceStt = sttProvider === 'device';
    const useSherpaStt = sttProvider === 'local_neural';
    deviceSttController.setHandsFreeSession(useDeviceStt && config?.handsFree?.enabled === true ? sessionId : null);
    sherpaSttController.setHandsFreeSession(useSherpaStt && config?.handsFree?.enabled === true ? sessionId : null);
    novaWhisperInput.setHandsFreeSession(
      shouldUseNovaWhisperInput(sttProvider) && getNovaVoicePrefs().whisperHandsFree ? sessionId : null,
    );
    inFlight = startLocalVoiceInput(sessionId, sttProvider).finally(() => {
      inFlight = null;
    });
    await inFlight;
    return;
  }

  if (current.status === 'recording') {
    if (current.sessionId !== sessionId) {
      return;
    }

    const settings = storage.getState().settings as any;
    const { config } = resolveLocalVoiceAdapterSettings(settings);
    const sttProvider = resolveEngineSttProvider(settings);
    const useDeviceStt = sttProvider === 'device';
    const useSherpaStt = sttProvider === 'local_neural';
    if (useDeviceStt) {
      deviceSttController.clearHandsFreeSession();
    }

    if (useSherpaStt) {
      sherpaSttController.clearHandsFreeSession();
    }

    // Nova: a tap during a hands-free Whisper turn sends it now and ends the hands-free loop.
    novaWhisperInput.clearHandsFreeSession();

    inFlight = (useDeviceStt
      ? stopDeviceSpeechRecognitionAndSend(sessionId)
      : useSherpaStt
        ? stopSherpaSpeechRecognitionAndSend(sessionId)
        : stopAndSendRecordedTurn(sessionId)).finally(() => {
      inFlight = null;
    });
    await inFlight;
  }
}

export async function stopLocalVoiceSession(): Promise<void> {
  novaWakeArmed = false;
  if (isNovaVoiceBuild() && getNovaVoiceState() !== 'off') novaVoiceTransition('stop');
  const current = getLocalVoiceState();
  if (!current.sessionId) return;

  playbackController.interrupt();

  const activeSessionId = current.sessionId;
  if (activeTurnAbortController && activeTurnAbortSessionId === activeSessionId) {
    try {
      activeTurnAbortController.abort();
    } catch {
      // ignore
    }
    activeTurnAbortController = null;
    activeTurnAbortSessionId = null;
  }

  if (typeof activeSessionId === 'string' && activeSessionId.trim().length > 0) {
    try {
      if (current.status === 'recording') await cancelLocalVoiceRecording();
      else await stopLocalVoiceInput(activeSessionId);
    } catch {
      // ignore
    }

    try {
      await voiceAgentSessions.stop(activeSessionId);
    } catch {
      // ignore
    }
  } else {
    deviceSttController.clearHandsFreeSession();
    sherpaSttController.clearHandsFreeSession();
    novaWhisperInput.clearHandsFreeSession();
  }

  patchLocalVoiceState({ status: 'idle', sessionId: null, error: null });
}
