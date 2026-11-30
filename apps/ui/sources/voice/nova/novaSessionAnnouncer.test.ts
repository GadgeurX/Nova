import { afterEach, describe, expect, it, vi } from 'vitest';

const state: { current: any } = { current: { sessions: {}, sessionMessages: {} } };
const listeners = new Set<() => void>();

vi.mock('@/sync/domains/state/storage', async () => {
  const { createStorageModuleStub } = await import('@/dev/testkit/mocks/storage');
  return createStorageModuleStub({
    storage: {
      getState: () => state.current,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  });
});

import { startNovaSessionAnnouncer, stopNovaSessionAnnouncer } from './novaSessionAnnouncer';

function setMessages(messages: any[]) {
  state.current = {
    sessions: {},
    sessionMessages: {
      nova: {
        messageIdsOldestFirst: messages.map((m) => m.id),
        messagesById: Object.fromEntries(messages.map((m) => [m.id, m])),
        messagesMap: Object.fromEntries(messages.map((m) => [m.id, m])),
      },
    },
  };
  listeners.forEach((listener) => listener());
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  stopNovaSessionAnnouncer();
  setMessages([]);
});

describe('novaSessionAnnouncer', () => {
  it("reads Nova's answer to a surveillant message, never an answer to an ordinary message", async () => {
    setMessages([{ id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' }]);
    const spoken: string[] = [];
    startNovaSessionAnnouncer('nova', async (_sessionId, reply) => {
      spoken.push(reply);
    });

    setMessages([
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: null, text: 'what time is it' },
      { id: 'a1', kind: 'agent-text', text: 'It is noon.\n🔊 Noon.' },
    ]);
    await flush();
    expect(spoken).toEqual([]);

    setMessages([
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: null, text: 'what time is it' },
      { id: 'a1', kind: 'agent-text', text: 'It is noon.\n🔊 Noon.' },
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] La session « test » a fini son tour.' },
    ]);
    setMessages([
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: null, text: 'what time is it' },
      { id: 'a1', kind: 'agent-text', text: 'It is noon.\n🔊 Noon.' },
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] La session « test » a fini son tour.' },
      { id: 'a2', kind: 'agent-text', text: 'The file is created.\n🔊 The file is created.' },
    ]);
    await vi.waitFor(() => expect(spoken).toEqual(['The file is created.\n🔊 The file is created.']));
  });

  it('stops reading once the Assistant vocal is off', async () => {
    setMessages([]);
    const spoken: string[] = [];
    startNovaSessionAnnouncer('nova', async (_sessionId, reply) => {
      spoken.push(reply);
    });
    stopNovaSessionAnnouncer();
    setMessages([
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] done' },
      { id: 'a1', kind: 'agent-text', text: 'Done.' },
    ]);
    await flush();
    expect(spoken).toEqual([]);
  });
});
