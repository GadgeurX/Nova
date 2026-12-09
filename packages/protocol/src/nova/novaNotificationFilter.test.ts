import { describe, expect, it } from 'vitest';

import { accountSettingsParse } from '../account/settings/accountSettings.js';
import { shouldNotifySessionUnderNovaOnly } from './novaNotificationFilter.js';

const coordinatrice = { tag: 'nova-coordinateur', path: 'C:\\Users\\romai\\assistant' };
const delegation = { tag: 'nova', path: 'C:\\Users\\romai\\assistant\\delegations' };

describe('Notifications : seulement Nova', () => {
  it('is on by default: only the Nova conversation notifies, plus the permission requests of other sessions', () => {
    const settings = accountSettingsParse({});
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: coordinatrice })).toBe(true);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'user_action_request', sessionMetadata: coordinatrice })).toBe(true);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: delegation })).toBe(false);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'user_action_request', sessionMetadata: delegation })).toBe(false);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'other', sessionMetadata: delegation })).toBe(false);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'permission_request', sessionMetadata: delegation })).toBe(true);
  });

  it('recognizes a new coordinator after a relève by its tag, and filters a session whose metadata is unknown', () => {
    const settings = accountSettingsParse({});
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: { tag: 'nova-coordinateur', path: 'C:\\autre' } })).toBe(true);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: null })).toBe(false);
    expect(shouldNotifySessionUnderNovaOnly({ settings: null, kind: 'ready', sessionMetadata: delegation })).toBe(false);
  });

  it('lets every session notify when the setting is off', () => {
    const settings = accountSettingsParse({ notificationsSettingsV1: { v: 1, novaOnly: false } });
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: delegation })).toBe(true);
    expect(shouldNotifySessionUnderNovaOnly({ settings, kind: 'ready', sessionMetadata: null })).toBe(true);
  });
});
