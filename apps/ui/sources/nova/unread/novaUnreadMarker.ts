import * as React from 'react';
import { create } from 'zustand';

import { getStorage } from '@/sync/domains/state/storageStore';
import { readStoredSessionMessagesFromStateLike } from '@/sync/domains/messages/readStoredSessionMessages';
import { resolveLastViewedSessionSeq } from '@/sync/domains/session/readCursor/resolveLastViewedSessionSeq';

import { summarizeNovaUnread } from './novaUnread';

/**
 * Where "Nouveaux messages" is drawn in the open Nova conversation. Decided once, from the read
 * cursor as it was when the screen opened: showing the conversation moves the cursor right away,
 * and the line must stay where the new messages began while Romain reads them.
 */
type Marker = Readonly<{ sessionId: string | null; messageId: string | null }>;
const useNovaUnreadMarkerStore = create<Marker>(() => ({ sessionId: null, messageId: null }));

export function useIsNovaFirstUnreadMessage(sessionId: string, messageId: string): boolean {
  return useNovaUnreadMarkerStore((marker) => marker.messageId === messageId && marker.sessionId === sessionId);
}

/** undefined while the messages are not loaded; null when nothing was new at the opening. */
function readFirstUnreadMessageId(state: any, sessionId: string, cursorAtOpen: number): string | null | undefined {
  const sessionMessages = state?.sessionMessages?.[sessionId];
  if (!sessionMessages || sessionMessages.isLoaded !== true) return undefined;
  return summarizeNovaUnread(readStoredSessionMessagesFromStateLike(sessionMessages), cursorAtOpen).firstUnreadMessageId;
}

/** Mounted by the Nova conversation screen: places the line once its messages are loaded. */
export function useNovaUnreadMarker(sessionId: string, enabled: boolean): void {
  const [cursorAtOpen] = React.useState(() => {
    const session = (getStorage().getState() as any).sessions?.[sessionId];
    return session ? resolveLastViewedSessionSeq(session) : undefined;
  });
  React.useEffect(() => {
    // Never viewed anywhere: everything would be "new", which says nothing.
    if (!enabled || cursorAtOpen === undefined) return;
    const place = (state: any): boolean => {
      const messageId = readFirstUnreadMessageId(state, sessionId, cursorAtOpen);
      if (messageId === undefined) return false;
      if (messageId) useNovaUnreadMarkerStore.setState({ sessionId, messageId });
      return true;
    };
    let unsubscribe: (() => void) | null = null;
    if (!place(getStorage().getState())) {
      unsubscribe = getStorage().subscribe((state) => {
        if (place(state)) {
          unsubscribe?.();
          unsubscribe = null;
        }
      });
    }
    return () => {
      unsubscribe?.();
      if (useNovaUnreadMarkerStore.getState().sessionId === sessionId) {
        useNovaUnreadMarkerStore.setState({ sessionId: null, messageId: null });
      }
    };
  }, [cursorAtOpen, enabled, sessionId]);
}
