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

import { readMountedSessionRealtimeTranscriptConsumerSessionIds } from '@/sync/runtime/sessionRealtimeTranscriptConsumers';
import {
  markNovaReplyReadByTurn,
  releaseNovaReplyReadByTurn,
  startNovaSessionAnnouncer,
  stopNovaSessionAnnouncer,
} from './novaSessionAnnouncer';

function setMessages(messages: any[], session?: Record<string, unknown>) {
  state.current = {
    sessions: session ? { nova: { id: 'nova', ...session } } : {},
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
const notInMeeting = async () => false;

function listen(options: { isInMeeting?: () => Promise<boolean> } = {}) {
  const spoken: string[] = [];
  startNovaSessionAnnouncer(
    'nova',
    async (_sessionId, reply) => {
      spoken.push(reply);
    },
    { isInMeeting: options.isInMeeting ?? notInMeeting },
  );
  return spoken;
}

afterEach(() => {
  stopNovaSessionAnnouncer();
  setMessages([]);
});

describe('novaSessionAnnouncer', () => {
  it("reads Nova's reply to a typed message and to a surveillant message", async () => {
    setMessages([{ id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' }]);
    const spoken = listen();

    setMessages([
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'what time is it' },
    ]);
    setMessages([
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'what time is it' },
      { id: 'a1', kind: 'agent-text', text: 'It is noon.\n🔊 Noon.' },
    ]);
    await vi.waitFor(() => expect(spoken).toEqual(['It is noon.\n🔊 Noon.']));

    const withSurveillant = [
      { id: 'old', kind: 'agent-text', text: 'earlier reply 🔊 earlier' },
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'what time is it' },
      { id: 'a1', kind: 'agent-text', text: 'It is noon.\n🔊 Noon.' },
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] La session « test » a fini son tour.' },
    ];
    setMessages(withSurveillant);
    setMessages([...withSurveillant, { id: 'a2', kind: 'agent-text', text: 'The file is created.\n🔊 The file is created.' }]);
    await vi.waitFor(() => expect(spoken).toEqual(['It is noon.\n🔊 Noon.', 'The file is created.\n🔊 The file is created.']));
  });

  it('reads a reply whose turn had already ended when the message arrived', async () => {
    const done = (turnId: string) => ({ latestTurnId: turnId, latestTurnStatus: 'completed', latestTurnStatusObservedAt: 1 });
    setMessages([], done('t0'));
    const spoken = listen();

    // A hidden conversation: the turn's end lands first, then its messages come in one batch.
    setMessages([], done('t1'));
    setMessages([
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'question' },
      { id: 'a1', kind: 'agent-text', text: 'Answer.\n🔊 Answer.' },
    ], done('t1'));
    await vi.waitFor(() => expect(spoken).toEqual(['Answer.\n🔊 Answer.']));
  });

  it('waits for the end of a running turn before reading its reply', async () => {
    const turn = (status: string) => ({ latestTurnId: 't1', latestTurnStatus: status, latestTurnStatusObservedAt: 1 });
    setMessages([], { latestTurnId: 't0', latestTurnStatus: 'completed', latestTurnStatusObservedAt: 1 });
    const spoken = listen();

    const asked = [{ id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'question' }];
    setMessages(asked, turn('in_progress'));
    setMessages([...asked, { id: 'n1', kind: 'agent-text', text: 'Let me look.' }], turn('in_progress'));
    await flush();
    await flush();
    expect(spoken).toEqual([]);

    const answered = [
      ...asked,
      { id: 'n1', kind: 'agent-text', text: 'Let me look.' },
      { id: 'c1', kind: 'tool-call' },
      { id: 'a1', kind: 'agent-text', text: 'Found it.\n🔊 Found it.' },
    ];
    setMessages(answered, turn('in_progress'));
    setMessages(answered, turn('completed'));
    await vi.waitFor(() => expect(spoken).toEqual(['Found it.\n🔊 Found it.']));
  });

  it('leaves a reply to its voice turn, unless that turn gave up waiting', async () => {
    setMessages([]);
    const spoken = listen();

    markNovaReplyReadByTurn('voice-1');
    setMessages([{ id: 'u1', kind: 'user-text', localId: 'voice-1', text: 'spoken question' }]);
    setMessages([
      { id: 'u1', kind: 'user-text', localId: 'voice-1', text: 'spoken question' },
      { id: 'a1', kind: 'agent-text', text: 'Answer.\n🔊 Answer.' },
    ]);
    await flush();
    await flush();
    expect(spoken).toEqual([]);

    markNovaReplyReadByTurn('voice-2');
    const second = [
      { id: 'u1', kind: 'user-text', localId: 'voice-1', text: 'spoken question' },
      { id: 'a1', kind: 'agent-text', text: 'Answer.\n🔊 Answer.' },
      { id: 'u2', kind: 'user-text', localId: 'voice-2', text: 'long question' },
    ];
    setMessages(second);
    releaseNovaReplyReadByTurn('voice-2');
    setMessages([...second, { id: 'a2', kind: 'agent-text', text: 'Late answer.\n🔊 Late.' }]);
    await vi.waitFor(() => expect(spoken).toEqual(['Late answer.\n🔊 Late.']));
  });

  it('reads one reply for messages sent in a row, once', async () => {
    setMessages([]);
    const spoken = listen();

    const asked = [
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'first' },
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] done' },
    ];
    setMessages([asked[0]]);
    setMessages(asked);
    setMessages([...asked, { id: 'a1', kind: 'agent-text', text: 'Both handled.\n🔊 Both handled.' }]);
    await flush();
    await flush();
    expect(spoken).toEqual(['Both handled.\n🔊 Both handled.']);
  });

  it('stays silent during a meeting, the reply staying on screen', async () => {
    setMessages([]);
    const spoken = listen({ isInMeeting: async () => true });

    setMessages([{ id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'question' }]);
    setMessages([
      { id: 'u1', kind: 'user-text', localId: 'typed-1', text: 'question' },
      { id: 'a1', kind: 'agent-text', text: 'Answer.\n🔊 Answer.' },
    ]);
    await flush();
    await flush();
    expect(spoken).toEqual([]);
  });

  it('never reads older history loaded after the start', async () => {
    setMessages([]);
    const spoken = listen();
    const longAgo = Date.now() - 60 * 60_000;
    setMessages([
      { id: 'u0', kind: 'user-text', localId: 'typed-0', text: 'old question', createdAt: longAgo },
      { id: 'a0', kind: 'agent-text', text: 'Old answer.', createdAt: longAgo + 1000 },
    ]);
    await flush();
    await flush();
    expect(spoken).toEqual([]);
  });

  it('keeps the conversation live while it watches, even when it is not on screen', () => {
    setMessages([]);
    listen();
    expect(readMountedSessionRealtimeTranscriptConsumerSessionIds()).toContain('nova');
    stopNovaSessionAnnouncer();
    expect(readMountedSessionRealtimeTranscriptConsumerSessionIds()).not.toContain('nova');
  });

  it('stops reading once stopped', async () => {
    setMessages([]);
    const spoken = listen();
    stopNovaSessionAnnouncer();
    setMessages([
      { id: 's1', kind: 'user-text', localId: null, text: '[Surveillant Nova] done' },
      { id: 'a1', kind: 'agent-text', text: 'Done.' },
    ]);
    await flush();
    expect(spoken).toEqual([]);
  });
});
