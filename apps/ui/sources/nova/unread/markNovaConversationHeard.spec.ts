import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state: any = { sessions: { nova: { id: 'nova', seq: 12 }, project: { id: 'project', seq: 40 } } };
const markSessionViewed = vi.fn(async () => {});

vi.mock('@/sync/domains/state/storage', () => ({ storage: { getState: () => state } }));
// The server read cursor (socket + metadata write) is the network boundary.
vi.mock('@/sync/sync', () => ({ sync: { markSessionViewed: (...args: any[]) => markSessionViewed(...(args as [])) } }));

describe('markNovaConversationHeard', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    markSessionViewed.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('a reply heard in the Nova conversation moves its read cursor to where the reply arrived', async () => {
    const { setNovaPillSession } = await import('@/voice/nova/novaSessionVoiceRoute');
    const { captureNovaConversationSeq, markNovaConversationHeard } = await import('./markNovaConversationHeard');
    setNovaPillSession('nova');
    const seq = captureNovaConversationSeq('nova');
    state.sessions.nova.seq = 15; // more arrived while it was spoken: not heard yet

    markNovaConversationHeard('nova', seq);

    expect(markSessionViewed).toHaveBeenCalledWith('nova', { sessionSeq: 12 });
  });

  it('never for another session', async () => {
    const { setNovaPillSession } = await import('@/voice/nova/novaSessionVoiceRoute');
    const { markNovaConversationHeard } = await import('./markNovaConversationHeard');
    setNovaPillSession('nova');

    markNovaConversationHeard('project', 40);

    expect(markSessionViewed).not.toHaveBeenCalled();
  });
});
