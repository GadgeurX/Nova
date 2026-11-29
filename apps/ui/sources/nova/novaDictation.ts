import { storage } from '@/sync/domains/state/storage';
import { transcribeRecordedAudioWithProvider } from '@/voice/input/transcribeRecordedAudioWithProvider';
import { resolveLocalSttProvider } from '@/voice/local/localVoiceSettings';
import { createEnergyEndpointDetector } from '@/voice/nova/energyEndpointDetector';
import { NOVA_PARTIAL_INTERVAL_MS } from '@/voice/nova/novaWhisperInput';
import { getNovaVoicePrefs } from '@/voice/nova/novaVoicePrefs';
import { isNovaAppleSpeechAvailable, isNovaAppleSpeechSelected, startNovaAppleSpeech } from '@/voice/nova/fred/novaAppleSpeech';
import { createPartialTranscriber } from '@/voice/nova/partialTranscriber';
import { isNovaWebMicCaptureSupported, startNovaWebMicCapture } from '@/voice/nova/novaWebMicCapture';
import { Platform } from 'react-native';
import { requestMicrophonePermission, showMicrophonePermissionDeniedAlert } from '@/utils/platform/microphonePermissions';

/**
 * Nova: plain dictation for the Ask Nova bar (no voice turn). It reuses the phase 5.2 pieces:
 * Whisper with live partials and end-of-speech detection on web, the device recognizer elsewhere.
 * `onFinal` is called once with the whole text (empty when nothing was understood).
 */
export type NovaDictation = Readonly<{
  /** Ends now and delivers the final text. */
  finish: () => void;
  /** Ends without delivering anything. */
  cancel: () => void;
}>;

type Callbacks = Readonly<{
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: string) => void;
}>;

function readSettings(): any {
  return storage.getState().settings as any;
}

async function transcribeBlob(blob: Blob): Promise<string | null> {
  const uri = URL.createObjectURL(blob);
  try {
    return await transcribeRecordedAudioWithProvider({ uri, settings: readSettings() });
  } finally {
    URL.revokeObjectURL(uri);
  }
}

async function startWhisperDictation(callbacks: Callbacks): Promise<NovaDictation> {
  let done = false;
  let heardSpeech = false;
  let finishing: Promise<void> | null = null;
  const detector = createEnergyEndpointDetector({ silenceMs: getNovaVoicePrefs().silenceMs });
  let finish: () => void = () => {};

  const capture = await startNovaWebMicCapture({
    record: true,
    onLevel: (level, nowMs) => {
      const event = detector.observe(level, nowMs);
      if (event === 'speech_start') heardSpeech = true;
      if (event === 'end_of_speech') finish();
    },
  });
  const partials = createPartialTranscriber<Blob>({
    intervalMs: NOVA_PARTIAL_INTERVAL_MS,
    takeSnapshot: () => (heardSpeech ? capture.snapshot() : null),
    transcribe: transcribeBlob,
    onPartial: (text) => {
      if (!done) callbacks.onPartial(text);
    },
  });
  partials.start();

  finish = () => {
    if (done || finishing) return;
    partials.stop();
    finishing = (async () => {
      const blob = await capture.stop();
      if (done) return;
      done = true;
      if (!blob || !heardSpeech) {
        callbacks.onFinal('');
        return;
      }
      try {
        callbacks.onFinal((await transcribeBlob(blob))?.trim() ?? '');
      } catch {
        callbacks.onError('stt_failed');
      }
    })();
  };

  return {
    finish,
    cancel: () => {
      done = true;
      partials.stop();
      capture.cancel();
    },
  };
}

async function startDeviceDictation(callbacks: Callbacks): Promise<NovaDictation> {
  const { ExpoSpeechRecognitionModule } = await import('expo-speech-recognition');
  if (typeof ExpoSpeechRecognitionModule?.isRecognitionAvailable === 'function' && !ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
    throw new Error('device_stt_unavailable');
  }
  try {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync?.();
    if (permission && permission.granted === false) throw new Error('device_stt_permission_denied');
  } catch (error) {
    if (error instanceof Error && error.message === 'device_stt_permission_denied') throw error;
  }

  let transcript = '';
  let done = false;
  let cancelled = false;
  const subscriptions: Array<{ remove(): void }> = [];
  const cleanup = () => subscriptions.splice(0).forEach((subscription) => {
    try {
      subscription.remove();
    } catch {
      // ignore
    }
  });
  const deliver = () => {
    if (done) return;
    done = true;
    cleanup();
    if (!cancelled) callbacks.onFinal(transcript.trim());
  };

  subscriptions.push(ExpoSpeechRecognitionModule.addListener('result', (event: any) => {
    const text = typeof event?.results?.[0]?.transcript === 'string' ? event.results[0].transcript.trim() : '';
    if (!text) return;
    transcript = text;
    if (!done) callbacks.onPartial(text);
  }));
  subscriptions.push(ExpoSpeechRecognitionModule.addListener('end', deliver));
  subscriptions.push(ExpoSpeechRecognitionModule.addListener('error', deliver));

  const language = typeof readSettings()?.voice?.assistantLanguage === 'string' && readSettings().voice.assistantLanguage.trim()
    ? readSettings().voice.assistantLanguage.trim()
    : 'fr-FR';
  ExpoSpeechRecognitionModule.start({ lang: language, interimResults: true, maxAlternatives: 1, continuous: false } as any);

  const stopRecognizer = () => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      deliver();
    }
  };
  return {
    finish: stopRecognizer,
    cancel: () => {
      cancelled = true;
      stopRecognizer();
      deliver();
    },
  };
}

/** Fred's on-device dictation: live text, end of sentence on its own on Mac, push to talk on iPhone. */
async function startAppleDictation(callbacks: Callbacks): Promise<NovaDictation> {
  return startNovaAppleSpeech({
    autoEnd: Platform.OS === 'web',
    onPartial: callbacks.onPartial,
    onFinal: callbacks.onFinal,
  });
}

export async function startNovaDictation(callbacks: Callbacks): Promise<NovaDictation | null> {
  const permission = await requestMicrophonePermission();
  if (!permission.granted) {
    showMicrophonePermissionDeniedAlert(permission.canAskAgain);
    return null;
  }
  if (isNovaAppleSpeechSelected() && await isNovaAppleSpeechAvailable()) {
    try {
      return await startAppleDictation(callbacks);
    } catch (error) {
      // Apple's recognizer refused to start: the voice settings' provider takes over for this time.
      console.warn(`[Nova] Apple dictation unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const useWhisper = resolveLocalSttProvider(readSettings()) === 'openai_compat' && isNovaWebMicCaptureSupported();
  return useWhisper ? startWhisperDictation(callbacks) : startDeviceDictation(callbacks);
}
