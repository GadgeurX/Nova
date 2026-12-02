import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';

import { IconAction } from '@/components/ui/buttons/IconAction';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { Icon } from '@/components/ui/icons/Icon';
import { SESSION_HEADER_ICON_SIZE_PX } from '@/components/sessions/actions/sessionHeaderIconMetrics';
import { t } from '@/text';

/** Wide layouts: "Résumer et repartir" beside the session details button (it is also first in the menu). */
export const NovaReleveHeaderButton = React.memo((props: Readonly<{ running: boolean; onPress: () => void }>) => {
  const { theme } = useUnistyles();
  return (
    <IconAction
      testID="nova-releve-header-button"
      accessibilityLabel={t('nova.releve.action')}
      accessibilityState={{ disabled: props.running, busy: props.running }}
      disabled={props.running}
      onPress={props.onPress}
      size="md"
    >
      {props.running ? (
        <ActivitySpinner size={SESSION_HEADER_ICON_SIZE_PX} color={theme.colors.chrome.header.foreground} />
      ) : (
        <Icon name="arrows-clockwise" size={SESSION_HEADER_ICON_SIZE_PX} color={theme.colors.chrome.header.foreground} />
      )}
    </IconAction>
  );
});

NovaReleveHeaderButton.displayName = 'NovaReleveHeaderButton';
