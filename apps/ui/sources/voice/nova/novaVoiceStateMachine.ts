import { novaSpeechDiag } from './fred/novaAppleSpeech';

/**
 * Nova: one explicit state for the Assistant vocal, the same on Mac and iPhone. Every change is
 * written to the dictation log ("state: a -> b (event)"), so a trial on either device can be read
 * the same way, and an unexpected change is visible instead of silently ignored.
 */
export type NovaVoiceState = 'off' | 'listening' | 'sending' | 'waiting_reply' | 'speaking';
export type NovaVoiceEvent =
  | 'start'
  | 'heard'
  | 'nothing_heard'
  | 'sent'
  | 'send_failed'
  | 'reply'
  | 'no_reply'
  | 'spoken'
  | 'listen_again'
  // A reply Nova wrote on its own (a child session's result relayed by the PC surveillant).
  | 'announce'
  | 'stop';

const TRANSITIONS: Record<NovaVoiceState, Partial<Record<NovaVoiceEvent, NovaVoiceState>>> = {
  off: { start: 'listening' },
  listening: { heard: 'sending', nothing_heard: 'listening', announce: 'speaking', stop: 'off' },
  sending: { sent: 'waiting_reply', send_failed: 'listening', stop: 'off' },
  // A new utterance may come while the previous reply is awaited or read (iPhone push to talk, or
  // Nova still working): it is a new turn. Only a second « heard » while sending is refused.
  waiting_reply: { reply: 'speaking', no_reply: 'listening', heard: 'sending', stop: 'off' },
  speaking: { spoken: 'listening', heard: 'sending', stop: 'off' },
};

export function nextNovaVoiceState(state: NovaVoiceState, event: NovaVoiceEvent): NovaVoiceState | null {
  if (event === 'stop') return 'off';
  if (event === 'start') return 'listening';
  if (event === 'listen_again') return 'listening';
  return TRANSITIONS[state][event] ?? null;
}

let current: NovaVoiceState = 'off';

export function getNovaVoiceState(): NovaVoiceState {
  return current;
}

/** Applies an event; logs the change, or an unexpected event (state kept). */
export function novaVoiceTransition(event: NovaVoiceEvent, detail?: string): NovaVoiceState {
  const next = nextNovaVoiceState(current, event);
  if (!next) {
    novaSpeechDiag(`state: unexpected ${event} in ${current}${detail ? ` (${detail})` : ''}`);
    return current;
  }
  if (next !== current || event === 'start') {
    novaSpeechDiag(`state: ${current} -> ${next} (${event}${detail ? `, ${detail}` : ''})`);
  }
  current = next;
  return current;
}

export function resetNovaVoiceStateForTests(): void {
  current = 'off';
}
