import { readNovaConversationSessionId } from '@/nova/releve/novaConversationSession';
import { storage } from '@/sync/domains/state/storage';
import { isTauriDesktop, invokeTauri, listenTauriEvent } from '@/utils/platform/tauri';
import { getLocalVoiceState } from '@/voice/local/localVoiceState';
import { novaSpeechDiag } from '@/voice/nova/fred/novaAppleSpeech';
import {
  getNovaSessionDictationState,
  sendNovaAmbientTurn,
  subscribeNovaSessionDictationState,
  type NovaSessionDictationPhase,
} from '@/voice/nova/novaSessionDictation';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';
import { useVoiceSessionStore } from '@/voice/session/voiceSessionStore';
import type { VoiceSessionMode } from '@/voice/session/types';

/**
 * Nova (Mac) : ce que l'écoute ambiante doit savoir de la vue web. Une dictée vers Nova en cours
 * (les segments sont alors sûrement la voix de Romain) et la voix de Nova en cours de lecture
 * (ce que le micro capte alors peut n'être que son écho). Envoyé à l'app seulement quand ça change.
 */
export type EtatVoix = Readonly<{
  voiceMode: VoiceSessionMode;
  dictationPhase: NovaSessionDictationPhase;
  /** La file de lecture Nova joue des phrases. */
  lectureNova: boolean;
}>;

export type SignauxEcoute = Readonly<{ dictee: boolean; novaParle: boolean }>;

type Envoi = Readonly<{ dictee?: boolean; novaParle?: boolean; texte?: string }>;

export function calculerSignauxEcoute(etat: EtatVoix): SignauxEcoute {
  return {
    dictee: etat.voiceMode === 'listening' || etat.voiceMode === 'transcribing' || etat.dictationPhase === 'listening',
    novaParle: etat.lectureNova || etat.voiceMode === 'speaking' || etat.dictationPhase === 'speaking',
  };
}

export function createSignauxEcoute(envoyer: (signal: Envoi) => void) {
  let dernier: SignauxEcoute = { dictee: false, novaParle: false };
  let texte: string | null = null;
  return {
    texteNova(phrase: string) {
      texte = phrase;
    },
    observer(etat: EtatVoix) {
      const courant = calculerSignauxEcoute(etat);
      if (courant.dictee === dernier.dictee && courant.novaParle === dernier.novaParle) return;
      const signal: { dictee?: boolean; novaParle?: boolean; texte?: string } = {};
      if (courant.dictee !== dernier.dictee) signal.dictee = courant.dictee;
      if (courant.novaParle !== dernier.novaParle) {
        signal.novaParle = courant.novaParle;
        if (courant.novaParle && texte) signal.texte = texte;
      }
      if (!courant.novaParle) texte = null;
      dernier = courant;
      envoyer(signal);
    },
  };
}

let lectureNova = false;
let signaux: ReturnType<typeof createSignauxEcoute> | null = null;

function observerMaintenant(): void {
  signaux?.observer({
    voiceMode: useVoiceSessionStore.getState().mode,
    dictationPhase: getNovaSessionDictationState().phase,
    lectureNova,
  });
}

/** File de lecture Nova : début (avec le texte qui va être dit) et fin d'une réponse lue. */
export function signalerLectureNova(active: boolean, texte?: string): void {
  if (active && texte) signaux?.texteNova(texte);
  lectureNova = active;
  observerMaintenant();
}

/**
 * Une phrase que l'écoute ambiante a jugée adressée à Nova (sûre, ou question en doute confirmée) :
 * elle part à la conversation Nova comme une dictée, et la réponse est lue. Rien si l'assistant
 * vocal tourne déjà : il écoute lui-même.
 */
export async function parlerANovaDepuisEcoute(texte: string): Promise<void> {
  const sessionId = readNovaConversationSessionId(storage.getState().settings?.voice);
  if (!sessionId) {
    novaSpeechDiag('ambient listening: no Nova conversation, sentence not sent');
    return;
  }
  if (getLocalVoiceState().sessionId) {
    novaSpeechDiag('ambient listening: the voice assistant is on, sentence not sent');
    return;
  }
  await sendNovaAmbientTurn(sessionId, texte);
}

/** Branche les signaux (fenêtre principale d'une build Nova sur Mac). Rend la fonction de fin. */
export function demarrerSignauxEcoute(): () => void {
  if (!isNovaVoiceBuild() || !isTauriDesktop() || signaux) return () => undefined;
  signaux = createSignauxEcoute((signal) => {
    void invokeTauri('nova_ecoute_signal', { signal }).catch(() => undefined);
  });
  let fini = false;
  let finParler: (() => void) | null = null;
  void listenTauriEvent<Readonly<{ texte?: string }>>('nova-ecoute-parler', (evenement) => {
    const texte = evenement?.texte?.trim();
    if (texte) void parlerANovaDepuisEcoute(texte).catch(() => undefined);
  }).then((fin) => {
    if (fini) fin();
    else finParler = fin;
  });
  const fins = [useVoiceSessionStore.subscribe(observerMaintenant), subscribeNovaSessionDictationState(observerMaintenant)];
  observerMaintenant();
  return () => {
    fini = true;
    finParler?.();
    fins.forEach((fin) => fin());
    signaux = null;
  };
}
