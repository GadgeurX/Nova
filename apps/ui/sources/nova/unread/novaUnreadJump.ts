import { isNovaConversationSessionMetadata } from '@happier-dev/protocol';

import { storage } from '@/sync/domains/state/storage';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { readNovaConversationUnreadSummary } from './novaConversationUnread';

/**
 * Where the Nova conversation opens (from the voice surface or a notification): at its first new
 * message, when this device knows it. Other sessions, or nothing new: no target.
 */
export function readNovaUnreadJumpQuery(sessionId: string): Readonly<{ jumpSeq: number }> | undefined {
  if (!isNovaVoiceBuild()) return undefined;
  const state: any = storage.getState();
  const sharedId = state?.settings?.voice?.adapters?.local_conversation?.agent?.voiceHomeConversationSessionId;
  const isNovaConversation = sessionId === sharedId || isNovaConversationSessionMetadata(state?.sessions?.[sessionId]?.metadata);
  if (!isNovaConversation) return undefined;
  const seq = readNovaConversationUnreadSummary(state, sessionId)?.firstUnreadSeq;
  return typeof seq === 'number' ? { jumpSeq: seq } : undefined;
}
