import { storage } from '@/sync/domains/state/storage';
import { sync } from '@/sync/sync';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { isNovaPillSession } from '@/voice/nova/novaSessionVoiceRoute';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

/** The session's position when a reply arrived: what Romain is about to hear. */
export function captureNovaConversationSeq(sessionId: string): number | null {
  const seq = (storage.getState() as any).sessions?.[sessionId]?.seq;
  return typeof seq === 'number' && Number.isFinite(seq) ? seq : null;
}

/**
 * Nova: a reply heard through the Assistant vocal counts as read, like one seen on screen. The read
 * cursor is the session's own (synced to every device); it never moves back.
 */
export function markNovaConversationHeard(sessionId: string, seq: number | null): void {
  if (!isNovaVoiceBuild() || seq === null || !isNovaPillSession(sessionId)) return;
  fireAndForget(sync.markSessionViewed(sessionId, { sessionSeq: seq }), { tag: 'NovaUnread.heard' });
}
