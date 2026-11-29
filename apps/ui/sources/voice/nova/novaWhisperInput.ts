import { createEnergyEndpointDetector, type EnergyEndpointDetector } from './energyEndpointDetector';
import { createPartialTranscriber, type PartialTranscriber } from './partialTranscriber';
import { isNovaWebMicCaptureSupported, startNovaWebMicCapture, type NovaMicCapture } from './novaWebMicCapture';
import type { NovaVoicePrefs } from './novaVoicePrefs';

/** Whisper is sent the audio recorded so far this often for the live text. */
export const NOVA_PARTIAL_INTERVAL_MS = 1_200;

type Handle = {
  sessionId: string;
  capture: NovaMicCapture | null;
  detector: EnergyEndpointDetector;
  partials: PartialTranscriber | null;
  heardSpeech: boolean;
  cancelled: boolean;
};

/**
 * Nova: Whisper (openai_compat STT) input on web, replacing the expo-audio recorder for that
 * provider. It records with MediaRecorder, sends growing snapshots for live partial text, and in
 * hands-free mode ends the turn on its own when the energy detector reports the end of speech.
 */
export type NovaWhisperInput = Readonly<{
  isSupported: () => boolean;
  isActive: (sessionId: string) => boolean;
  start: (sessionId: string) => Promise<void>;
  /** Stops and returns the recording, or null when nothing was captured. */
  stop: (sessionId: string) => Promise<Blob | null>;
  cancel: () => void;
  setHandsFreeSession: (sessionId: string | null) => void;
  clearHandsFreeSession: (sessionId?: string) => void;
  isHandsFreeSession: (sessionId: string) => boolean;
}>;

export function createNovaWhisperInput(deps: Readonly<{
  getPrefs: () => NovaVoicePrefs;
  transcribeSnapshot: (blob: Blob) => Promise<string | null>;
  onPartial: (sessionId: string, text: string) => void;
  canAutoStopTurn: (sessionId: string) => boolean;
  onAutoStopTurn: (sessionId: string) => void;
  startCapture?: typeof startNovaWebMicCapture;
  isCaptureSupported?: () => boolean;
}>): NovaWhisperInput {
  const startCapture = deps.startCapture ?? startNovaWebMicCapture;
  const isCaptureSupported = deps.isCaptureSupported ?? isNovaWebMicCaptureSupported;
  let handle: Handle | null = null;
  let handsFreeSessionId: string | null = null;

  const disposeHandle = (current: Handle) => {
    current.partials?.stop();
    if (handle === current) handle = null;
  };

  const start = async (sessionId: string) => {
    if (handle) {
      handle.cancelled = true;
      handle.capture?.cancel();
      disposeHandle(handle);
    }
    const prefs = deps.getPrefs();
    const next: Handle = {
      sessionId,
      capture: null,
      detector: createEnergyEndpointDetector({ silenceMs: prefs.silenceMs }),
      partials: null,
      heardSpeech: false,
      cancelled: false,
    };
    handle = next;

    const onLevel = (level: number, nowMs: number) => {
      if (handle !== next) return;
      const event = next.detector.observe(level, nowMs);
      if (event === 'speech_start') {
        next.heardSpeech = true;
        return;
      }
      if (event !== 'end_of_speech') return;
      if (handsFreeSessionId !== sessionId || !deps.getPrefs().whisperHandsFree) return;
      if (!deps.canAutoStopTurn(sessionId)) return;
      deps.onAutoStopTurn(sessionId);
    };

    const capture = await startCapture({ record: true, onLevel });
    if (next.cancelled || handle !== next) {
      capture.cancel();
      return;
    }
    next.capture = capture;

    if (prefs.liveText) {
      next.partials = createPartialTranscriber<Blob>({
        intervalMs: NOVA_PARTIAL_INTERVAL_MS,
        // Silence before the first word is not worth a request.
        takeSnapshot: () => (next.heardSpeech ? capture.snapshot() : null),
        transcribe: deps.transcribeSnapshot,
        onPartial: (text) => {
          if (handle === next) deps.onPartial(sessionId, text);
        },
      });
      next.partials.start();
    }
  };

  const stop = async (sessionId: string): Promise<Blob | null> => {
    const current = handle;
    if (!current || current.sessionId !== sessionId) return null;
    disposeHandle(current);
    const blob = (await current.capture?.stop()) ?? null;
    // A capture that never heard speech has nothing to transcribe (Whisper invents text on silence).
    if (!current.heardSpeech) return null;
    return blob && blob.size > 0 ? blob : null;
  };

  return {
    isSupported: isCaptureSupported,
    isActive: (sessionId) => handle?.sessionId === sessionId,
    start,
    stop,
    cancel: () => {
      const current = handle;
      if (!current) return;
      current.cancelled = true;
      current.capture?.cancel();
      disposeHandle(current);
    },
    setHandsFreeSession: (sessionId) => {
      handsFreeSessionId = sessionId;
    },
    clearHandsFreeSession: (sessionId) => {
      if (sessionId && handsFreeSessionId && handsFreeSessionId !== sessionId) return;
      handsFreeSessionId = null;
    },
    isHandsFreeSession: (sessionId) => handsFreeSessionId === sessionId,
  };
}
