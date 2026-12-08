import { describe, expect, it } from 'vitest';
import {
  getSessionNotificationAgentDisplayName,
  getSessionNotificationTitle,
} from './readyNotificationContext';

describe('readyNotificationContext', () => {
  it('normalizes session titles from metadata snapshots', () => {
    expect(getSessionNotificationTitle(() => ({
      summary: {
        text: '  Review branch  ',
      },
    }))).toBe('Review branch');

    expect(getSessionNotificationTitle(() => ({ summary: { text: '   ' }, name: '  Fallback name  ' }))).toBe('Fallback name');
    expect(getSessionNotificationTitle()).toBeNull();
  });

  it('the Nova conversation is titled « Nova », whatever its dated session title', () => {
    expect(getSessionNotificationTitle(() => ({ tag: 'nova-coordinateur', summary: { text: 'Nova du 8 décembre 2026' } }))).toBe('Nova');
    expect(getSessionNotificationTitle(() => ({
      summary: { text: 'Voice conversation (system)' },
      systemSessionV1: { v: 1, key: 'voice_conversation', hidden: true },
    }))).toBe('Nova');
    expect(getSessionNotificationTitle(() => ({ tag: 'autre', summary: { text: 'Tests Atelier' } }))).toBe('Tests Atelier');
  });

  it('resolves provider labels from session metadata snapshots', () => {
    expect(getSessionNotificationAgentDisplayName(() => ({ flavor: 'claude' }))).toBe('Claude Code CLI');
    expect(getSessionNotificationAgentDisplayName(() => ({ flavor: 'codex' }))).toBe('OpenAI Codex CLI');
    expect(getSessionNotificationAgentDisplayName()).toBeNull();
  });
});
