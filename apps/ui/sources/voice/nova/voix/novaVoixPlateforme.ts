import * as ExpoSpeech from 'expo-speech';
import { Platform } from 'react-native';

import { signalerLectureNova } from '@/nova/ecoute/novaEcouteSignaux';
import { invokeTauri, isTauriDesktop } from '@/utils/platform/tauri';
import type { VoicePlaybackStopperRegistrar } from '@/voice/runtime/VoicePlaybackController';

import { novaSpeechDiag } from '../fred/novaAppleSpeech';
import { getNovaVoicePrefs, isNovaVoiceBuild } from '../novaVoicePrefs';
import { choisirVoixNova, lireVoixExpo, lireVoixMac, trierVoix, type NovaVoixSysteme } from './novaVoixNova';

/**
 * Nova: Apple's on-device speech synthesis (AVSpeechSynthesizer) with the installed system voices.
 * Mac: the app's native bridge (`nova_voix_*` commands). iPhone: expo-speech, which drives the same
 * synthesizer. Elsewhere there is no system voice and Nova speaks with Kokoro.
 */
export function voixSystemeDisponible(): boolean {
  return isNovaVoiceBuild() && (isTauriDesktop() || Platform.OS === 'ios');
}

let liste: Promise<NovaVoixSysteme[]> | null = null;

/** The installed French voices, Premium first. Read once; `relire` after the user may have installed some. */
export function listerVoixNova(options: Readonly<{ relire?: boolean }> = {}): Promise<NovaVoixSysteme[]> {
  if (!voixSystemeDisponible()) return Promise.resolve([]);
  if (liste && !options.relire) return liste;
  const lecture = Promise.resolve()
    .then(() => (isTauriDesktop()
      ? invokeTauri<unknown>('nova_voix_liste', { langue: 'fr' }).then(lireVoixMac)
      : ExpoSpeech.getAvailableVoicesAsync().then(lireVoixExpo)))
    .then(trierVoix)
    .catch((error: unknown) => {
      console.warn('[nova/voix] voice list unavailable', error instanceof Error ? error.message : error);
      liste = null;
      return [];
    });
  liste = lecture;
  return lecture;
}

/** The system voice Nova speaks with on this device now, or null for Kokoro. */
export async function resoudreVoixNova(preference: string = getNovaVoicePrefs().voixNova): Promise<string | null> {
  if (!voixSystemeDisponible()) return null;
  return choisirVoixNova(preference, await listerVoixNova());
}

function direSurLeMac(voix: string, texte: string, registerPlaybackStopper: VoicePlaybackStopperRegistrar): Promise<void> {
  const retirer = registerPlaybackStopper(() => {
    void invokeTauri('nova_voix_arreter').catch(() => undefined);
  });
  return invokeTauri<boolean>('nova_voix_dire', { voix, texte })
    .then(() => undefined)
    .finally(retirer);
}

function direSurLIPhone(voix: string, texte: string, registerPlaybackStopper: VoicePlaybackStopperRegistrar): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let arrete = false;
    const retirer = registerPlaybackStopper(() => {
      arrete = true;
      ExpoSpeech.stop();
    });
    const fin = (erreur?: unknown) => {
      retirer();
      if (erreur && !arrete) reject(erreur);
      else resolve();
    };
    ExpoSpeech.speak(texte, { voice: voix, language: 'fr-FR', onDone: () => fin(), onStopped: () => fin(), onError: fin });
  });
}

/**
 * Speaks `texte` with the system voice `voix`. The ambient listening is told Nova is speaking and
 * what (so her voice is not taken for speech), and the playback stopper lets the user interrupt.
 */
export async function direAvecVoixSysteme(params: Readonly<{
  voix: string;
  texte: string;
  registerPlaybackStopper: VoicePlaybackStopperRegistrar;
  onSpeaking: () => void;
}>): Promise<void> {
  const texte = params.texte.trim();
  if (!texte) return;
  params.onSpeaking();
  signalerLectureNova(true, texte);
  try {
    if (isTauriDesktop()) await direSurLeMac(params.voix, texte, params.registerPlaybackStopper);
    else await direSurLIPhone(params.voix, texte, params.registerPlaybackStopper);
  } catch (error) {
    // No other voice takes over: the failure is written to the speech log, then reported as usual.
    novaSpeechDiag(`Apple voice ${params.voix} failed: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  } finally {
    signalerLectureNova(false);
  }
}
