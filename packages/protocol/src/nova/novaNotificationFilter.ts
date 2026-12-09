import { isNovaConversationSessionMetadata } from './novaConversation.js';

export type NovaFilteredNotificationKind = 'ready' | 'permission_request' | 'user_action_request' | 'other';

/**
 * "Notifications : seulement Nova" (account setting `notificationsSettingsV1.novaOnly`, on by default).
 * The Nova conversation (coordinator tag, so it survives each relève, or the voice conversation)
 * always notifies; another session only for a permission request. Unknown metadata is not Nova.
 * Shared by the CLI pushes and the app's local notifications.
 */
export function shouldNotifySessionUnderNovaOnly(params: Readonly<{
  settings: Readonly<{ notificationsSettingsV1?: Readonly<{ novaOnly?: boolean }> | null }> | null | undefined;
  kind: NovaFilteredNotificationKind;
  sessionMetadata: unknown;
}>): boolean {
  const novaOnly = params.settings?.notificationsSettingsV1?.novaOnly !== false;
  if (!novaOnly) return true;
  if (params.kind === 'permission_request') return true;
  return isNovaConversationSessionMetadata(params.sessionMetadata);
}
