import { readStoredSessionMessagesFromStateLike } from '@/sync/domains/messages/readStoredSessionMessages';
import { resolveLastViewedSessionSeq } from '@/sync/domains/session/readCursor/resolveLastViewedSessionSeq';

import { summarizeNovaUnread, type NovaUnreadSummary } from './novaUnread';

/** null: no Nova conversation. `count` is null when its messages are not loaded on this device. */
export type NovaConversationUnread = Readonly<{ hasUnread: boolean; count: number | null }> | null;

const NO_UNREAD: NovaUnreadSummary = { count: 0, firstUnreadMessageId: null, firstUnreadSeq: null };
let cache: { sessionMessages: unknown; cursor: number | undefined; summary: NovaUnreadSummary } | null = null;

/** Store reader: the session's synced read cursor against its loaded messages (one walk per change). */
export function readNovaConversationUnreadSummary(state: any, sessionId: string): NovaUnreadSummary | null {
  const sessionMessages = state?.sessionMessages?.[sessionId];
  if (!sessionMessages || sessionMessages.isLoaded !== true) return null;
  const session = state?.sessions?.[sessionId];
  const cursor = session ? resolveLastViewedSessionSeq(session) : undefined;
  if (cache && cache.sessionMessages === sessionMessages && cache.cursor === cursor) return cache.summary;
  const messages = readStoredSessionMessagesFromStateLike(sessionMessages);
  const summary = messages.length > 0 ? summarizeNovaUnread(messages, cursor) : NO_UNREAD;
  cache = { sessionMessages, cursor, summary };
  return summary;
}

export function readNovaConversationUnread(state: any, sessionId: string | null): NovaConversationUnread {
  if (!sessionId) return null;
  const summary = readNovaConversationUnreadSummary(state, sessionId);
  if (summary) return { hasUnread: summary.count > 0, count: summary.count };
  // Messages not loaded here: the session's own sequence still tells whether something came after the cursor.
  const session = state?.sessions?.[sessionId];
  if (!session) return null;
  const cursor = resolveLastViewedSessionSeq(session) ?? 0;
  const seq = typeof session.seq === 'number' ? session.seq : 0;
  return { hasUnread: seq > cursor, count: null };
}
