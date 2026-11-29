import { getLocalVoiceState, subscribeLocalVoiceState } from '@/voice/local/localVoiceState';

import { createEnergyEndpointDetector } from './energyEndpointDetector';
import { isNovaWebMicCaptureSupported, startNovaWebMicCapture, type NovaMicCapture } from './novaWebMicCapture';
import { getNovaVoicePrefs } from './novaVoicePrefs';

/** Speech must last this long over a reply before it stops the reply. */
export const NOVA_INTERRUPT_HOLD_MS = 300;

export type NovaVoiceInterruptArm = Readonly<{
  /** True once the user spoke over the reply and playback was interrupted. */
  triggered: () => boolean;
  dispose: () => void;
}>;

const INERT: NovaVoiceInterruptArm = Object.freeze({ triggered: () => false, dispose: () => {} });

/**
 * Nova: while a voice turn of `sessionId` is speaking, listens to the microphone and calls
 * `interrupt` when the user speaks for `NOVA_INTERRUPT_HOLD_MS`. The microphone is only open while
 * the status is `speaking`. Off unless the `voiceInterrupt` preference is on (there is no echo
 * cancellation of our own playback yet, so loud speakers could trigger it).
 */
export function armNovaVoiceInterrupt(params: Readonly<{
  sessionId: string;
  interrupt: () => void;
  startCapture?: typeof startNovaWebMicCapture;
  isCaptureSupported?: () => boolean;
}>): NovaVoiceInterruptArm {
  const isSupported = params.isCaptureSupported ?? isNovaWebMicCaptureSupported;
  if (!getNovaVoicePrefs().voiceInterrupt || !isSupported()) return INERT;
  const startCapture = params.startCapture ?? startNovaWebMicCapture;

  let disposed = false;
  let triggered = false;
  let capture: NovaMicCapture | null = null;
  let opening = false;

  const close = () => {
    capture?.cancel();
    capture = null;
  };

  const open = () => {
    if (capture || opening || disposed || triggered) return;
    opening = true;
    const detector = createEnergyEndpointDetector({
      silenceMs: 1_000,
      startHoldMs: NOVA_INTERRUPT_HOLD_MS,
      // Our own reply leaks into the microphone: ask for clearly louder speech than in a turn.
      minThreshold: 0.03,
    });
    startCapture({
      record: false,
      onLevel: (level, nowMs) => {
        if (disposed || triggered) return;
        if (detector.observe(level, nowMs) !== 'speech_start') return;
        triggered = true;
        close();
        params.interrupt();
      },
    }).then((opened) => {
      opening = false;
      if (disposed || triggered || !isSpeakingForSession()) {
        opened.cancel();
        return;
      }
      capture = opened;
    }, () => {
      opening = false;
    });
  };

  const isSpeakingForSession = () => {
    const state = getLocalVoiceState();
    return state.status === 'speaking' && state.sessionId === params.sessionId;
  };

  const sync = () => {
    if (disposed) return;
    if (isSpeakingForSession()) open();
    else close();
  };

  const unsubscribe = subscribeLocalVoiceState(sync);
  sync();

  return {
    triggered: () => triggered,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      close();
    },
  };
}
