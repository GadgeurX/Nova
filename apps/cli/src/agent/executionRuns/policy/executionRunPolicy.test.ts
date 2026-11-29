import { describe, expect, it } from 'vitest';

import { isSafePermissionModeForIntent } from './executionRunPolicy';

describe('isSafePermissionModeForIntent', () => {
  it('treats memory_hints as read-only or no-tools only', () => {
    expect(isSafePermissionModeForIntent('memory_hints' as any, 'no_tools')).toBe(true);
    expect(isSafePermissionModeForIntent('memory_hints' as any, 'read_only')).toBe(true);
    expect(isSafePermissionModeForIntent('memory_hints' as any, 'workspace_write')).toBe(false);
  });

  it('accepts canonical UI read-only aliases for safe review-like intents', () => {
    expect(isSafePermissionModeForIntent('review' as any, 'read-only')).toBe(true);
    expect(isSafePermissionModeForIntent('plan' as any, 'read only')).toBe(true);
    expect(isSafePermissionModeForIntent('voice_agent' as any, 'readonly')).toBe(true);
    expect(isSafePermissionModeForIntent('review' as any, 'safe-yolo')).toBe(false);
  });

  it('lets a voice agent run with full access when its settings ask for it, but keeps review-like intents safe', () => {
    expect(isSafePermissionModeForIntent('voice_agent' as any, 'yolo')).toBe(true);
    expect(isSafePermissionModeForIntent('voice_agent' as any, 'workspace_write')).toBe(false);
    expect(isSafePermissionModeForIntent('review' as any, 'yolo')).toBe(false);
    expect(isSafePermissionModeForIntent('plan' as any, 'yolo')).toBe(false);
  });
});
