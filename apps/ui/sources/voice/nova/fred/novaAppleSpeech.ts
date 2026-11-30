import { Platform } from 'react-native';
import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

import { invokeTauri, isTauriDesktop, listenTauriEvent } from '@/utils/platform/tauri';

import { getNovaVoicePrefs } from '../novaVoicePrefs';
import { FRED_END_SILENCE_S, createFredVad } from './fredEndpoint';
import {
  DEFAULT_SPEECH_CORRECTIONS,
  createSpeechVocabulary,
  parseSpeechCorrections,
  parseSpeechTerms,
  type SpeechVocabulary,
} from './speechVocabulary';

/**
 * Nova builds: Fred's on-device dictation (Apple speech recognition, modules/nova-speech) on the
 * iPhone (Expo module) and on Mac (Tauri bridge). Live text and the final text go through Fred's
 * corrections; with `autoEnd` (Mac), Fred's end of speech finishes the dictation on its own.
 */
type NativeSpeechEvent = Readonly<{
  type: 'partial' | 'final' | 'level' | 'error' | 'started' | 'log';
  text?: string;
  code?: string;
  rms?: number;
  duration?: number;
}>;

type IosNovaSpeechModule = Readonly<{
  isAvailable(locale: string): boolean;
  start(options: Readonly<{ locale: string; contextualStrings: readonly string[]; voiceProcessing: boolean }>): Promise<string | null>;
  finish(): void;
  cancel(): void;
  /** Nova: appends a diagnostic line to the app's Documents/nova-speech.log (older builds lack it). */
  log?: (line: string) => void;
  addListener(event: 'onSpeech', listener: (event: NativeSpeechEvent) => void): EventSubscription;
}>;

const LOCALE = 'fr-FR';
/** No speech at all after this long (s): the dictation ends empty. */
const NO_SPEECH_TIMEOUT_S = 12;
/** Starting includes the system permission prompts; past this, the start is reported as failed. */
const START_TIMEOUT_MS = 30_000;

function withStartTimeout<T>(promise: Promise<T>, onTimeout: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(onTimeout()), START_TIMEOUT_MS);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

let iosModule: IosNovaSpeechModule | null | undefined;
function readIosModule(): IosNovaSpeechModule | null {
  if (Platform.OS !== 'ios') return null;
  if (iosModule === undefined) iosModule = requireOptionalNativeModule<IosNovaSpeechModule>('NovaSpeech');
  return iosModule;
}

/**
 * Diagnostic line for Fred's dictation: written to ~/Library/Logs/Nova/nova-speech.log on Mac (the
 * app keeps no other readable log), to Documents/nova-speech.log on the iPhone, to the console elsewhere. Never contains the dictated text.
 */
export function novaSpeechDiag(line: string): void {
  if (Platform.OS === 'web' && isTauriDesktop()) {
    void invokeTauri('nova_speech_log', { line }).catch(() => undefined);
    return;
  }
  const ios = readIosModule();
  if (ios && typeof ios.log === 'function') {
    try {
      ios.log(line);
      return;
    } catch {
      // Fall back to the console.
    }
  }
  console.info(`[NovaSpeech] ${line}`);
}

let macAvailable = false;

/**
 * Whether Fred's dictation can run here (iPhone with the module, Mac app built with it). Only a "yes"
 * is kept: an early "no" (desktop host not ready yet) is asked again next time.
 */
export async function isNovaAppleSpeechAvailable(): Promise<boolean> {
  const ios = readIosModule();
  if (ios) return ios.isAvailable(LOCALE);
  if (Platform.OS !== 'web' || !isTauriDesktop()) return false;
  if (!macAvailable) {
    macAvailable = await invokeTauri<boolean>('nova_speech_is_available', { locale: LOCALE }).catch((error) => {
      novaSpeechDiag(`availability check failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    });
    novaSpeechDiag(`available=${macAvailable}`);
  }
  return macAvailable;
}

/** Selected in the Nova voice settings (the default in Nova builds). */
export function isNovaAppleSpeechSelected(): boolean {
  return getNovaVoicePrefs().sttEngine === 'apple';
}

function currentVocabulary(): SpeechVocabulary {
  const prefs = getNovaVoicePrefs();
  return createSpeechVocabulary({
    terms: parseSpeechTerms(prefs.speechTerms),
    corrections: [...DEFAULT_SPEECH_CORRECTIONS, ...parseSpeechCorrections(prefs.speechCorrections)],
  });
}

export type NovaAppleSpeech = Readonly<{
  /** Ends now: the final text arrives through `onFinal`. */
  finish: () => void;
  /** Ends without delivering anything. */
  cancel: () => void;
}>;

/** Starts a dictation; rejects with an Error whose message is a short code when it cannot start. */
export async function startNovaAppleSpeech(params: Readonly<{
  autoEnd: boolean;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
}>): Promise<NovaAppleSpeech> {
  novaSpeechDiag(`start requested (autoEnd=${params.autoEnd})`);
  const vocabulary = currentVocabulary();
  const vad = params.autoEnd
    ? createFredVad({
      endSilence: (getNovaVoicePrefs().speechPauseMs ?? FRED_END_SILENCE_S * 1000) / 1000,
      noSpeechTimeout: NO_SPEECH_TIMEOUT_S,
    })
    : null;
  let done = false;
  let partialCount = 0;
  let stopListening: () => void = () => {};
  let finishNative: () => void = () => {};
  let cancelNative: () => void = () => {};

  const end = () => {
    done = true;
    stopListening();
  };
  const handle = (event: NativeSpeechEvent) => {
    if (done) return;
    if (event.type === 'log') {
      novaSpeechDiag(`native: ${event.text ?? ''}`);
    } else if (event.type === 'partial' && event.text) {
      partialCount += 1;
      if (partialCount === 1 || partialCount % 10 === 0) novaSpeechDiag(`partial #${partialCount}: ${event.text.length} chars`);
      const text = vocabulary.correct(event.text);
      vad?.noteTranscript(text);
      params.onPartial(text);
    } else if (event.type === 'final') {
      novaSpeechDiag(`final: ${(event.text ?? '').trim().length} chars`);
      end();
      params.onFinal(vocabulary.correct(event.text ?? '').trim());
    } else if (event.type === 'level' && vad && typeof event.rms === 'number' && typeof event.duration === 'number') {
      const result = vad.feed(event.rms, event.duration);
      if (result === 'speechStarted') novaSpeechDiag('speech started (energy)');
      if (result === 'endOfSpeech' || result === 'noSpeech') {
        novaSpeechDiag(`end: ${result}`);
        finishNative();
      }
    } else if (event.type === 'error') {
      novaSpeechDiag(`error after start: ${event.code ?? event.text ?? 'unknown'}`);
      // Errors after the start end the dictation with what was understood (Fred delivers too).
      finishNative();
    }
  };

  const ios = readIosModule();
  if (ios) {
    const subscription = ios.addListener('onSpeech', handle);
    stopListening = () => subscription.remove();
    finishNative = () => ios.finish();
    cancelNative = () => ios.cancel();
    const error = await withStartTimeout(
      ios.start({ locale: LOCALE, contextualStrings: vocabulary.contextualStrings, voiceProcessing: getNovaVoicePrefs().speechVoiceProcessing }),
      () => 'start-timeout',
    );
    if (error) {
      novaSpeechDiag(`start failed: ${error}`);
      end();
      throw new Error(error);
    }
  } else {
    let startedOk = false;
    let resolveStart: (error: string | null) => void = () => {};
    const started = new Promise<string | null>((resolve) => {
      resolveStart = resolve;
    });
    const unlisten = await listenTauriEvent<NativeSpeechEvent>('nova-speech', (event) => {
      if (event.type === 'started') {
        novaSpeechDiag(`native started: ${event.text ?? ''}`);
        resolveStart(null);
      }
      else if (event.type === 'error' && !startedOk) resolveStart(event.code ?? event.text ?? 'error');
      else handle(event);
    });
    stopListening = unlisten;
    finishNative = () => void invokeTauri('nova_speech_finish').catch(() => undefined);
    cancelNative = () => void invokeTauri('nova_speech_cancel').catch(() => undefined);
    await invokeTauri('nova_speech_start', {
      locale: LOCALE,
      contextualStrings: vocabulary.contextualStrings,
      voiceProcessing: getNovaVoicePrefs().speechVoiceProcessing,
    });
    const error = await withStartTimeout(started, () => {
      cancelNative();
      return 'start-timeout';
    });
    if (error) {
      novaSpeechDiag(`start failed: ${error}`);
      end();
      throw new Error(error);
    }
    startedOk = true;
    novaSpeechDiag('listening');
  }

  return {
    finish: () => {
      if (!done) finishNative();
    },
    cancel: () => {
      if (done) return;
      end();
      cancelNative();
    },
  };
}
