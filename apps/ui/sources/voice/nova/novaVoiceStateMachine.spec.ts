import { describe, expect, it } from 'vitest';

import { nextNovaVoiceState } from './novaVoiceStateMachine';

describe('novaVoiceStateMachine', () => {
  it('follows one turn: listen, send once, wait for the reply, speak, listen again', () => {
    let state = nextNovaVoiceState('off', 'start')!;
    expect(state).toBe('listening');
    state = nextNovaVoiceState(state, 'heard')!;
    expect(state).toBe('sending');
    state = nextNovaVoiceState(state, 'sent')!;
    expect(state).toBe('waiting_reply');
    state = nextNovaVoiceState(state, 'reply')!;
    expect(state).toBe('speaking');
    expect(nextNovaVoiceState(state, 'spoken')).toBe('listening');
  });

  it('refuses a second send for the same turn, and stop always turns it off', () => {
    expect(nextNovaVoiceState('waiting_reply', 'sent')).toBeNull();
    expect(nextNovaVoiceState('sending', 'heard')).toBeNull();
    expect(nextNovaVoiceState('speaking', 'stop')).toBe('off');
    expect(nextNovaVoiceState('off', 'heard')).toBeNull();
  });

  it('reads a reply Nova wrote on its own only while listening, then listens again', () => {
    expect(nextNovaVoiceState('listening', 'announce')).toBe('speaking');
    expect(nextNovaVoiceState('speaking', 'spoken')).toBe('listening');
    expect(nextNovaVoiceState('waiting_reply', 'announce')).toBeNull();
    expect(nextNovaVoiceState('sending', 'announce')).toBeNull();
  });
});
