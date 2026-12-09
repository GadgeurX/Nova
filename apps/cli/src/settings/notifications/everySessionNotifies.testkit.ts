import { accountSettingsParse } from '@happier-dev/protocol';

/**
 * Account settings for tests of upstream notification behavior: every session notifies
 * (`novaOnly: false`) unless the test sets it. The Nova fork turns "seulement Nova" on by default.
 */
export function parseSettingsEverySessionNotifies(raw: Record<string, unknown>): ReturnType<typeof accountSettingsParse> {
  const notifications = (raw.notificationsSettingsV1 ?? {}) as Record<string, unknown>;
  return accountSettingsParse({ ...raw, notificationsSettingsV1: { novaOnly: false, ...notifications } });
}
