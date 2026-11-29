import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearNovaSessionVoiceStart,
  markNovaSessionVoiceStart,
  resolveLocalConversationModeForSession,
} from './novaSessionVoiceRoute';

describe('novaSessionVoiceRoute', () => {
  afterEach(() => {
    clearNovaSessionVoiceStart();
    vi.unstubAllEnvs();
  });

  it('keeps voice started from a session composer in that session in Nova builds', () => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    const agent = { conversationMode: 'agent' };
    expect(resolveLocalConversationModeForSession(agent, 's1')).toBe('agent');
    markNovaSessionVoiceStart('s1');
    expect(resolveLocalConversationModeForSession(agent, 's1')).toBe('direct_session');
    expect(resolveLocalConversationModeForSession(agent, 's2')).toBe('agent');
    clearNovaSessionVoiceStart();
    expect(resolveLocalConversationModeForSession(agent, 's1')).toBe('agent');
  });

  it('leaves the account mode untouched outside Nova builds', () => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '0');
    markNovaSessionVoiceStart('s1');
    expect(resolveLocalConversationModeForSession({ conversationMode: 'agent' }, 's1')).toBe('agent');
    expect(resolveLocalConversationModeForSession({}, 's1')).toBe('direct_session');
  });
});
