import * as React from 'react';

import { TranscriptSeparatorRow } from '@/components/sessions/transcript/separators/TranscriptSeparatorRow';
import { t } from '@/text';

import { useIsNovaFirstUnreadMessage } from './novaUnreadMarker';

/** "Nouveaux messages" above the first message that was new when the Nova conversation opened. */
export const NovaUnreadDivider = React.memo(function NovaUnreadDivider(props: Readonly<{ sessionId: string; messageId: string }>) {
  const isFirstUnread = useIsNovaFirstUnreadMessage(props.sessionId, props.messageId);
  if (!isFirstUnread) return null;
  return (
    <TranscriptSeparatorRow
      testID="nova-unread-divider"
      iconName="sparkle"
      title={t('nova.unread.newMessages')}
    />
  );
});
