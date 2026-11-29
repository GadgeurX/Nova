import { describe, expect, it } from 'vitest';

import { createComposerTextStore } from '@/components/sessions/agentInput/composerTextStore';

import { createLiveComposerMirror } from './novaLiveComposerMirror';

describe('createLiveComposerMirror', () => {
  it('shows live text after the typed text and restores the typed text at the end', () => {
    const store = createComposerTextStore('Note : ');
    const mirror = createLiveComposerMirror({ sessionId: 's1', store });
    mirror({ sessionId: 's1', text: 'bonjour' });
    expect(store.getPrompt()).toBe('Note : bonjour');
    mirror({ sessionId: 's1', text: 'bonjour Nova' });
    expect(store.getPrompt()).toBe('Note : bonjour Nova');
    mirror({ sessionId: null, text: '' });
    expect(store.getPrompt()).toBe('Note : ');
  });

  it('ignores another session and keeps a user edit made during dictation', () => {
    const store = createComposerTextStore('');
    const mirror = createLiveComposerMirror({ sessionId: 's1', store });
    mirror({ sessionId: 's2', text: 'ailleurs' });
    expect(store.getPrompt()).toBe('');
    mirror({ sessionId: 's1', text: 'bonjour' });
    store.setPrompt('bonjour, corrigé');
    mirror({ sessionId: null, text: '' });
    expect(store.getPrompt()).toBe('bonjour, corrigé');
  });
});
