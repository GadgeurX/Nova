import { describe, expect, it } from 'vitest';

import type { Message } from '@/sync/domains/messages/messageTypes';

import { summarizeNovaUnread } from './novaUnread';

let at = 0;
function user(seq: number, text: string): Message {
  return { kind: 'user-text', id: `u${seq}`, seq, localId: null, createdAt: ++at, text };
}
function nova(seq: number, text = 'réponse', extra: Partial<Message> = {}): Message {
  return { kind: 'agent-text', id: `a${seq}`, seq, localId: null, createdAt: ++at, text, ...extra } as Message;
}
function tool(seq: number): Message {
  return { kind: 'tool-call', id: `t${seq}`, seq, localId: null, createdAt: ++at, tool: {} as any, children: [] };
}

describe('summarizeNovaUnread', () => {
  it('counts Nova replies after the read cursor, one per reply even when it is split around tool calls', () => {
    const messages = [
      user(1, 'bonjour'), nova(2),
      // Read up to 2. Then, while Romain is away:
      user(3, '[Surveillant Nova] la session Build a fini'), nova(4, 'Je regarde'), tool(5), nova(6, 'Le build est vert'),
      user(7, '[Surveillant Nova] la session Tests attend une permission'), nova(8),
    ];

    expect(summarizeNovaUnread(messages, 2)).toEqual({ count: 2, firstUnreadMessageId: 'u3', firstUnreadSeq: 3 });
  });

  it('nothing new once the cursor reaches the last message', () => {
    expect(summarizeNovaUnread([user(1, 'a'), nova(2)], 2)).toEqual({ count: 0, firstUnreadMessageId: null, firstUnreadSeq: null });
  });

  it('ignores thinking, Romain’s own messages and messages not yet committed', () => {
    const pending = { ...nova(0), seq: undefined } as Message;
    const messages = [nova(1), user(2, 'ma question'), nova(3, '…', { isThinking: true } as any), pending];
    expect(summarizeNovaUnread(messages, 1)).toEqual({ count: 0, firstUnreadMessageId: null, firstUnreadSeq: null });
  });

  it('the first unread is the first new Nova reply when no surveillant message precedes it', () => {
    expect(summarizeNovaUnread([user(1, 'question'), nova(3), nova(2)], 1)).toEqual({ count: 1, firstUnreadMessageId: 'a2', firstUnreadSeq: 2 });
  });
});

describe('readNovaConversationUnread', () => {
  const messages = [user(1, 'q'), nova(2), user(3, '[Surveillant Nova] fini'), nova(4)];

  it('counts from the synced read cursor when the messages are loaded here', async () => {
    const { readNovaConversationUnread } = await import('./novaConversationUnread');
    const state = {
      sessions: { nova: { id: 'nova', seq: 4, lastViewedSessionSeq: 2 } },
      sessionMessages: { nova: { isLoaded: true, messages } },
    };
    expect(readNovaConversationUnread(state, 'nova')).toEqual({ hasUnread: true, count: 1 });
    // Read on another device: the cursor moves, nothing is new.
    state.sessions.nova = { ...state.sessions.nova, lastViewedSessionSeq: 4 };
    expect(readNovaConversationUnread(state, 'nova')).toEqual({ hasUnread: false, count: 0 });
  });

  it('without loaded messages, follows the app’s own unread state for the session', async () => {
    const { readNovaConversationUnread } = await import('./novaConversationUnread');
    // The session list's own unread state: Romain's own messages or an unfinished turn are not "new".
    expect(readNovaConversationUnread({
      sessions: { nova: { id: 'nova', seq: 9, lastViewedSessionSeq: 4 } },
      sessionListRenderables: { nova: { hasUnreadMessages: false } },
      sessionMessages: {},
    }, 'nova')).toEqual({ hasUnread: false, count: null });
    expect(readNovaConversationUnread({
      sessions: { nova: { id: 'nova', seq: 9, lastViewedSessionSeq: 4 } },
      sessionListRenderables: { nova: { hasUnreadMessages: true } },
      sessionMessages: {},
    }, 'nova')).toEqual({ hasUnread: true, count: null });
    expect(readNovaConversationUnread({ sessions: {}, sessionMessages: {} }, null)).toBeNull();
  });
});
