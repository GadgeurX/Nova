import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Modal } from '@/modal';
import { t } from '@/text';

import { finirNovaReunion } from '../novaEcouteApi';
import { accepteParLePC } from './novaEcouteRetour';

/** Romain says the meeting is over: the PC closes it at once, Nova reads it back and acts. */
export function NovaFinReunion(props: Readonly<{ artefactsUrl: string; jeton: string }>) {
  const { artefactsUrl, jeton } = props;
  const { theme } = useUnistyles();
  const [envoi, setEnvoi] = React.useState(false);

  const finir = React.useCallback(async () => {
    setEnvoi(true);
    try {
      const reponse = await finirNovaReunion({ artefactsUrl, jeton });
      if (accepteParLePC(reponse) && reponse.kind === 'ok') {
        Modal.alert(reponse.closes > 0 ? t('nova.ecoute.meetingEnded') : t('nova.ecoute.noMeeting'));
      }
    } finally {
      setEnvoi(false);
    }
  }, [artefactsUrl, jeton]);

  return (
    <ItemGroup>
      <Item
        title={t('nova.ecoute.endMeeting')}
        subtitle={t('nova.ecoute.endMeetingSubtitle')}
        icon={<Icon name="stop-circle" size={24} color={theme.colors.accent.blue} />}
        loading={envoi}
        onPress={finir}
        showChevron={false}
      />
    </ItemGroup>
  );
}
