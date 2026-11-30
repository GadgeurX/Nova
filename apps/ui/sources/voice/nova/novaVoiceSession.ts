import { ensureVoiceConversationSessionForVoiceHome } from '@/voice/sessionBinding/voiceConversationSession';

import { novaSpeechDiag } from './fred/novaAppleSpeech';

/**
 * Nova: the one Claude session the Assistant vocal speaks to, the same on every device. Its id is
 * kept in the account settings (voiceHomeConversationSessionId); it is created on the PC voice home
 * (C:\Users\romai\assistant) only when none exists anymore. A stopped Claude is relaunched by Happier
 * when the next message arrives.
 */
export async function ensureNovaVoiceSession(): Promise<string> {
  const id = await ensureVoiceConversationSessionForVoiceHome();
  novaSpeechDiag(`nova session: ${id}`);
  return id;
}
