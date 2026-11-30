import { describe, expect, it } from 'vitest';

import { findLatestVoiceConversationSessionId } from './voiceConversationSystemSessionLookup';

const voiceMetadata = { systemSessionV1: { v: 1, key: 'voice_conversation', hidden: true } };

describe('findLatestVoiceConversationSessionId (Nova)', () => {
  it('finds the latest voice conversation even when it is not active, never an archived one', () => {
    const state = {
      sessions: {
        a: { id: 'a', active: false, updatedAt: 10, metadata: voiceMetadata },
        b: { id: 'b', active: false, updatedAt: 30, metadata: voiceMetadata, archivedAt: 31 },
        c: { id: 'c', active: true, updatedAt: 20, metadata: voiceMetadata },
        d: { id: 'd', active: true, updatedAt: 40, metadata: {} },
      },
    };
    expect(findLatestVoiceConversationSessionId(state)).toBe('c');
    expect(findLatestVoiceConversationSessionId({ sessions: {} })).toBeNull();
  });
});
