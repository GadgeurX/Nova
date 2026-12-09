import * as React from 'react';

import { readNovaConversationSessionId } from '@/nova/releve/novaConversationSession';
import { storage } from '@/sync/domains/state/storage';
import { isTauriDesktop } from '@/utils/platform/tauri';
import { speakNovaConversationReply } from '@/voice/local/localVoiceEngine';

import { novaSpeechDiag } from './fred/novaAppleSpeech';
import { startNovaSessionAnnouncer, stopNovaSessionAnnouncer } from './novaSessionAnnouncer';
import { getNovaSessionDictationState } from './novaSessionDictation';
import { isNovaVoiceBuild } from './novaVoicePrefs';

/** Never over a dictation that listens: Nova would be heard as Romain's words. */
async function speak(sessionId: string, reply: string): Promise<void> {
  if (getNovaSessionDictationState().phase === 'listening') {
    novaSpeechDiag('session reply: a dictation is listening, answer left on screen');
    return;
  }
  await speakNovaConversationReply(sessionId, reply);
}

/**
 * Nova (Mac): the Nova conversation's replies are read aloud as long as the app runs, Assistant
 * vocal and ambient listening on or off. Follows the conversation when it changes (relève).
 */
export function NovaSessionAnnouncerMount(): null {
  const sessionId = storage((state) => readNovaConversationSessionId(state.settings?.voice));
  const enabled = isNovaVoiceBuild() && isTauriDesktop();

  React.useEffect(() => {
    if (!enabled || !sessionId) return;
    startNovaSessionAnnouncer(sessionId, speak);
    return () => stopNovaSessionAnnouncer();
  }, [enabled, sessionId]);

  return null;
}
