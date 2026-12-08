import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStorageModuleStub } from '@/dev/testkit/mocks/storage';

let state: any;
vi.mock('@/sync/domains/state/storage', () => createStorageModuleStub({ storage: { getState: () => state } }));

const messages = [
  { kind: 'user-text', id: 'u1', seq: 1, localId: null, createdAt: 1, text: 'bonjour' },
  { kind: 'agent-text', id: 'a2', seq: 2, localId: null, createdAt: 2, text: 'bonjour' },
  { kind: 'user-text', id: 'u3', seq: 3, localId: null, createdAt: 3, text: '[Surveillant Nova] fini' },
  { kind: 'agent-text', id: 'a4', seq: 4, localId: null, createdAt: 4, text: 'C’est vert.' },
];

describe('readNovaUnreadJumpQuery', () => {
  beforeEach(() => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    state = {
      settings: { voice: { adapters: { local_conversation: { agent: { voiceHomeConversationSessionId: 'nova' } } } } },
      sessions: {
        nova: { id: 'nova', seq: 4, lastViewedSessionSeq: 2, metadata: {} },
        project: { id: 'project', seq: 4, lastViewedSessionSeq: 2, metadata: {} },
      },
      sessionMessages: { nova: { isLoaded: true, messages }, project: { isLoaded: true, messages } },
    };
  });
  afterEach(() => vi.unstubAllEnvs());

  it('opens the Nova conversation (or a coordinator) at its first new message', async () => {
    const { readNovaUnreadJumpQuery } = await import('./novaUnreadJump');
    expect(readNovaUnreadJumpQuery('nova')).toEqual({ jumpSeq: 3 });
    state.sessions.project.metadata = { tag: 'nova-coordinateur' };
    expect(readNovaUnreadJumpQuery('project')).toEqual({ jumpSeq: 3 });
  });

  it('no target for another session, or when nothing is new', async () => {
    const { readNovaUnreadJumpQuery } = await import('./novaUnreadJump');
    expect(readNovaUnreadJumpQuery('project')).toBeUndefined();
    state.sessions.nova.lastViewedSessionSeq = 4;
    expect(readNovaUnreadJumpQuery('nova')).toBeUndefined();
  });
});
