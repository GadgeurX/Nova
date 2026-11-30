import { describe, expect, it } from 'vitest';

import { createComposerTextStore } from '@/components/sessions/agentInput/composerTextStore';

import { createLiveComposerMirror, releaseNovaLiveComposerMirrors } from './novaLiveComposerMirror';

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

  it('reports a user edit once, keeps the edited text and stops writing the dictation', () => {
    const store = createComposerTextStore('');
    const edits: number[] = [];
    const mirror = createLiveComposerMirror({ sessionId: 's1', store, onUserEdit: (length) => edits.push(length) });
    mirror({ sessionId: 's1', text: 'il fait quel' });
    mirror({ sessionId: 's1', text: 'il fait quel temps' });
    expect(edits).toEqual([]);
    store.setPrompt('il fait quel temps demain');
    expect(edits).toEqual([25]);
    mirror({ sessionId: 's1', text: 'il fait quel temps à Paris' });
    expect(store.getPrompt()).toBe('il fait quel temps demain');
    mirror({ sessionId: null, text: '' });
    expect(store.getPrompt()).toBe('il fait quel temps demain');
    expect(edits).toEqual([25]);
    mirror.dispose();
  });

  it('after a manual send the emptied field is neither restored nor rewritten by a late result', () => {
    const store = createComposerTextStore('Note :');
    const mirror = createLiveComposerMirror({ sessionId: 's1', store });
    mirror({ sessionId: 's1', text: 'il fait quel temps' });
    releaseNovaLiveComposerMirrors('s1');
    store.setPrompt('');
    mirror({ sessionId: 's1', text: 'il fait quel temps demain' });
    expect(store.getPrompt()).toBe('');
    mirror({ sessionId: null, text: '' });
    expect(store.getPrompt()).toBe('');
    mirror.dispose();
  });
});
