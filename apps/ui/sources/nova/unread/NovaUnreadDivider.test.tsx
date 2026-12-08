import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { installNavigationCommonModuleMocks } from '@/components/ui/navigation/navigationTestHelpers';

installNavigationCommonModuleMocks();

const { getStorage } = await import('@/sync/domains/state/storageStore');
const { useNovaUnreadMarker } = await import('./novaUnreadMarker');
const { NovaUnreadDivider } = await import('./NovaUnreadDivider');

function Conversation(props: Readonly<{ messageIds: string[] }>) {
  useNovaUnreadMarker('nova', true);
  return <>{props.messageIds.map((id) => <NovaUnreadDivider key={id} sessionId="nova" messageId={id} />)}</>;
}

function setConversation(lastViewedSessionSeq: number) {
  const messages = [
    { kind: 'user-text', id: 'u1', seq: 1, localId: null, createdAt: 1, text: 'bonjour' },
    { kind: 'agent-text', id: 'a2', seq: 2, localId: null, createdAt: 2, text: 'bonjour Romain' },
    { kind: 'user-text', id: 'u3', seq: 3, localId: null, createdAt: 3, text: '[Surveillant Nova] la session Build a fini' },
    { kind: 'agent-text', id: 'a4', seq: 4, localId: null, createdAt: 4, text: 'Le build est vert' },
  ];
  const state: any = getStorage().getState();
  getStorage().setState({
    sessions: { ...state.sessions, nova: { ...(state.sessions?.nova ?? {}), id: 'nova', seq: 4, lastViewedSessionSeq } },
    sessionMessages: { ...state.sessionMessages, nova: { isLoaded: true, messages } },
  } as any);
}

describe('NovaUnreadDivider', () => {
  it('marks where the new messages began at opening, and stays there once they are read', async () => {
    setConversation(2);
    const screen = await renderScreen(<Conversation messageIds={['u1', 'a2', 'u3', 'a4']} />);
    const before = JSON.stringify(screen.tree.toJSON());
    // Exactly one line, above the surveillant message that opened the new run.
    expect(before.split('"nova-unread-divider"').length - 1).toBe(1);

    // Shown on screen: the app moves the read cursor to the end; the line does not jump away.
    await act(async () => setConversation(4));
    expect(JSON.stringify(screen.tree.toJSON())).toBe(before);
  });

  it('nothing new at opening: no line', async () => {
    setConversation(4);
    const screen = await renderScreen(<Conversation messageIds={['u1', 'a2', 'u3', 'a4']} />);
    expect(JSON.stringify(screen.tree.toJSON())).not.toContain('nova-unread-divider');
  });
});
