import { getStorage } from '@/sync/domains/state/storageStore';

import { readNovaConversationUnread, type NovaConversationUnread } from './novaConversationUnread';

/**
 * Badge value for the Nova conversation: a number of new Nova replies, `true` for "something new"
 * when the count is unknown on this device, or null when nothing is new. Primitive, so the store
 * re-renders the caller only when it changes.
 */
export function useNovaConversationUnreadBadge(sessionId: string | null): number | true | null {
  return getStorage()((state) => toBadge(readNovaConversationUnread(state, sessionId)));
}

function toBadge(unread: NovaConversationUnread): number | true | null {
  if (!unread?.hasUnread) return null;
  return unread.count ?? true;
}
