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
  type: 'partial' | 'final' | 'level' | 'error' | 'started';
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
  addListener(event: 'onSpeech', listener: (event: NativeSpeechEvent) => void): EventSubscription;
}>;

const LOCALE = 'fr-FR';
/** No speech at all after this long (s): the dictation ends empty. */
const NO_SPEECH_TIMEOUT_S = 8;

let iosModule: IosNovaSpeechModule | null | undefined;
function readIosModule(): IosNovaSpeechModule | null {
  if (Platform.OS !== 'ios') return null;
  if (iosModule === undefined) iosModule = requireOptionalNativeModule<IosNovaSpeechModule>('NovaSpeech');
  return iosModule;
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
    macAvailable = await invokeTauri<boolean>('nova_speech_is_available', { locale: LOCALE }).catch(() => false);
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
  const vocabulary = currentVocabulary();
  const vad = params.autoEnd
    ? createFredVad({ endSilence: FRED_END_SILENCE_S, noSpeechTimeout: NO_SPEECH_TIMEOUT_S })
    : null;
  let done = false;
  let stopListening: () => void = () => {};
  let finishNative: () => void = () => {};
  let cancelNative: () => void = () => {};

  const end = () => {
    done = true;
    stopListening();
  };
  const handle = (event: NativeSpeechEvent) => {
    if (done) return;
    if (event.type === 'partial' && event.text) {
      const text = vocabulary.correct(event.text);
      vad?.noteTranscript(text);
      params.onPartial(text);
    } else if (event.type === 'final') {
      end();
      params.onFinal(vocabulary.correct(event.text ?? '').trim());
    } else if (event.type === 'level' && vad && typeof event.rms === 'number' && typeof event.duration === 'number') {
      const result = vad.feed(event.rms, event.duration);
      if (result === 'endOfSpeech' || result === 'noSpeech') finishNative();
    } else if (event.type === 'error') {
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
    const error = await ios.start({ locale: LOCALE, contextualStrings: vocabulary.contextualStrings, voiceProcessing: true });
    if (error) {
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
      if (event.type === 'started') resolveStart(null);
      else if (event.type === 'error' && !startedOk) resolveStart(event.code ?? event.text ?? 'error');
      else handle(event);
    });
    stopListening = unlisten;
    finishNative = () => void invokeTauri('nova_speech_finish').catch(() => undefined);
    cancelNative = () => void invokeTauri('nova_speech_cancel').catch(() => undefined);
    await invokeTauri('nova_speech_start', {
      locale: LOCALE,
      contextualStrings: vocabulary.contextualStrings,
      voiceProcessing: true,
    });
    const error = await started;
    if (error) {
      end();
      throw new Error(error);
    }
    startedOk = true;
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
